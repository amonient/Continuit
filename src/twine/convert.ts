/**
 * Makes a Continuit project from a Twine story.
 *
 * Twine works out a whole passage at once and then shows it. Here the same
 * things happen one after the other, in the order they are written, with the
 * links as a choice at the end. What has no counterpart is never guessed at:
 * it goes on a list, with its code, for the author to do by hand.
 */

import { freeSpot } from "../story/arrange";
import { addEntity, newId } from "../story/create";
import { exits } from "../story/links";
import type { Block, Condition, Destination, Effect, Project, Scene, Wording, WordingCase } from "../story/model";
import { addNamed } from "../wordings/add";
import { Chapbook, Snowman } from "./chapbook";
import type { Expression } from "./expression";
import type { TwinePassage, TwineStory } from "./file";
import { Harlowe } from "./harlowe";
import type { Branch, Node, Target, Why } from "./nodes";
import type { Passage } from "./passage";
import { isSame, linesOf, written, type Guard, type Held, type Line, type Piece } from "./prose";
import { isRandom, simplest, type Odds } from "./random";
import { quietly, SugarCube } from "./sugarcube";
import { all, eachNode, opposite, reads, short, Values, visits, type Places } from "./values";

/** Something that is not the same as it was in Twine. */
export interface Left {
  /** The scene it was in, or nothing for the story as a whole. */
  scene?: string;
  why: Why;
  code: string;
}

export interface Imported {
  project: Project;
  left: Left[];
  /** The names of stats whose limits the author should look over. */
  counted: string[];
}

type Format = new (src: string) => Passage;

function formatOf(story: TwineStory): Format {
  const name = story.format.toLowerCase();
  if (/harlowe/.test(name)) return Harlowe;
  if (/sugar|jonah|responsive/.test(name)) return SugarCube;
  if (/chapbook/.test(name)) return Chapbook;
  if (/snowman/.test(name)) return Snowman;
  const text = story.passages.map((passage) => passage.text).join("\n");
  if (/<<\/?[a-z=-]/i.test(text)) return SugarCube;
  if (/<%/.test(text)) return Snowman;
  if (/^\[(?:if|unless|cont|else|note|after|align)\b[^\]]*\]$|^--$/m.test(text)) return Chapbook;
  return Harlowe;
}

/** Passages that Twine runs by itself, before the story or around each passage. */
const before = /^StoryInit$/;
const around = /^(?:PassageHeader|PassageFooter|PassageReady|PassageDone|StoryCaption|StoryMenu|StoryBanner|StoryInterface)$/;
/** Passages about the story, which has a place for its name only. */
const about = /^(?:StoryTitle|StorySubtitle|StoryAuthor|StoryDisplayTitle|StorySettings|StoryShare|StoryIncludes|StoryData)$/;

export function importTwine(story: TwineStory, name: string): Imported {
  return new Import(story, name).run();
}

interface Way {
  held: Held;
  text: string;
  to: Destination;
  effects: Effect[];
  /** What appears when it is clicked, for a link that goes nowhere. */
  reveals?: Node[];
}

type Step =
  | { type: "piece"; piece: Piece }
  | { type: "break" }
  | { type: "guard"; guard: Guard; held: Held; code: string }
  | { type: "change"; held: Held; name: string; when?: Condition; effects: Effect[] }
  /** With `name`, it changes that variable. */
  | { type: "chance"; held: Held; name?: string; outcomes: { weight: number; effects?: Effect[]; to?: Destination }[] }
  | { type: "goto"; held: Held; to: Destination | "ending" }
  /** The player types what a variable holds from then on. */
  | { type: "ask"; name: string; answers: { text?: string; effects: Effect[]; keep?: string }[] }
  | { type: "way"; way: Way };

class Import {
  #story: TwineStory;
  #project: Project;
  #passages = new Map<string, Node[]>();
  /** The scene that each passage becomes. */
  #scenes = new Map<string, string>();
  #leadIn = new Map<string, Set<string>>();
  #values!: Values;
  #left: Left[] = [];

