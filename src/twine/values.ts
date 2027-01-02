/**
 * Finds out what the variables of a Twine story are for, and gives each its
 * counterpart: a flag, a stat, or a flag or item for every word it can hold.
 */

import { accepts } from "../story/answers";
import { addEntity } from "../story/create";
import type { Condition, Effect, Project } from "../story/model";
import type { Compare, Expression } from "./expression";
import type { Node } from "./nodes";
import { isRandom, oddsOf, randomParts, withValue, type Literal, type Odds } from "./random";

type Kind =
  | { type: "flag"; id: string }
  | { type: "stat"; id: string; min: number; max: number }
  /** Holds one word at a time. */
  | { type: "word"; flags: Map<string, string> }
  /** Holds any number of words, such as what the player carries. */
  | { type: "list"; of: Map<string, string>; isItems: boolean }
  /** Holds whatever the player types. */
  | { type: "answer"; id: string };

/** Something that happens, when `when` holds. */
export interface Change {
  when?: Condition;
  effects: Effect[];
  /** What happens instead is up to chance. */
  outcomes?: { weight: number; effects: Effect[] }[];
}

/** How to find the scenes that passages became. */
export interface Places {
  scene: (passage: string) => string | undefined;
  /** The scene being made, or nothing when "this passage" is several scenes. */
  own?: string;
  /** Lets chance decide, and gives the condition that this turned out to be so. */
  roll?: (odds: Odds) => Condition;
}

/** What `reads` gives for whether the player was here before. */
export const visits = "(visits)";

/** More words than this are texts, and not something to keep track of. */
const mostWords = 24;
const furthest = 1_000_000;
/** More outcomes than this are too many to look through in a scene. */
const mostOutcomes = 20;

export class Values {
  #project: Project;
  #kinds = new Map<string, Kind>();
  /** Values that are set at the beginning and never again. */
  #constants = new Map<string, Literal>();
  #unclear = new Map<string, string>();
  /** The stats that go up or down, for which it matters where they stop. */
  readonly counted: string[] = [];

  /** `before` is what happens before the story, and `passages` all the rest. */
  constructor(project: Project, before: Node[], passages: Node[][]) {
    this.#project = project;
    const seen = look([before, ...passages]);
    const starts = new Map<string, Expression>();
    for (const node of before) if (node.type === "set") starts.set(node.name, node.value);

    for (const [name, uses] of seen) {
      const start = starts.get(name);
      const only = uses.set.length === 1 && start && !uses.isTouched ? this.literal(start) : undefined;
      if (only !== undefined) this.#constants.set(name, only);
    }
    // What something is compared with can be written as a variable that never changes.
    for (const uses of seen.values()) {
      for (const value of uses.comparedWith) {
        const literal = this.literal(value);
        if (literal !== undefined) uses.compared.push(literal);
      }
    }
    for (const [name, uses] of seen) this.#add(name, uses, starts.get(name));
  }

