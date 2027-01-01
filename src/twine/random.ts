/** Works out what a random value can be, and how likely that is. */

import type { Compare, Expression } from "./expression";

export type Literal = string | number | boolean;

/** Each value it can be, with how often that comes up next to the others. */
export type Odds = Map<Literal, number>;

/** Any number between two others, as from "Math.random()". */
interface Between {
  from: number;
  to: number;
}

/** More combinations than this are not worth working out. */
const mostWays = 20_000;

/** Whether there is chance anywhere in it. */
export function isRandom(of: Expression): boolean {
  return of.type === "random" || of.type === "fraction" || partsOf(of).some(isRandom);
}

function partsOf(of: Expression): Expression[] {
  if ("left" in of) return [of.left, of.right];
  if (of.type === "not" || of.type === "limit" || of.type === "whole") return [of.of];
  return of.type === "list" || of.type === "random" ? of.of : [];
}

/** The odds of something that depends on nothing but chance, or nothing. */
export function oddsOf(of: Expression, literal: (of: Expression) => Literal | undefined): Odds | undefined {
  const found = isRandom(of) ? work(of, literal) : undefined;
  return found instanceof Map ? simplest(found) : undefined;
}

/** The largest parts that depend on nothing but chance. */
export function randomParts(of: Expression, literal: (of: Expression) => Literal | undefined): Expression[] {
  if (!isRandom(of)) return [];
  return work(of, literal) instanceof Map ? [of] : partsOf(of).flatMap((part) => randomParts(part, literal));
}

/** The same with a value in place of one part. */
export function withValue(of: Expression, part: Expression, value: Literal): Expression {
  if (of === part) return { type: typeof value, value } as Expression;
  if ("left" in of) return { ...of, left: withValue(of.left, part, value), right: withValue(of.right, part, value) };
  if (of.type === "not" || of.type === "limit" || of.type === "whole") return { ...of, of: withValue(of.of, part, value) };
  if (of.type === "list" || of.type === "random") return { ...of, of: of.of.map((one) => withValue(one, part, value)) };
  return of;
}

function work(of: Expression, literal: (of: Expression) => Literal | undefined): Odds | Between | undefined {
  const known = literal(of);
  if (known !== undefined) return new Map([[known, 1]]);
  const inside = (one: Expression) => work(one, literal);
  switch (of.type) {
    case "fraction":
      return { from: 0, to: 1 };
    case "random": {
      const all: Odds = new Map();
      for (const one of of.of) {
        const value = literal(one);
        if (value === undefined) return undefined;
        add(all, value, 1);
      }
      return all;
    }
    case "whole": {
      const found = inside(of.of);
      if (!found) return undefined;
      const round = Math[of.how];
      if (found instanceof Map) return each(found, (value) => (typeof value === "number" ? round(value) : undefined));
      // Each whole number gets as much as there is between its edges.
      const before = { floor: 0, round: 0.5, ceil: 1 }[of.how];
      const all: Odds = new Map();
      const first = Math.floor(found.from + before);
      if (found.to - found.from > mostWays) return undefined;
      for (let value = first; value - before < found.to; value++) {
        const share = Math.min(found.to, value - before + 1) - Math.max(found.from, value - before);
        if (share > 1e-9) add(all, value, share);
      }
      return all;
    }
    case "limit": {
      const found = inside(of.of);
      if (!(found instanceof Map)) return undefined;
      const { min = -Infinity, max = Infinity } = of;
      return each(found, (value) => (typeof value === "number" ? Math.max(min, Math.min(max, value)) : undefined));
    }
    case "not": {
      const found = inside(of.of);
      return found instanceof Map ? each(found, (value) => !value) : undefined;
    }
    case "contains": {
      const { left, right } = of;
      const found = inside(right);
      if (left.type !== "list" || !(found instanceof Map)) return undefined;
      const list = left.of.map(literal);
      return list.includes(undefined) ? undefined : each(found, (value) => list.includes(value));
    }
    case "and":
    case "or":
    case "compare":
    case "math": {
      const [left, right] = [inside(of.left), inside(of.right)];
      if (!left || !right) return undefined;
      if (left instanceof Map && right instanceof Map) return both(left, right, of);
      return between(left, right, of);
    }
    default:
      return undefined;
  }
}