  constructor(story: TwineStory, name: string) {
    this.#story = story;
    this.#project = {
      settings: { format: 8, name },
      world: { chapters: [], quests: [], npcs: [], items: [], factions: [], stats: [], areas: [], flags: [], rules: [], wordings: [], answers: [], tags: [] },
      scenes: {},
      layout: { scenes: {} },
    };
  }

  run(): Imported {
    const Format = formatOf(this.#story);
    const isOneLine = (passage: TwinePassage) => passage.tags.includes("nobr");
    const nodesOf = (passage: TwinePassage) => {
      const text = passage.text;
      return new Format(isOneLine(passage) ? text.trim().replace(/\n+/g, " ") : text).read();
    };
    const first: Node[] = [];
    const inStory: TwinePassage[] = [];
    const names = new Set(this.#story.passages.map(({ name }) => name));
    /** What passages were called before they made way for another by that name. */
    const doubles = new Map<string, string>();
    if (this.#story.hasScript) this.#lose(undefined, "code", "The story has scripts of its own.");
    for (const passage of this.#story.passages) {
      const { name, tags, text } = passage;
      const has = (...wanted: string[]) => wanted.some((tag) => tags.includes(tag));
      if (about.test(name) || !name) continue;
      if (before.test(name) || has("init", "startup")) first.push(...quietly(nodesOf(passage)));
      else if (around.test(name) || has("header", "footer", "debug-header", "debug-footer", "debug-startup")) {
        if (text.trim()) this.#lose(undefined, "special", `${name}: ${text}`);
      } else if (has("widget", "script", "stylesheet") || tags.some((tag) => tag.startsWith("Twine."))) {
        if (!has("stylesheet")) this.#lose(undefined, has("widget", "script") ? "code" : "media", `${name}: ${text}`);
      } else {
        // Links go to the last one, as they do in Twine's tools.
        const at = this.#passages.has(name) ? inStory.findIndex((other) => other.name === name) : -1;
        const other = inStory[at];
        if (other && other.text === text) inStory.splice(at, 1);
        else if (other) {
          let count = 2;
          while (names.has(`${name} (${count})`)) count++;
          const free = `${name} (${count})`;
          names.add(free);
          doubles.set(free, name);
          inStory[at] = { ...other, name: free };
          this.#passages.set(free, this.#passages.get(name)!);
        }
        inStory.push(passage);
        this.#passages.set(name, nodesOf(passage));
      }
    }

    // Passages that only appear inside others are no scenes of their own.
    const [included, linked] = [new Set<string>(), new Set<string>()];
    for (const [from, nodes] of this.#passages) {
      eachNode(nodes, (node) => {
        if (node.type === "include") included.add(node.passage);
        if ((node.type !== "link" && node.type !== "goto") || typeof node.to !== "object") return;
        for (const to of "oneOf" in node.to ? node.to.oneOf : [node.to.passage]) {
          linked.add(to);
          const known = this.#leadIn.get(to) ?? new Set();
          this.#leadIn.set(to, known.add(from));
        }
      });
    }
    const { start } = this.#story;
    const scenes = inStory.filter(({ name }) => !included.has(name) || linked.has(name) || name === start);
    for (const { name } of scenes) this.#scenes.set(name, newId("scenes"));
    for (const [free, name] of doubles) this.#lose(this.#scenes.get(free), "double", name);
    if (start) this.#project.settings.start = this.#scenes.get(start);

    // What the first passage sets before anything else is where values begin.
    if (start && !linked.has(start) && !included.has(start)) {
      const nodes = this.#passages.get(start) ?? [];
      const known = new Set(first.flatMap((node) => (node.type === "set" ? [node.name] : [])));
      const [begins, rest] = beginning(nodes, known);
      first.push(...begins);
      this.#passages.set(start, rest);
    }

    this.#values = new Values(this.#project, first, [...this.#passages.values()]);
    for (const node of first) {
      if (node.type === "lost") this.#lose(undefined, node.why, node.code);
      if (node.type === "if") this.#lose(undefined, "special", node.branches.map((b) => b.when?.code).join(", "));
      if (node.type === "set" && !this.#isStart(node)) this.#lose(undefined, whyOf(node.value), node.code);
    }

    for (const { name, tags } of scenes) {
      const id = this.#scenes.get(name)!;
      this.#project.scenes[id] = { name, blocks: [] };
      new SceneMaker(this.#context(name), id, name).make(this.#passages.get(name) ?? []);
      const shown = tags.filter((tag) => tag !== "nobr" && tag !== "bookmark");
      if (shown.length > 0) this.#project.scenes[id].tags = [...new Set(shown)].map((tag) => this.#tag(tag));
    }
    this.#place(scenes);
    this.#write();
    return { project: this.#project, left: this.#left, counted: this.#values.counted };
  }

  #tag(name: string): string {
    return this.#project.world.tags.find((tag) => tag.name === name)?.id ?? addEntity(this.#project, "tags", name);
  }

  /** Whether what is set before the story has become where a value begins. */
  #isStart({ name, value }: Extract<Node, { type: "set" }>): boolean {
    if (this.#values.isConstant(name)) return true;
    if (value.type === "list") return this.#values.change(name, value, { scene: () => undefined }) !== null;
    return this.#values.literal(value) !== undefined && this.#values.has(name);
  }

  #lose(scene: string | undefined, why: Why, code: string) {
    const left = { ...(scene && { scene }), why, code: short(code, 200) };
    const isKnown = this.#left.some((l) => l.scene === scene && l.why === why && l.code === left.code);
    if (!isKnown) this.#left.push(left);
  }

  #context(passage: string): Context {
    return {
      project: this.#project,
      values: this.#values,
      passages: this.#passages,
      lose: (why, code) => this.#lose(this.#scenes.get(passage), why, code),
      sceneOf: (name) => this.#scenes.get(name),
      back: () => {
        const from = [...(this.#leadIn.get(passage) ?? [])];
        return from.length === 1 ? this.#scenes.get(from[0]!) : undefined;
      },
    };
  }

  /** Keeps the map as it was, with room for scenes that are larger here. */
  #place(scenes: TwinePassage[]) {
    const placed = scenes.flatMap(({ name, position }) => (position ? [{ id: this.#scenes.get(name)!, ...position }] : []));
    const isMap = new Set(placed.map(({ x, y }) => `${x},${y}`)).size > placed.length / 2;
    if (!isMap) return;
    const left = Math.min(...placed.map(({ x }) => x));
    const top = Math.min(...placed.map(({ y }) => y));
    placed.sort((a, b) => a.y - b.y || a.x - b.x);
    for (const { id, x, y } of placed) {
      this.#project.layout.scenes[id] = freeSpot(this.#project, { x: (x - left) * spread, y: (y - top) * spread });
    }
    for (const id of Object.keys(this.#project.scenes)) {
      if (this.#project.layout.scenes[id]) continue;
      // A scene that was made for a part of a passage goes beside the rest.
      const from = Object.keys(this.#project.scenes).find((other) => this.#project.layout.scenes[other] && leadsTo(this.#project.scenes[other]!, id));
      if (from) this.#project.layout.scenes[id] = freeSpot(this.#project, from);
    }
  }

  /** Puts what is left to do in the notes of each scene. */
  #write() {
    const { scenes, settings } = this.#project;
    const start = settings.start ?? Object.keys(scenes)[0];
    const notes = new Map<string, string[]>();
    for (const { scene, why, code } of this.#left) {
      const at = scene ?? start;
      if (!at) continue;
      const lines = notes.get(at) ?? [];
      notes.set(at, lines);
      lines.push(`- ${whyNames[why]}: ${code}`);
    }
    for (const [id, lines] of notes) {
      const scene = scenes[id]!;
      scene.notes = [...(scene.notes ? [scene.notes, ""] : []), "To do by hand, from Twine:", ...lines].join("\n");
    }
  }
}

/** With more texts than this to pick from, a scene gets hard to follow. */
const mostTexts = 6;

/** Twine's passages are 100 wide, and scenes 240. */
const spread = 2.8;

function leadsTo(scene: Scene, id: string): boolean {
  return exits(scene).some(({ to }) => typeof to === "object" && to.scene === id);
}

/** What each reason is called, before its code. */
export const whyNames: Record<Why, string> = {
  code: "Code",
  media: "Picture, sound or video",
  random: "Chance",
  input: "Something the player types or picks",
  change: "Change to a value",
  value: "Value in the text",
  condition: "Condition",
  reveal: "Text that appears later",
  missing: "Link to a passage that does not exist",
  double: "Nothing leads here, as a later passage has the same name",
  target: "Link without a clear destination",
  special: "Shown around every passage",
};

/** Why a change to this could not be made. */
function whyOf(value: Expression): Why {
  return isRandom(value) ? "random" : "change";
}

/** Splits off what a passage sets to plain values before it uses them. */
function beginning(nodes: Node[], known: Set<string>): [Extract<Node, { type: "set" }>[], Node[]] {
  const begins: Extract<Node, { type: "set" }>[] = [];
  const rest: Node[] = [];
  const used = new Set(known);
  for (const node of nodes) {
    const isPlain = node.type === "set" && reads(node.value).size === 0 && !isRandom(node.value);
    if (isPlain && !used.has(node.name)) begins.push(node);
    else rest.push(node);
    eachNode([node], (one) => {
      if (one.type === "set") for (const name of [one.name, ...reads(one.value)]) used.add(name);
      if (one.type === "input") used.add(one.name);
      if (one.type === "value") for (const name of reads(one.of)) used.add(name);
      if (one.type === "if") {
        for (const { when } of one.branches) if (when?.of) for (const name of reads(when.of)) used.add(name);
      }
      // An unknown piece of code, or another passage, could use anything.
      if (one.type === "lost" || one.type === "include") {
        for (const [name] of one.type === "lost" ? one.code.matchAll(/[A-Za-z_][\w.]*/g) : []) used.add(name);
      }
    });
    if (node.type === "include" || node.type === "goto") {
      rest.push(...nodes.slice(nodes.indexOf(node) + 1));
      break;
    }
  }
  return [begins, rest];
}

interface Context {
  project: Project;
  values: Values;
  passages: Map<string, Node[]>;
  lose: (why: Why, code: string) => void;
  sceneOf: (passage: string) => string | undefined;
  /** The scene before this one, when there is only one. */
  back: () => string | undefined;
}

/** Makes the blocks of one scene, and more scenes where one is not enough. */
class SceneMaker {
  #in: Context;
  #id: string;
  #name: string;
  #places: Places;
  /** Whether this is one of several scenes for a passage. */
  #isPart: boolean;
  #blocks: Block[] = [];
  #paragraph: Piece[] = [];
  /** What the checks above have ruled out, for as long as nothing comes between. */
  #ruledOut: Held[] = [];
  #isOver = false;
  #isUndecided = false;
  #ways: Way[] = [];

  constructor(context: Context, id: string, name: string, isPart = false) {
    this.#in = context;
    this.#id = id;
    this.#name = name;
    this.#isPart = isPart;
    // A passage in several scenes was already played in the later ones.
    this.#places = isPart
      ? { scene: (passage) => (passage === name ? undefined : context.sceneOf(passage)) }
      : { scene: context.sceneOf, own: id };
  }

  get #scene(): Scene {
    return this.#in.project.scenes[this.#id]!;
  }

  make(nodes: Node[]) {
    this.#go(nodes, []);
    this.#finish();
  }

  #finish() {
    this.#scene.blocks = this.#blocks;
    if (this.#isOver) return;
    if (this.#ways.length > 0) this.#choose(this.#ways);
    else this.#scene.next = this.#isUndecided ? "unset" : "ending";
  }

  #choose(ways: Way[]) {
    this.#scene.blocks.push({
      type: "choice",
      id: newId("blocks"),
      options: ways.map((way) => this.#option(way)),
    });
  }

  #option({ held, text, to, effects }: Way) {
    const when = conditionOf(held);
    return {
      id: newId("options"),
      text: text || "Go on",
      ...(when && { when }),
      ...(effects.length > 0 && { effects }),
      to,
    };
  }

  // ---- What there is to do, in order ----

  /** Adds blocks for what is written, and the links in it to the ways on. */
  #go(nodes: Node[], ways: Way[]) {
    const steps = new Steps(this.#in, this.#places, this.#name, (is) => (this.#isUndecided ||= is)).of(nodes);
    this.#ways = [...ways];
    this.#keepForLater(steps);
    for (const step of steps) {
      if (this.#isOver) return;
      this.#step(step);
    }
    this.#flush();
    if (!this.#isOver) this.#reveal();
  }

  #step(step: Step) {
    switch (step.type) {
      case "piece":
        this.#paragraph.push(step.piece);
        return;
      case "break":
        this.#flush();
        return;
      case "way":
        if (!this.#ways.some((way) => isAlike(way, step.way))) this.#ways.push(step.way);
        return;
      case "guard": {
        const flag = this.#helpers.get(step.guard);
        if (!flag) return;
        if (step.guard.reads.size > 0) this.#flush();
        const set = (value: boolean): Effect[] => [{ type: "setFlag", flag, value }];
        this.#trigger([], set(false));
        const when = all([conditionOf(step.held) ?? true, step.guard.when]) as Condition;
        this.#trigger([], set(true), when);
        step.guard.when = { type: "flag", flag, is: true };
        return;
      }
      case "change": {
        // The text around a change stays in one piece, unless that shows.
        const matters = this.#paragraph.some(
          (piece) => piece.isValue || piece.held.some(({ guard }) => guard.reads.has(step.name)),
        );
        if (matters) this.#flush();
        this.#trigger(step.held, step.effects, step.when);
        return;
      }
      case "chance": {
        const matters = this.#paragraph.some(
          (piece) => (piece.isValue && step.name) || piece.held.some(({ guard }) => step.name && guard.reads.has(step.name)),
        );
        const goes = step.outcomes.some(({ to }) => to !== undefined);
        if (matters || goes) this.#flush();
        const when = conditionOf(step.held);
        const outcomes = step.outcomes.map(({ weight, effects = [], to = "continue" }) => ({
          id: newId("outcomes"),
          weight,
          ...(effects.length > 0 && { effects }),
          to,
        }));
        this.#add({ type: "chance", id: newId("blocks"), ...(when && { when }), outcomes });
        if (goes && !when) this.#isOver = true;
        return;
      }
      case "ask":
        this.#flush();
        this.#add({
          type: "choice",
          id: newId("blocks"),
          typed: true,
          ...(step.answers[0]!.keep && { keep: step.answers[0]!.keep }),
          options: step.answers.map(({ text, effects }) => ({
            id: newId("options"),
            text: text ?? "",
            ...(text === undefined && { anyOther: true }),
            ...(effects.length > 0 && { effects }),
            to: "continue" as const,
          })),
        });
        return;
      case "goto":
        this.#flush();
        this.#leave(step.held, step.to);
    }
  }

  #add(block: Block) {
    this.#blocks.push(block);
    this.#ruledOut = [];
  }

  #flush() {
    const lines = linesOf(this.#paragraph, (ways) => this.#wording(ways));
    this.#paragraph = [];
    for (const { held, text } of lines) {
      const when = conditionOf(held);
      this.#add({ type: "dialogue", id: newId("blocks"), speaker: "narrator", text, ...(when && { when }) });
    }
  }

  /** Words in a line that depend on conditions. Each way comes after those it rules out. */
  #wording(ways: Line[]): string {
    const cases: WordingCase[] = [];
    let text = "";
    for (const way of ways) {
      const when = conditionOf(way.held.filter(({ is }) => is));
      if (!when) {
        text = way.text;
        break;
      }
      cases.push({ id: newId("cases"), when, ...(way.text && { text: way.text }) });
    }
    return varied(this.#in.project, { cases, ...(text && { text }) });
  }

  #trigger(held: Held, effects: Effect[], also?: Condition) {
    if (effects.length === 0) return;
    const own = conditionOf(held);
    const when = also ? (all([own ?? true, also]) as Condition) : own;
    const last = this.#blocks.at(-1);
    if (last?.type === "trigger" && JSON.stringify(last.when) === JSON.stringify(when) && (!when || isApart(last, when))) {
      last.effects.push(...effects);
      return;
    }
    this.#add({ type: "trigger", id: newId("blocks"), ...(when && { when }), effects });
  }

  /** Goes somewhere without asking the player. */
  #leave(held: Held, to: Destination | "ending") {
    if (to === "ending") {
      // Checks cannot end a story, but a scene can.
      if (held.length === 0) {
        this.#scene.next = "ending";
        this.#isOver = true;
        return;
      }
      const end = this.#part("the end");
      this.#in.project.scenes[end]!.next = "ending";
      to = { scene: end };
    }
    const left = held.filter(
      (one) => !this.#ruledOut.some((out) => out.length === 1 && out[0]!.guard === one.guard && out[0]!.is !== one.is),
    );
    const last = this.#blocks.at(-1);
    const when = conditionOf(left);
    if (!when) {
      this.#isOver = true;
      if (last?.type === "check" && this.#ruledOut.length > 0) last.otherwise = to;
      else this.#scene.next = typeof to === "object" ? to : "unset";
      return;
    }
    const branch = { id: newId("branches"), when, to };
    if (last?.type === "check" && this.#ruledOut.length > 0) last.branches.push(branch);
    else this.#add({ type: "check", id: newId("blocks"), branches: [branch], otherwise: "continue" });
    this.#ruledOut.push(left);
  }

  // ---- Conditions that have to be remembered ----

  #helpers = new Map<Guard, string>();

  /**
   * Finds the conditions that are used again after something they depend on
   * has changed. Twine looked at them only once, so a flag keeps the answer.
   */
  #keepForLater(steps: Step[]) {
    const codes = new Map<Guard, string>();
    const changed = new Map<Guard, boolean>();
    const need = (held: Held) => {
      for (const { guard } of held) {
        if (changed.get(guard) && !this.#helpers.has(guard)) {
          this.#helpers.set(guard, this.#in.values.helper(short(`${this.#name}: ${codes.get(guard) ?? ""}`)));
        }
      }
    };
    const change = (name: string) => {
      for (const guard of codes.keys()) if (guard.reads.has(name)) changed.set(guard, true);
    };
    /** Changes with the same condition are one block, which looks once. */
    let group: { held: Held; names: string[] } | null = null;
    const settle = () => {
      group?.names.forEach(change);
      group = null;
    };
    const ways: Way[] = [];
    for (const step of steps) {
      if (step.type === "change" && !step.when) {
        if (group && !isSame((group as { held: Held }).held, step.held)) settle();
        if (!group) need(step.held);
        group ??= { held: step.held, names: [] };
        group.names.push(step.name);
        continue;
      }
      if (step.type === "piece" && !step.piece.text.trim()) continue;
      settle();
      if (step.type === "guard") {
        need(step.held);
        codes.set(step.guard, step.code);
      } else if (step.type === "piece") need(step.piece.held);
      else if (step.type === "goto") need(step.held);
      else if (step.type === "way") ways.push(step.way);
      else if (step.type === "ask") change(step.name);
      else if (step.type === "change" || step.type === "chance") {
        need(step.held);
        if (step.name) change(step.name);
      }
    }
    settle();
    // What a click changes can matter to the other links.
    const isSplit = ways.filter((way) => way.reveals).length > 1 || this.#isPart;
    if (isSplit) change(visits);
    for (const way of ways) {
      eachNode(way.reveals ?? [], (node) => node.type === "set" && change(node.name));
    }
    for (const way of ways) need(way.held);
  }

  // ---- Links that show more instead of leading on ----

  #reveal() {
    const reveals = this.#ways.filter((way) => way.reveals);
    if (reveals.length === 0) return;
    const others = this.#ways.filter((way) => !way.reveals);
    const leads = (nodes: Node[]) => {
      let found = false;
      eachNode(nodes, (node) => (found ||= node.type === "link" || node.type === "goto"));
      return found;
    };
    const [first, ...more] = reveals as [Way, ...Way[]];
    const canStay = others.length === 0 && first.held.length === 0;
    if (more.length === 0 && (canStay || others.length > 0)) {
      // It is one of the options, and the rest are there again afterwards.
      this.#offer(first, others);
      this.#go(first.reveals!, others);
      return;
    }
    if (others.length === 0 && reveals.every((way) => way.held.length === 0) && !reveals.some((way) => leads(way.reveals!))) {
      for (const way of reveals) {
        this.#offer(way, []);
        this.#go(way.reveals!, []);
      }
      return;
    }
    this.#split(reveals, others);
  }

  #offer(way: Way, others: Way[]) {
    this.#add({
      type: "choice",
      id: newId("blocks"),
      options: [{ ...this.#option(way), to: "continue" as const }, ...others.map((other) => this.#option(other))],
    });
  }

  /** Gives every link that shows more a scene, and all the links one to come back to. */
  #split(reveals: Way[], others: Way[]) {
    const { project, values } = this.#in;
    const hub = this.#part("links");
    this.#scene.next = { scene: hub };
    this.#isOver = true;
    const options: Way[] = [];
    const later: Way[] = [];
    const resets: Effect[] = [];
    for (const way of reveals) {
      const flag = values.helper(short(`${this.#name}: ${way.text}`));
      const opened: Guard = { when: { type: "flag", flag, is: true }, reads: new Set() };
      resets.push({ type: "setFlag", flag, value: false });
      const scene = this.#part(way.text);
      options.push({
        ...way,
        held: [...way.held, { guard: opened, is: false }],
        to: { scene },
        effects: [...way.effects, { type: "setFlag", flag, value: true }],
      });
      const maker = new SceneMaker(this.#in, scene, this.#name, true);
      const inside = maker.show(way.reveals!, hub);
      later.push(...inside.map((one) => ({ ...one, held: [{ guard: opened, is: true }, ...one.held] })));
    }
    this.#blocks.unshift({ type: "trigger", id: newId("blocks"), effects: resets });
    project.scenes[hub]!.blocks = [
      {
        type: "choice",
        id: newId("blocks"),
        options: [...options, ...others, ...later].map((way) => this.#option(way)),
      },
    ];
  }

  /** Makes a scene for what a click shows, and gives the links in it. */
  show(nodes: Node[], hub: string): Way[] {
    // Another click in there is one more step, without a way around it.
    const inside: Way[] = [];
    let left: Node[] | null = nodes;
    while (left) {
      const next: Node[] = left;
      left = null;
      this.#ways = [];
      const steps = new Steps(this.#in, this.#places, this.#name, (is) => (this.#isUndecided ||= is)).of(next);
      this.#keepForLater(steps);
      for (const step of steps) if (!this.#isOver) this.#step(step);
      this.#flush();
      const reveals = this.#ways.filter((way) => way.reveals);
      inside.push(...this.#ways.filter((way) => !way.reveals));
      if (reveals.length === 0 || this.#isOver) break;
      this.#offer({ ...reveals[0]!, held: [] }, []);
      left = reveals.flatMap((way) => way.reveals!);
    }
    this.#scene.blocks = this.#blocks;
    if (!this.#isOver) this.#scene.next = { scene: hub };
    return this.#isOver ? [] : inside;
  }

  #part(name: string): string {
    return addPart(this.#in.project, `${this.#name}: ${short(name, 60)}`);
  }
}

/** Adds words that vary, unless there are such already, and gives what shows them. */
function varied(project: Project, says: Pick<Wording, "varies" | "cases" | "text">): string {
  const key = ({ varies, cases = [], text }: typeof says) =>
    JSON.stringify([varies, cases.map((one) => [one.when, one.text]), text]);
  const same = project.world.wordings.find((wording) => key(wording) === key(says));
  if (same) return `{${same.id}}`;
  const texts = [...(says.cases ?? []).map((one) => one.text), says.text].flatMap((text) => text?.trim() || []);
  return `{${addNamed(project, texts.join(" or "), says)}}`;
}

function addPart(project: Project, name: string): string {
  const id = newId("scenes");
  project.scenes[id] = { name, blocks: [] };
  return id;
}

/** Whether a trigger can take one more effect without its condition changing first. */
function isApart(trigger: Extract<Block, { type: "trigger" }>, when: Condition): boolean {
  const text = JSON.stringify(when);
  return !trigger.effects.some((effect) => Object.values(effect).some((id) => typeof id === "string" && text.includes(`"${id}"`)));
}

function isAlike(a: Way, b: Way): boolean {
  if (a.reveals || b.reveals) return false;
  return a.text === b.text && isSame(a.held, b.held) && JSON.stringify([a.to, a.effects]) === JSON.stringify([b.to, b.effects]);
}

function conditionOf(held: Held): Condition | undefined {
  const found = all(held.map(({ guard, is }) => (is ? guard.when : opposite(guard.when))));
  return typeof found === "boolean" ? undefined : found;
}

/** Puts what is in a passage in one row, each with the conditions it is under. */
class Steps {
  #in: Context;
  #places: Places;
  #name: string;
  #undecided: (is: boolean) => void;
  #steps: Step[] = [];
  #bold = false;
  #italic = false;
  /** The passages that are being shown inside this one. */
  #inside: string[] = [];

  constructor(context: Context, places: Places, name: string, undecided: (is: boolean) => void) {
    this.#in = context;
    this.#places = places;
    this.#name = name;
    this.#undecided = undecided;
  }

  of(nodes: Node[]): Step[] {
    this.#all(nodes, []);
    return this.#steps;
  }

  #all(nodes: Node[], held: Held) {
    for (const node of nodes) this.#one(node, held);
  }

  #piece(held: Held, text: string, more: Partial<Piece> = {}) {
    this.#steps.push({ type: "piece", piece: { held, text, bold: this.#bold, italic: this.#italic, ...more } });
  }

  #lose(why: Why, code: string) {
    this.#in.lose(why, code);
    // It could have led somewhere.
    if (why === "code" || why === "target" || /\bgoto\b|onclick/i.test(code)) this.#undecided(true);
  }

  #one(node: Node, held: Held) {
    const { values, passages } = this.#in;
    switch (node.type) {
      case "text": {
        const parts = node.text.split(/\n[ \t]*\n\s*/);
        parts.forEach((text, index) => {
          if (index > 0) this.#steps.push({ type: "break" });
          if (text) this.#piece(held, text);
        });
        return;
      }
      case "break":
        this.#steps.push({ type: "break" });
        return;
      case "style":
        if (node.style === "bold") this.#bold = node.on;
        else this.#italic = node.on;
        return;
      case "value": {
        const shown = values.shown(node.of);
        const odds = shown ? undefined : values.odds(node.of);
        if (odds && odds.size <= mostTexts) {
          this.#vary(odds, held, node.code);
          return;
        }
        if (shown && "id" in shown) this.#piece(held, `{${shown.id}}`, { isValue: true });
        else if (shown) this.#piece(held, shown.text);
        else {
          // The code stays in the text, so that no sentence has a hole in it.
          this.#lose(isRandom(node.of) ? "random" : "value", node.code);
          this.#piece(held, node.code);
        }
        return;
      }
      case "set": {
        const changes = values.isConstant(node.name)
          ? []
          : this.#rolling(held, node.code, (places) => values.change(node.name, node.value, places));
        if (!changes) this.#lose(whyOf(node.value), node.code);
        for (const { when, effects, outcomes } of changes ?? []) {
          if (outcomes) this.#steps.push({ type: "chance", held, name: node.name, outcomes });
          else this.#steps.push({ type: "change", held, name: node.name, when, effects });
        }
        return;
      }
      case "if":
        this.#if(node.branches, held);
        return;
      case "goto":
        if (typeof node.to === "object" && "oneOf" in node.to) {
          const ways: Odds = new Map();
          for (const to of node.to.oneOf) ways.set(to, (ways.get(to) ?? 0) + 1);
          const outcomes = [...simplest(ways)].map(([passage, weight]) => ({
            weight,
            to: this.#to({ passage: String(passage) }, node.code),
          }));
          this.#steps.push({ type: "chance", held, outcomes });
          return;
        }
        this.#steps.push({
          type: "goto",
          held,
          to: node.to === "restart" ? "ending" : this.#to(node.to, node.code),
        });
        return;
      case "include": {
        const nodes = passages.get(node.passage);
        if (!nodes || this.#inside.includes(node.passage) || this.#inside.length > 8) {
          this.#lose(nodes ? "code" : "missing", node.passage);
          return;
        }
        this.#inside.push(node.passage);
        this.#all(nodes, held);
        this.#inside.pop();
        return;
      }
      case "input": {
        // A question cannot be left out, so one under a condition is not the same.
        const answers = node.isTyped && held.length === 0 ? values.answers(node.name) : null;
        if (answers) this.#steps.push({ type: "ask", name: node.name, answers });
        else this.#lose("input", node.code);
        return;
      }
      case "lost":
        this.#lose(node.why, node.code);
        if (node.why === "value") this.#piece(held, node.code);
        return;
      case "link":
        this.#link(node, held);
    }
  }

  /**
   * Works something out that chance can have a part in. Each roll becomes a
   * step of its own with a flag for how it went, but only if it all works out.
   */
  #rolling<T>(held: Held, code: string, work: (places: Places) => T | null): T | null {
    const { values, project } = this.#in;
    const { flags } = project.world;
    const count = flags.length;
    const isClear = work({ ...this.#places, roll: () => ({ type: "flag", flag: "", is: true }) }) !== null;
    // That was only a try, which leaves nothing behind.
    flags.length = count;
    if (!isClear) return null;
    return work({
      ...this.#places,
      roll: (odds) => {
        const flag = values.helper(short(`${this.#name}: ${code}`));
        const outcomes = [...odds].map(([value, weight]): { weight: number; effects: Effect[] } => ({
          weight,
          effects: [{ type: "setFlag", flag, value: value === true }],
        }));
        this.#steps.push({ type: "chance", held, outcomes });
        return { type: "flag", flag, is: true };
      },
    });
  }

  /** Shows one of several texts, which takes a flag for each but the last. */
  #vary(odds: Odds, held: Held, code: string) {
    const texts = [...odds.keys()].map(String);
    // Words that are as likely as each other need nothing to remember them by.
    if (texts.length > 1 && new Set(odds.values()).size === 1 && [...odds.keys()].every((one) => typeof one === "string")) {
      const cases = texts.map((text) => ({ id: newId("cases"), ...(text && { text: text.replace(/[*{]/g, "\\$&") }) }));
      this.#piece(held, varied(this.#in.project, { varies: "random", cases }), { isValue: true, isVaried: true });
      return;
    }
    const flags = texts.slice(0, -1).map((text) => this.#in.values.helper(short(`${this.#name}: ${text || code}`)));
    const outcomes = [...odds.values()].map((weight, index) => ({
      weight,
      effects: flags.map((flag, other): Effect => ({ type: "setFlag", flag, value: other === index })),
    }));
    if (flags.length > 0) this.#steps.push({ type: "chance", held, outcomes });
    let left = held;
    texts.forEach((text, index) => {
      const flag = flags[index];
      const guard: Guard | undefined = flag ? { when: { type: "flag", flag, is: true }, reads: new Set() } : undefined;
      if (text) this.#piece(guard ? [...left, { guard, is: true }] : left, text);
      if (guard) left = [...left, { guard, is: false }];
    });
  }

  #if(branches: Branch[], held: Held) {
    let left = held;
    for (const { when, body } of branches) {
      if (!when) {
        this.#all(body, left);
        return;
      }
      const { of, code } = when;
      let found = of ? this.#rolling(left, code, (places) => this.#in.values.condition(of, places)) : null;
      const isClear = found !== null;
      if (found === null) {
        this.#in.lose("condition", when.code);
        found = this.#in.values.standIn(when.code);
      }
      if (found === true) {
        this.#all(body, left);
        return;
      }
      if (found === false) continue;
      const guard: Guard = { when: found, reads: isClear && when.of ? reads(when.of) : new Set() };
      this.#steps.push({ type: "guard", guard, held: left, code: when.code });
      this.#all(body, [...left, { guard, is: true }]);
      left = [...left, { guard, is: false }];
    }
  }

  #to(to: Target, code: string): Destination {
    if (to === "restart") return "unset";
    if (to === "back") {
      const scene = this.#in.back();
      if (scene) return { scene };
    } else if (typeof to === "object" && "passage" in to) {
      const scene = this.#in.sceneOf(to.passage);
      if (scene) return { scene };
      this.#in.lose("missing", code);
      return "unset";
    }
    this.#in.lose("target", code);
    return "unset";
  }

  #link({ text, to, then, code }: Extract<Node, { type: "link" }>, held: Held) {
    // Starting again is up to the game, and here the story is over.
    if (to === "restart" || (then.length === 1 && then[0]!.type === "goto" && then[0]!.to === "restart")) return;
    const { values } = this.#in;
    const words = text.flatMap((node): Piece[] => {
      const plain = { held: [], bold: false, italic: false };
      if (node.type === "text") return [{ ...plain, text: node.text }];
      if (node.type !== "value") return [];
      const shown = values.shown(node.of);
      if (shown && "id" in shown) return [{ ...plain, text: `{${shown.id}}`, isValue: true }];
      if (!shown) this.#in.lose("value", node.code);
      return [{ ...plain, text: shown ? shown.text : node.code }];
    });
    const name = written(words).replace(/\s*\n\s*/g, " ") || (typeof to === "object" && "passage" in to ? to.passage : "");
    for (const word of words) this.#piece(held, word.text, { isLink: true, isValue: word.isValue });

    const add = (more: Pick<Way, "to" | "effects" | "reveals">) =>
      this.#steps.push({ type: "way", way: { held, text: name, ...more } });
    const nodes = then.filter((node) => node.type !== "text" || node.text.trim());
    const end = nodes.at(-1);
    const goes = to ?? (end?.type === "goto" ? end.to : undefined);
    const inside = to === undefined && goes ? nodes.slice(0, -1) : nodes;
    const seen = (all: Node[]): boolean =>
      all.some(
        (node) =>
          (node.type === "text" && node.text.trim() !== "") ||
          ["value", "link", "include"].includes(node.type) ||
          (node.type === "if" && node.branches.some((branch) => seen(branch.body))),
      );
    const leaves = (all: Node[]): boolean =>
      all.some((node) => node.type === "goto" || (node.type === "if" && node.branches.some((b) => leaves(b.body))));

    if (goes) {
      const effects: Effect[] = [];
      // What is up to chance is only decided after the click.
      let isPlain = !(typeof goes === "object" && "oneOf" in goes);
      const said: [Why, string][] = [];
      for (const node of inside) {
        if (node.type === "lost" || node.type === "input") said.push([node.type === "lost" ? node.why : "input", node.code]);
        if (node.type === "if" || (node.type === "goto" && node !== end)) isPlain = false;
        if (node.type !== "set" || values.isConstant(node.name)) continue;
        const changes = values.change(node.name, node.value, this.#places);
        if (isRandom(node.value)) isPlain = false;
        else if (!changes) said.push(["change", node.code]);
        else if (changes.some((change) => change.when)) isPlain = false;
        else effects.push(...changes.flatMap((change) => change.effects));
      }
      if (isPlain) {
        for (const [why, lost] of said) this.#in.lose(why, lost);
        add({ to: this.#to(goes, code), effects });
        return;
      }
    }
    if (goes || (leaves(nodes) && !seen(nodes))) {
      // What happens depends on something, which takes a scene in between.
      const scene = addPart(this.#in.project, `${this.#name}: ${short(name, 60)}`);
      const all = goes && to !== undefined ? [...inside, { type: "goto" as const, to, code }] : nodes;
      new SceneMaker(this.#in, scene, this.#name, true).make(all);
      add({ to: { scene }, effects: [] });
      return;
    }
    add({ to: "continue", effects: [], reveals: then });
  }
}