  #add(name: string, seen: Uses, start: Expression | undefined) {
    const uses = { ...seen, set: seen.set.flatMap((value) => this.#eachOf(value)) };
    const { world } = this.#project;
    const own = (of: Expression) => of.type === "variable" && of.name === name;
    const types = new Set<string>();
    for (const value of uses.set) {
      const literal = this.literal(value);
      const isList = value.type === "list" || (value.type === "math" && own(value.left) && value.right.type === "list");
      if (isList) types.add("list");
      else if (literal !== undefined) types.add(typeof literal);
      else if (value.type === "math" || value.type === "limit" || value.type === "visits") types.add("number");
      // Another variable could be anything.
      else if (value.type !== "variable") types.add("boolean");
    }
    // Nothing but the player says what it is, and nothing depends on it.
    const isFree = uses.isTyped && uses.compared.length + uses.contains.length === 0 && !uses.isTested && !uses.isLost;
    if (isFree && seen.set.every((value) => value === start && typeof this.literal(value) === "string")) {
      const id = addEntity(this.#project, "answers", name);
      const text = start && this.literal(start);
      if (text) world.answers.find((answer) => answer.id === id)!.start = String(text);
      this.#kinds.set(name, { type: "answer", id });
      return;
    }
    if (uses.contains.length > 0) types.add("list");
    if (types.size === 0) {
      for (const value of uses.compared) types.add(typeof value);
      if (types.size === 0 && uses.isTested) types.add("boolean");
    }
    const has = (...wanted: string[]) => types.size > 0 && [...types].every((type) => wanted.includes(type));
    const first = start && this.literal(start);
    /** Whether whatever is not a word stands for having none. */
    const hasNone = isOnlyZero(this.#numbers(uses)) && !uses.set.some((value) => this.literal(value) === true);

    if (has("list")) {
      const words = new Set(uses.contains);
      for (const value of uses.set) for (const word of listed(value) ?? []) words.add(word);
      if (words.size === 0 || words.size > mostWords) return;
      const isItems = /inv|bag|item|pack|pocket|carr|hold|posses|belong/i.test(name);
      const begins = new Set(start ? (listed(start) ?? []) : []);
      const of = new Map<string, string>();
      for (const word of words) {
        const id = addEntity(this.#project, isItems ? "items" : "flags", isItems ? word : `${name}: ${word}`);
        of.set(word, id);
        if (!begins.has(word)) continue;
        if (isItems) world.items.find((item) => item.id === id)!.start = 1;
        else world.flags.find((flag) => flag.id === id)!.start = true;
      }
      this.#kinds.set(name, { type: "list", of, isItems });
    } else if (has("boolean") || (types.has("boolean") && has("boolean", "number") && isOnlyZero(this.#numbers(uses)))) {
      const id = addEntity(this.#project, "flags", name);
      if (first === true) world.flags.find((flag) => flag.id === id)!.start = true;
      this.#kinds.set(name, { type: "flag", id });
    } else if (has("number")) {
      const range = this.#range(name, uses, typeof first === "number" ? first : 0);
      if (!range) return;
      const id = addEntity(this.#project, "stats", name);
      Object.assign(world.stats.find((stat) => stat.id === id)!, range);
      this.#kinds.set(name, { type: "stat", id, min: range.min, max: range.max });
      if (uses.set.some((value) => this.#step(name, value))) this.counted.push(name);
    } else if (types.has("string") && has("string", "boolean", "number") && hasNone) {
      const all = [...uses.set.map((value) => this.literal(value)), ...uses.compared];
      const words = new Set(all.filter((word): word is string => typeof word === "string" && word !== ""));
      // A text that nothing depends on has nothing to keep track of.
      if (uses.compared.length === 0 || words.size > mostWords) return;
      const flags = new Map<string, string>();
      for (const word of words) {
        const id = addEntity(this.#project, "flags", `${name}: ${word}`);
        flags.set(word, id);
        if (first === word) world.flags.find((flag) => flag.id === id)!.start = true;
      }
      this.#kinds.set(name, { type: "word", flags });
    }
  }

  /** Everything that it can turn out to be, as far as that matters for limits. */
  #eachOf(value: Expression): Expression[] {
    const found = this.#chanceIn(value);
    if (!found) return isRandom(value) ? [] : [value];
    const { part, odds } = found;
    let all = [...odds.keys()];
    const numbers = all.filter((one) => typeof one === "number");
    if (part !== value && numbers.length === all.length) {
      // It is one change, so only the largest step each way counts.
      const [least, most] = [Math.min(...numbers), Math.max(...numbers)];
      all = least < 0 && most > 0 ? [least, most] : [most > 0 ? most : least];
    }
    return all.map((one) => withValue(value, part, one));
  }

  /** The one part of a value that is up to chance. */
  #chanceIn(value: Expression): { part: Expression; odds: Odds } | undefined {
    const literal = (of: Expression) => this.literal(of);
    const [part, ...more] = randomParts(value, literal);
    const odds = part && more.length === 0 ? oddsOf(part, literal) : undefined;
    return odds && odds.size <= mostOutcomes ? { part: part!, odds } : undefined;
  }

  /** How likely each value is, for something that depends only on chance. */
  odds(of: Expression): Odds | undefined {
    return oddsOf(of, (one) => this.literal(one));
  }

  /**
   * What the player can type that matters for a variable, and last what anything
   * else does. Null when it is not one that holds words.
   */
  answers(name: string): { text?: string; effects: Effect[]; keep?: string }[] | null {
    const kind = this.#kinds.get(name);
    if (kind?.type === "answer") return [{ effects: [], keep: kind.id }];
    if (kind?.type !== "word") return null;
    const found: { text?: string; effects: Effect[] }[] = [];
    const words = [...kind.flags].map(([word, flag]) => ({ flag, text: word.replace(/[*{,]/g, "\\$&") }));
    for (const { text } of words) {
      const typed = text.replaceAll("\\", "");
      // Words that only differ in their capitals are one answer here.
      if (found.some((other) => accepts(other.text!, typed))) continue;
      const effects = words.map(({ text, flag }): Effect => ({ type: "setFlag", flag, value: accepts(text, typed) }));
      found.push({ text, effects });
    }
    return [...found, { effects: words.map(({ flag }) => ({ type: "setFlag", flag, value: false })) }];
  }

  #numbers(uses: Uses): Literal[] {
    const all = [...uses.set.map((value) => this.literal(value)), ...uses.compared];
    return all.filter((value) => typeof value === "number");
  }

  /**
   * Stats have limits, and numbers in Twine have none. These are wide enough
   * for every change in the story to happen once.
   */
  #range(name: string, uses: Uses, start: number) {
    const known = [start, 0, ...this.#numbers(uses)] as number[];
    let [min, max] = [Math.min(...known), Math.max(...known)];
    for (const value of uses.set) {
      const limits = limitsOf(value);
      known.push(...limits);
      const by = this.#step(name, value);
      if (by === undefined) continue;
      known.push(by);
      const [least, most] = value.type === "limit" ? [value.min, value.max] : [];
      if (by > 0) max = most === undefined ? max + by : Math.max(max, most);
      else min = least === undefined ? min + by : Math.min(min, least);
    }
    if (known.some((value) => !Number.isInteger(value)) || Math.max(-min, max) > furthest) return null;
    return { min, start, max: Math.max(max, 10) };
  }

  /** How much something is added to a variable, if that is all that happens. */
  #step(name: string, value: Expression): number | undefined {
    if (value.type === "limit") return this.#step(name, value.of);
    const isSame = value.type === "variable" && value.name === name;
    if (isSame) return 0;
    if (value.type !== "math" || (value.sign !== "+" && value.sign !== "-")) return undefined;
    const isOwn = (of: Expression) => of.type === "variable" && of.name === name;
    let by: Literal | undefined;
    if (isOwn(value.left)) by = this.literal(value.right);
    else if (isOwn(value.right) && value.sign === "+") by = this.literal(value.left);
    if (typeof by !== "number") return undefined;
    return value.sign === "+" ? by : -by;
  }

  has(name: string): boolean {
    return this.#kinds.has(name);
  }

  /** Whether it is set once at the beginning, and nothing is left to do for it. */
  isConstant(name: string): boolean {
    return this.#constants.has(name) && !this.#kinds.has(name);
  }

  /** What an expression always is, or nothing when that depends. */
  literal(of: Expression): Literal | undefined {
    switch (of.type) {
      case "number":
      case "string":
      case "boolean":
        return of.value;
      case "variable":
        return this.#constants.get(of.name);
      case "math": {
        const [left, right] = [this.literal(of.left), this.literal(of.right)];
        if (typeof left === "string" && typeof right === "string" && of.sign === "+") return left + right;
        if (typeof left !== "number" || typeof right !== "number") return undefined;
        const found = { "+": left + right, "-": left - right, "*": left * right, "/": left / right, "%": left % right };
        return Number.isFinite(found[of.sign]) ? found[of.sign] : undefined;
      }
      default:
        return undefined;
    }
  }

  /** What a text can show for it, or null when it cannot. */
  shown(of: Expression): { text: string } | { id: string } | null {
    const literal = this.literal(of);
    if (typeof literal === "string") return { text: literal };
    const kind = of.type === "variable" ? this.#kinds.get(of.name) : undefined;
    if (kind?.type === "stat" || kind?.type === "answer") return { id: kind.id };
    return typeof literal === "number" ? { text: String(literal) } : null;
  }

  // ---- Conditions ----

  /** The same condition, or null when there is none. */
  condition(of: Expression, places: Places): Condition | boolean | null {
    const odds = this.odds(of);
    if (odds) {
      const [yes, no] = [true, false].map((is) =>
        [...odds].reduce((all, [value, often]) => (Boolean(value) === is ? all + often : all), 0),
      );
      if (!yes || !no) return Boolean(yes);
      return places.roll?.(new Map([[true, yes], [false, no]])) ?? null;
    }
    switch (of.type) {
      case "boolean":
        return of.value;
      case "not": {
        const inside = this.condition(of.of, places);
        return inside === null ? null : opposite(inside);
      }
      case "and":
      case "or": {
        const [left, right] = [this.condition(of.left, places), this.condition(of.right, places)];
        if (left === null || right === null) return null;
        return of.type === "and" ? all([left, right]) : any([left, right]);
      }
      case "variable": {
        const kind = this.#kinds.get(of.name);
        if (kind?.type === "flag") return { type: "flag", flag: kind.id, is: true };
        if (kind?.type === "stat") return { type: "stat", stat: kind.id, compare: "!=", value: 0 };
        if (kind?.type === "word") return any([...kind.flags.values()].map(isSet));
        return null;
      }
      case "visits":
        return this.#visits(of.passage, ">=", 1, places);
      case "contains":
        return this.#contains(of.left, of.right);
      case "compare":
        return this.#compare(of.left, of.compare, of.right, places);
      default:
        return null;
    }
  }

  #contains(list: Expression, word: Expression): Condition | boolean | null {
    if (list.type === "list") {
      // "$job is in (a: 'thief', 'spy')"
      const each = list.of.map((one) => this.#compare(word, "==", one, { scene: () => undefined }));
      return each.includes(null) ? null : any(each as (Condition | boolean)[]);
    }
    const kind = list.type === "variable" ? this.#kinds.get(list.name) : undefined;
    const value = this.literal(word);
    if (kind?.type !== "list" || value === undefined) return null;
    const id = kind.of.get(String(value));
    if (!id) return null;
    return kind.isItems ? { type: "item", item: id, compare: ">=", value: 1 } : isSet(id);
  }

  #compare(left: Expression, compare: Compare, right: Expression, places: Places): Condition | boolean | null {
    const isKnown = (of: Expression) => of.type === "variable" && this.#kinds.has(of.name);
    if (left.type !== "visits" && !isKnown(left)) {
      if (!isKnown(right) && right.type !== "visits") return null;
      const turned: Record<Compare, Compare> = { "==": "==", "!=": "!=", "<": ">", "<=": ">=", ">": "<", ">=": "<=" };
      [left, right, compare] = [right, left, turned[compare]];
    }
    const value = this.literal(right);
    if (value === undefined) return null;
    if (left.type === "visits") {
      return typeof value === "number" ? this.#visits(left.passage, compare, value, places) : null;
    }
    const kind = left.type === "variable" ? this.#kinds.get(left.name) : undefined;
    if (kind?.type === "stat") {
      if (typeof value !== "number" || !Number.isInteger(value)) return null;
      return { type: "stat", stat: kind.id, compare, value };
    }
    if (compare !== "==" && compare !== "!=") return null;
    let found: Condition | boolean | null = null;
    if (kind?.type === "flag" && (typeof value === "boolean" || value === 0)) {
      found = { type: "flag", flag: kind.id, is: Boolean(value) };
    } else if (kind?.type === "word") {
      if (!value) found = opposite(any([...kind.flags.values()].map(isSet)));
      else if (typeof value === "string") {
        const flag = kind.flags.get(value);
        found = flag ? isSet(flag) : null;
      }
    }
    return found !== null && compare === "!=" ? opposite(found) : found;
  }

  /** Whether the player was there, or how often when that is what matters. */
  #visits(passage: string | undefined, compare: Compare, value: number, places: Places): Condition | boolean | null {
    const holds = (count: number) =>
      ({
        "==": count === value,
        "!=": count !== value,
        "<": count < value,
        "<=": count <= value,
        ">": count > value,
        ">=": count >= value,
      })[compare];
    const scene = passage === undefined ? places.own : places.scene(passage);
    if (!scene) return null;
    // Twine counts the visit that is going on, and Continuit does not yet.
    const isHere = scene === places.own;
    const never = isHere ? 1 : 0;
    // It must not matter whether it was once more or any number of times.
    const after = [1, 2, 3, value - 1, value, value + 1].filter((n) => n >= 1).map((n) => holds(never + Math.ceil(n)));
    if (new Set(after).size > 1) {
      return Number.isInteger(value) ? { type: "timesPlayed", scene, compare, value: value - never } : null;
    }
    if (after[0] === holds(never)) return holds(never);
    return { type: "scenePlayed", scene, is: after[0]! };
  }

  /** A flag that has the code of a condition as its name, for the author to replace. */
  standIn(code: string): Condition {
    const name = short(code);
    let id = this.#unclear.get(name);
    if (!id) this.#unclear.set(name, (id = addEntity(this.#project, "flags", name)));
    return isSet(id);
  }

  /** A flag that keeps something for later, in the same passage. */
  helper(name: string): string {
    return addEntity(this.#project, "flags", name);
  }

  // ---- Changes ----

  /** What setting a variable does, or null when that cannot be expressed. */
  change(name: string, value: Expression, places: Places): Change[] | null {
    const kind = this.#kinds.get(name);
    if (!kind || kind.type === "answer") return null;
    const chance = this.#chanceIn(value);
    if (chance) {
      const { part, odds } = chance;
      const outcomes = [...odds].flatMap(([one, weight]) => {
        const changes = this.change(name, withValue(value, part, one), places);
        return changes?.length === 1 && !changes[0]!.when ? [{ weight, effects: changes[0]!.effects }] : [];
      });
      if (outcomes.length === odds.size) return [{ effects: [], outcomes }];
    }
    const literal = this.literal(value);
    if (kind.type === "stat") {
      const { id: stat, min, max } = kind;
      const by = this.#step(name, value);
      // Down to the least there can be, and up from there.
      const to = (value: number): Effect[] => [
        { type: "adjustStat", stat, by: min - max },
        ...(value === min ? [] : [{ type: "adjustStat" as const, stat, by: value - min }]),
      ];
      if (by !== undefined) {
        const changes: Change[] = [{ effects: by === 0 ? [] : [{ type: "adjustStat", stat, by }] }];
        const [least, most] = value.type === "limit" ? [value.min, value.max] : [];
        // The limits of the stat itself need no help.
        if (least !== undefined && least > min) {
          changes.push({ when: { type: "stat", stat, compare: "<", value: least }, effects: to(least) });
        }
        if (most !== undefined && most < max) {
          changes.push({ when: { type: "stat", stat, compare: ">", value: most }, effects: to(most) });
        }
        return changes;
      }
      return typeof literal === "number" ? [{ effects: to(literal) }] : null;
    }
    if (kind.type === "word") {
      if (literal === undefined) return null;
      const on = literal ? kind.flags.get(String(literal)) : undefined;
      const flags = [...kind.flags.values()].sort((a, b) => Number(a === on) - Number(b === on));
      return [{ effects: flags.map((flag) => ({ type: "setFlag", flag, value: flag === on })) }];
    }
    if (kind.type === "list") {
      const words = listed(value);
      if (!words) return null;
      const isOwn = value.type === "math";
      const adds = !isOwn || value.sign === "+";
      const effects: Effect[] = [];
      for (const [word, id] of kind.of) {
        const on = words.includes(word);
        if (isOwn && !on) continue;
        const has = on && adds;
        if (!kind.isItems) effects.push({ type: "setFlag", flag: id, value: has });
        else effects.push({ type: has ? "giveItem" : "takeItem", item: id, count: 1 });
      }
      return [{ effects }];
    }

    const { id: flag } = kind;
    const to = (value: boolean): Effect[] => [{ type: "setFlag", flag, value }];
    if (literal !== undefined) return [{ effects: to(Boolean(literal)) }];
    const when = this.condition(value, places);
    if (when === null) return null;
    if (typeof when === "boolean") return [{ effects: to(when) }];
    if (!reads(value).has(name)) return [{ effects: to(false) }, { when, effects: to(true) }];
    // "to not $open" has to be looked at before it changes.
    const was = this.helper(`${name}: next`);
    return [
      { effects: [{ type: "setFlag", flag: was, value: false }] },
      { when, effects: [{ type: "setFlag", flag: was, value: true }] },
      { effects: to(false) },
      { when: isSet(was), effects: to(true) },
    ];
  }
}

function limitsOf(value: Expression): number[] {
  return value.type === "limit" ? [value.min, value.max].filter((limit) => limit !== undefined) : [];
}

function isOnlyZero(values: Literal[]): boolean {
  return values.every((value) => value === 0);
}

function isSet(flag: string): Condition {
  return { type: "flag", flag, is: true };
}

/** The words in a list, or that are added to one or taken out. */
function listed(value: Expression): string[] | null {
  const list = value.type === "math" ? value.right : value;
  if (list.type !== "list" || (value.type === "math" && value.sign !== "+" && value.sign !== "-")) return null;
  const words: string[] = [];
  for (const one of list.of) {
    if (one.type !== "string" && one.type !== "number") return null;
    words.push(String(one.value));
  }
  return words;
}

/** Code in one line that is not too long. */
export function short(code: string, most = 80): string {
  const line = code.replace(/\s+/g, " ").trim();
  return line.length > most ? `${line.slice(0, most - 1).trimEnd()}…` : line;
}

// ---- Conditions about conditions ----

const turned: Record<Compare, Compare> = { "==": "!=", "!=": "==", "<": ">=", ">=": "<", ">": "<=", "<=": ">" };

export function opposite(of: Condition): Condition;
export function opposite(of: Condition | boolean): Condition | boolean;
export function opposite(of: Condition | boolean): Condition | boolean {
  if (typeof of === "boolean") return !of;
  if (of.type === "not") return of.of;
  if (of.type === "flag" || of.type === "scenePlayed") return { ...of, is: !of.is };
  if (of.type === "stat" || of.type === "item" || of.type === "timesPlayed") return { ...of, compare: turned[of.compare] };
  // "Not both" is easier to read as "one or the other is not".
  if (of.type === "all") return { type: "any", of: of.of.map((one) => opposite(one)) };
  if (of.type === "any") return { type: "all", of: of.of.map((one) => opposite(one)) };
  return { type: "not", of };
}

export function all(of: (Condition | boolean)[]): Condition | boolean {
  return joined("all", of);
}

export function any(of: (Condition | boolean)[]): Condition | boolean {
  return joined("any", of);
}

function joined(type: "all" | "any", of: (Condition | boolean)[]): Condition | boolean {
  // One of these settles it: false among "all", or true among "any".
  const settles = type === "any";
  if (of.includes(settles)) return settles;
  const parts = of
    .filter((part) => typeof part !== "boolean")
    .flatMap((part) => (part.type === type ? part.of : [part]));
  const seen = new Set<string>();
  const each = parts.filter((part) => !seen.has(JSON.stringify(part)) && seen.add(JSON.stringify(part)));
  if (each.length === 0) return !settles;
  return each.length === 1 ? each[0]! : { type, of: each };
}

// ---- Looking through everything that is written ----

interface Uses {
  set: Expression[];
  compared: Literal[];
  /** As above, for what has to be worked out first. */
  comparedWith: Expression[];
  contains: string[];
  /** Whether a condition asks only if there is something. */
  isTested: boolean;
  /** Whether something that is not understood could change it. */
  isTouched: boolean;
  /** As above, for more than a question to the player. */
  isLost: boolean;
  /** Whether the player types it. */
  isTyped: boolean;
}

/** Everything a condition or value depends on. */
export function reads(of: Expression): Set<string> {
  const found = new Set<string>();
  each(of, (one) => {
    if (one.type === "variable") found.add(one.name);
    if (one.type === "visits") found.add(visits);
  });
  return found;
}

function each(of: Expression, see: (of: Expression) => void) {
  see(of);
  if ("left" in of) {
    each(of.left, see);
    each(of.right, see);
  } else if (of.type === "not" || of.type === "limit" || of.type === "whole") each(of.of, see);
  else if (of.type === "list" || of.type === "random") of.of.forEach((one) => each(one, see));
}

export function eachNode(nodes: Node[], see: (node: Node) => void) {
  for (const node of nodes) {
    see(node);
    if (node.type === "if") node.branches.forEach((branch) => eachNode(branch.body, see));
    if (node.type === "link") {
      eachNode(node.text, see);
      eachNode(node.then, see);
    }
  }
}

function look(passages: Node[][]): Map<string, Uses> {
  const found = new Map<string, Uses>();
  /** Words in code that is not understood. */
  const touched = new Set<string>();
  const uses = (name: string) => {
    let known = found.get(name);
    if (!known) {
      known = { set: [], compared: [], comparedWith: [], contains: [], isTested: false, isTouched: false, isLost: false, isTyped: false };
      found.set(name, known);
    }
    return known;
  };
  const test = (of: Expression) => {
    if (of.type === "variable") uses(of.name).isTested = true;
    else if (of.type === "not") test(of.of);
    else if (of.type === "and" || of.type === "or") {
      test(of.left);
      test(of.right);
    } else if (of.type === "compare") {
      for (const [one, other] of [[of.left, of.right], [of.right, of.left]] as const) {
        if (one.type !== "variable") continue;
        if (other.type === "number" || other.type === "string" || other.type === "boolean") {
          uses(one.name).compared.push(other.value);
        } else uses(one.name).comparedWith.push(other);
      }
    } else if (of.type === "contains") {
      const { left, right } = of;
      if (left.type === "variable" && (right.type === "string" || right.type === "number")) {
        uses(left.name).contains.push(String(right.value));
      } else if (left.type === "list" && right.type === "variable") {
        for (const one of left.of) test({ type: "compare", compare: "==", left: right, right: one });
      }
    }
  };
  for (const nodes of passages) {
    eachNode(nodes, (node) => {
      if (node.type === "set") {
        uses(node.name).set.push(node.value);
        test(node.value);
      } else if (node.type === "if") {
        for (const { when } of node.branches) if (when?.of) test(when.of);
      } else if (node.type === "input") {
        uses(node.name).isTouched = true;
        if (node.isTyped) uses(node.name).isTyped = true;
        else uses(node.name).isLost = true;
      }
      else if (node.type === "lost") {
        for (const [, name] of node.code.matchAll(/[$_]?([A-Za-z_][\w.]*)/g)) {
          touched.add(name!);
        }
      }
    });
  }
  for (const name of touched) {
    const known = found.get(name);
    if (known) known.isTouched = known.isLost = true;
  }
  return found;
}