type Joined = Extract<Expression, { left: Expression }>;

function both(left: Odds, right: Odds, of: Joined): Odds | undefined {
  if (left.size * right.size > mostWays) return undefined;
  const all: Odds = new Map();
  for (const [a, often] of left) {
    for (const [b, times] of right) {
      const value = joined(a, b, of);
      if (value === undefined) return undefined;
      add(all, value, often * times);
    }
  }
  return all;
}

function joined(a: Literal, b: Literal, of: Joined): Literal | undefined {
  if (of.type === "and") return Boolean(a) && Boolean(b);
  if (of.type === "or") return Boolean(a) || Boolean(b);
  if (of.type === "compare") {
    if (of.compare === "==") return a === b;
    if (of.compare === "!=") return a !== b;
  }
  if (of.type === "math" && of.sign === "+" && typeof a === "string" && typeof b === "string") return a + b;
  if (typeof a !== "number" || typeof b !== "number") return undefined;
  if (of.type === "compare") return { "<": a < b, "<=": a <= b, ">": a > b, ">=": a >= b, "==": false, "!=": true }[of.compare];
  if (of.type !== "math") return undefined;
  const found = { "+": a + b, "-": a - b, "*": a * b, "/": a / b, "%": a % b }[of.sign];
  return Number.isFinite(found) ? found : undefined;
}

/** Any number in a range, and one that is certain. */
function between(left: Odds | Between, right: Odds | Between, of: Joined): Odds | Between | undefined {
  const [range, other] = left instanceof Map ? [right as Between, left] : [left, right];
  if (!(other instanceof Map) || other.size !== 1) return undefined;
  const [value] = other.keys();
  if (typeof value !== "number") return undefined;
  const isTurned = left instanceof Map;
  if (of.type === "math") {
    const ends = [range.from, range.to].map((end) => (isTurned ? joined(value, end, of) : joined(end, value, of)));
    const [a, b] = ends;
    if (of.sign === "%" || (of.sign === "/" && isTurned) || typeof a !== "number" || typeof b !== "number" || a === b) return undefined;
    return { from: Math.min(a, b), to: Math.max(a, b) };
  }
  if (of.type !== "compare") return undefined;
  const below = Math.max(0, Math.min(1, (value - range.from) / (range.to - range.from)));
  const isLess = (["<", "<="] as Compare[]).includes(of.compare);
  if (!isLess && of.compare !== ">" && of.compare !== ">=") return undefined;
  const often = isLess !== isTurned ? below : 1 - below;
  const all: Odds = new Map();
  if (often > 0) all.set(true, often);
  if (often < 1) all.set(false, 1 - often);
  return all;
}

function each(odds: Odds, change: (value: Literal) => Literal | undefined): Odds | undefined {
  const all: Odds = new Map();
  for (const [value, often] of odds) {
    const next = change(value);
    if (next === undefined) return undefined;
    add(all, next, often);
  }
  return all;
}

function add(odds: Odds, value: Literal, often: number) {
  odds.set(value, (odds.get(value) ?? 0) + often);
}

/** The same odds in whole numbers, which add up to 100 when they can. */
export function simplest(odds: Odds): Odds {
  const isWhole = [...odds.values()].every(Number.isInteger);
  const all = new Map([...odds].map(([value, often]) => [value, isWhole ? often : Math.max(1, Math.round(often * 1e6))]));
  const shared = [...all.values()].reduce(commonest);
  const sum = [...all.values()].reduce((a, b) => a + b, 0) / shared;
  const scale = (100 % sum === 0 ? 100 / sum : 1) / shared;
  return new Map([...all].map(([value, often]) => [value, often * scale]));
}

/** The largest number that divides both. */
function commonest(a: number, b: number): number {
  return b === 0 ? a : commonest(b, a % b);
}
