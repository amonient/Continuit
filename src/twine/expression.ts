/**
 * The little language that Twine stories use for values and conditions. Each
 * story format has its own words for much the same things.
 */

import { isRandom } from "./random";

export type Compare = "==" | "!=" | "<" | "<=" | ">" | ">=";

export type Expression =
  | { type: "number"; value: number }
  | { type: "string"; value: string }
  | { type: "boolean"; value: boolean }
  /** The name has no `$`, and has dots for what is inside an object. */
  | { type: "variable"; name: string }
  | { type: "list"; of: Expression[] }
  | { type: "object"; of: [string, Expression][] }
  | { type: "not"; of: Expression }
  | { type: "and" | "or"; left: Expression; right: Expression }
  | { type: "compare"; compare: Compare; left: Expression; right: Expression }
  | { type: "contains"; left: Expression; right: Expression }
  | { type: "math"; sign: "+" | "-" | "*" | "/" | "%"; left: Expression; right: Expression }
  /** A number that goes no lower or higher than this. */
  | { type: "limit"; of: Expression; min?: number; max?: number }
  /** One of these, each as likely as the others. */
  | { type: "random"; of: Expression[] }
  /** Any number from 0 up to 1, as "Math.random()" gives. */
  | { type: "fraction" }
  /** A number without what is behind the point. Only chance needs it. */
  | { type: "whole"; how: "floor" | "ceil" | "round"; of: Expression }
  /** How often the player was in a passage, or in this one. */
  | { type: "visits"; passage?: string };

/** In "plain" JavaScript, as Chapbook and Snowman have it, variables have no mark. */
export type Dialect = "harlowe" | "sugarcube" | "plain";

export interface Assignment {
  name: string;
  value: Expression;
}

/** Said of code that has no counterpart in Continuit. */
export class Unclear extends Error {
  isRandom: boolean;
  constructor(isRandom = false) {
    super("This cannot be expressed");
    this.isRandom = isRandom;
  }
}

/** Reads a condition or value, or throws `Unclear`. */
export function readExpression(code: string, dialect: Dialect): Expression {
  const parser = new Parser(code, dialect);
  const found = parser.expression();
  parser.end();
  return found;
}

/** Reads what a `set` does, or throws `Unclear`. */
export function readAssignments(code: string, dialect: Dialect): Assignment[] {
  const parser = new Parser(code, dialect);
  const found: Assignment[] = [];
  while (!parser.isDone()) {
    found.push(...parser.assignment());
    if (!parser.isDone() && !parser.take(",") && !parser.take(";")) throw new Unclear();
  }
  return found.flatMap(({ name, value }) => spread(name, value));
}

/** Takes code apart where one of these is, outside of quotes and brackets. */
export function split(code: string, marks: string): string[] {
  const parts = [""];
  let depth = 0;
  for (const [piece] of code.matchAll(/"(?:\\[^]|[^"\\])*"|(?<!\w)'(?:\\[^]|[^'\\])*'|[^]/g)) {
    if ("([{".includes(piece)) depth++;
    if (")]}".includes(piece)) depth--;
    if (depth === 0 && marks.includes(piece)) parts.push("");
    else parts[parts.length - 1] += piece;
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** Gives everything inside an object a variable of its own. */
function spread(name: string, value: Expression): Assignment[] {
  if (value.type !== "object") return [{ name, value }];
  return value.of.flatMap(([key, inside]) => spread(`${name}.${key}`, inside));
}

type Token =
  | { type: "number"; value: number }
  | { type: "string"; value: string }
  | { type: "variable" | "word" | "sign"; value: string };

const signs =
  /^(?:\.\.\.|===|!==|==|!=|<=|>=|&&|\|\||\+=|-=|\*=|\/=|%=|\+\+|--|[!<>=+\-*/%()[\]{},.:;?])/;

function tokens(code: string, dialect: Dialect): Token[] {
  const found: Token[] = [];
  let at = 0;
  while (at < code.length) {
    const rest = code.slice(at);
    const last = found.at(-1);
    let match: RegExpMatchArray | null;
    if ((match = rest.match(/^\s+/))) {
      // Only separates.
    } else if (dialect === "harlowe" && last && (match = rest.match(/^'s\s+/))) {
      found.push({ type: "sign", value: "'s" });
    } else if ((match = rest.match(/^\d+(?:\.\d+)?(?![\w.])/))) {
      found.push({ type: "number", value: Number(match[0]) });
    } else if ((match = rest.match(/^(["'`])((?:\\[^]|(?!\1)[^\\])*)\1/))) {
      if (match[1] === "`" && match[2]!.includes("${")) throw new Unclear();
      found.push({ type: "string", value: unescape(match[2]!) });
    } else if (dialect !== "plain" && (match = rest.match(/^\$([A-Za-z_]\w*)|^_[A-Za-z]\w*/))) {
      found.push({ type: "variable", value: match[1] ?? match[0] });
    } else if ((match = rest.match(/^[A-Za-z_$][\w$]*(?:-[a-z]+)*/))) {
      // Harlowe has dashes in the names of its macros, and others mean minus.
      if (dialect !== "harlowe") match = rest.match(/^[A-Za-z_$][\w$]*/)!;
      found.push({ type: "word", value: match[0] });
    } else if ((match = rest.match(signs))) {
      found.push({ type: "sign", value: match[0] });
    } else {
      throw new Unclear();
    }
    at += match[0].length;
  }
  return found;
}

function unescape(text: string): string {
  return text.replace(/\\([^])/g, (_, character: string) =>
    character === "n" ? "\n" : character === "t" ? " " : character,
  );
}

const comparisons: Record<string, Compare> = {
  "==": "==",
  "===": "==",
  eq: "==",
  "!=": "!=",
  "!==": "!=",
  neq: "!=",
  isnot: "!=",
  "<": "<",
  lt: "<",
  "<=": "<=",
  lte: "<=",
  ">": ">",
  gt: ">",
  ">=": ">=",
  gte: ">=",
};

const turned: Record<Compare, Compare> = { "==": "==", "!=": "!=", "<": ">", "<=": ">=", ">": "<", ">=": "<=" };

/** "-$n > 3" is the same as "$n < -3", and only that can be a condition here. */
function compared(compare: Compare, left: Expression, right: Expression): Expression {
  for (const [minus, other, how] of [[left, right, turned[compare]], [right, left, compare]] as const) {
    const isMinus = minus.type === "math" && minus.sign === "-" && minus.left.type === "number" && minus.left.value === 0;
    if (!isMinus || other.type !== "number") continue;
    return { type: "compare", compare: how, left: minus.right, right: { type: "number", value: 0 - other.value } };
  }
  return { type: "compare", compare, left, right };
}

const randomWords = ["random", "either", "shuffled", "randomfloat"];
/** More numbers than this to pick from are not worth listing. */
const mostNumbers = 1000;

/** What the usual functions for chance give. */
function picked(name: string, given: Expression[]): Expression {
  if (name === "either") {
    const of = given.flatMap((one) => (one.type === "list" ? one.of : [one]));
    if (of.length > 0) return { type: "random", of };
  }
  const numbers = given.map((one) => (one.type === "number" ? one.value : NaN));
  const [a, b = 0] = numbers;
  if (a === undefined || numbers.length > 2 || numbers.some(Number.isNaN)) throw new Unclear(true);
  const [from, to] = [Math.min(a, b), Math.max(a, b)];
  if (name === "randomfloat") {
    const size: Expression = { type: "math", sign: "*", left: { type: "fraction" }, right: { type: "number", value: to - from } };
    return { type: "math", sign: "+", left: size, right: { type: "number", value: from } };
  }
  const count = to - from + 1;
  if (name !== "random" || !Number.isInteger(from) || !Number.isInteger(to) || count > mostNumbers) throw new Unclear(true);
  return { type: "random", of: Array.from({ length: count }, (_, index) => ({ type: "number", value: from + index })) };
}

const limits = ["min", "max", "clamp"];

/** What the usual functions for the least and the most of two numbers mean. */
function limited(name: string, given: Expression[]): Expression {
  const numbers = given.flatMap((one) => (one.type === "number" ? [one.value] : []));
  const [of, ...more] = given.filter((one) => one.type !== "number");
  if (!of || more.length > 0) throw new Unclear();
  if (name === "clamp" && numbers.length === 2) {
    return { type: "limit", of, min: Math.min(...numbers), max: Math.max(...numbers) };
  }
  if (numbers.length !== 1) throw new Unclear();
  // The larger of 0 and something is that thing, but never less than 0.
  if (name === "max") return { type: "limit", of, min: numbers[0] };
  if (name === "min") return { type: "limit", of, max: numbers[0] };
  throw new Unclear();
}

class Parser {
  #tokens: Token[];
  #at = 0;
  #dialect: Dialect;
  /** What `it` stands for. */
  #it: Expression | undefined;
  /** Harlowe lets `$a is 1 or 2` repeat what came before. */
  #last: { left: Expression; make: (left: Expression, right: Expression) => Expression } | undefined;

  constructor(code: string, dialect: Dialect) {
    this.#dialect = dialect;
    this.#tokens = tokens(code, dialect);
  }

  isDone(): boolean {
    return this.#at >= this.#tokens.length;
  }

  end() {
    if (!this.isDone()) throw new Unclear();
  }

  #peek(ahead = 0): string | undefined {
    const token = this.#tokens[this.#at + ahead];
    return token && token.type !== "string" && token.type !== "number" && token.type !== "variable"
      ? token.value
      : undefined;
  }

  take(...values: string[]): boolean {
    if (!values.every((value, index) => this.#peek(index) === value)) return false;
    this.#at += values.length;
    return true;
  }

  #need(value: string) {
    if (!this.take(value)) throw new Unclear();
  }

  // ---- Changing values ----

  assignment(): Assignment[] {
    if (this.#dialect === "harlowe") {
      const start = this.#at;
      // "(put: 5 into $x)" has it the other way around.
      const isPut = this.#tokens.slice(start).some((t) => t.type === "word" && t.value === "into");
      if (isPut) {
        const value = this.expression();
        this.#need("into");
        return [{ name: this.#target(), value }];
      }
    }
    for (const sign of ["++", "--"] as const) {
      if (this.take(sign)) return [this.#step(this.#target(), sign)];
    }
    const name = this.#target(true);
    const own: Expression = { type: "variable", name };
    for (const sign of ["++", "--"] as const) if (this.take(sign)) return [this.#step(name, sign)];
    this.#it = own;
    if (this.take("to") || this.take("=")) return [{ name, value: this.expression() }];
    for (const sign of ["+", "-", "*", "/", "%"] as const) {
      if (this.take(`${sign}=`)) {
        return [{ name, value: { type: "math", sign, left: own, right: this.expression() } }];
      }
    }
    // "$bag.push('rope')"
    if (this.take(".")) {
      const method = this.#peek();
      this.#at++;
      const sign = { push: "+", pushUnique: "+", delete: "-", deleteAll: "-" }[method ?? ""];
      this.#need("(");
      if (sign === "+" || sign === "-") {
        const right: Expression = { type: "list", of: this.#list(")") };
        return [{ name, value: { type: "math", sign, left: own, right } }];
      }
    }
    throw new Unclear();
  }

  #step(name: string, sign: "++" | "--"): Assignment {
    const left: Expression = { type: "variable", name };
    const one: Expression = { type: "number", value: 1 };
    return { name, value: { type: "math", sign: sign === "++" ? "+" : "-", left, right: one } };
  }

  #target(mayCall = false): string {
    // "(set: num-type $x to 1)"
    while (/-type$|^const$/.test(this.#peek() ?? "")) this.#at++;
    const found = this.#variable(mayCall);
    if (!found) throw new Unclear();
    return found;
  }

  /** A variable, with what is inside it. */
  #variable(mayCall = false): string | undefined {
    const token = this.#tokens[this.#at];
    let name: string;
    if (token?.type === "variable") name = token.value;
    else if (this.#dialect === "plain" && token?.type === "word") name = token.value;
    else return undefined;
    this.#at++;
    for (;;) {
      const next = this.#tokens[this.#at + 1];
      const isCall = this.#peek(2) === "(";
      if (this.#peek() === "." && next?.type === "word" && !(mayCall && isCall)) {
        if (isCall || next.value === "length") break;
        // Snowman keeps its variables in "s".
        name = this.#dialect === "plain" && name === "s" ? next.value : `${name}.${next.value}`;
        this.#at += 2;
      } else if (this.#peek() === "'s" && next?.type === "word") {
        if (next.value === "length") break;
        name = `${name}.${next.value}`;
        this.#at += 2;
      } else if (this.#peek() === "[" && next?.type === "string" && this.#peek(2) === "]") {
        name = `${name}.${next.value}`;
        this.#at += 3;
      } else break;
    }
    return name;
  }

  // ---- Values and conditions, from what binds the least to the most ----

  expression(): Expression {
    if (this.#dialect === "harlowe") return this.#inOrder();
    let left = this.#both();
    while (this.take("or") || this.take("||")) {
      left = { type: "or", left, right: this.#both() };
    }
    return left;
  }

  #both(): Expression {
    let left = this.#comparison();
    while (this.take("and") || this.take("&&")) {
      left = { type: "and", left, right: this.#comparison() };
    }
    return left;
  }

  /** In Harlowe, "and" and "or" bind equally, so they go from left to right. */
  #inOrder(): Expression {
    let left = this.#comparison();
    for (;;) {
      const type = this.take("and") ? "and" : this.take("or") ? "or" : undefined;
      if (!type) return left;
      left = { type, left, right: this.#repeated(this.#comparison()) };
    }
  }

  #repeated(right: Expression): Expression {
    const isValue = right.type === "number" || right.type === "string";
    if (!isValue || !this.#last) return right;
    return this.#last.make(this.#last.left, right);
  }

  #comparison(): Expression {
    let make = this.#comparer();
    let left: Expression;
    if (make) {
      // "$a > 2 and < 5"
      if (!this.#last) throw new Unclear();
      left = this.#last.left;
    } else {
      left = this.#sum();
      make = this.#comparer();
    }
    while (make) {
      this.#it = left;
      this.#last = { left, make };
      left = make(left, this.#sum());
      make = this.#comparer();
    }
    return left;
  }

  #comparer(): ((left: Expression, right: Expression) => Expression) | undefined {
    const contains = (left: Expression, right: Expression): Expression => ({ type: "contains", left, right });
    const not = (of: Expression): Expression => ({ type: "not", of });
    if (this.take("contains")) return contains;
    if (this.take("does", "not", "contain")) return (a, b) => not(contains(a, b));
    if (this.take("is", "not", "in")) return (a, b) => not(contains(b, a));
    if (this.take("is", "in")) return (a, b) => contains(b, a);
    let compare: Compare | undefined;
    if (this.take("is", "not")) compare = "!=";
    else if (this.#peek() === "is" && !["<", "<=", ">", ">="].includes(this.#peek(1) ?? "")) {
      this.#at++;
      compare = "==";
    } else {
      // "is > 2" means the same without the "is".
      this.take("is");
      compare = Object.hasOwn(comparisons, this.#peek() ?? "") ? comparisons[this.#peek()!] : undefined;
      if (!compare) return undefined;
      this.#at++;
    }
    return (left, right) => compared(compare, left, right);
  }

  #sum(): Expression {
    let left = this.#product();
    for (;;) {
      const sign = this.take("+") ? "+" : this.take("-") ? "-" : undefined;
      if (!sign) return left;
      left = { type: "math", sign, left, right: this.#product() };
    }
  }

  #product(): Expression {
    let left = this.#single();
    for (;;) {
      const sign = this.take("*") ? "*" : this.take("/") ? "/" : this.take("%") ? "%" : undefined;
      if (!sign) return left;
      left = { type: "math", sign, left, right: this.#single() };
    }
  }

  #single(): Expression {
    if (this.take("not") || this.take("!")) return { type: "not", of: this.#single() };
    if (this.take("-")) {
      const of = this.#single();
      if (of.type === "number") return { type: "number", value: -of.value };
      if (!["variable", "math", "limit", "random", "fraction", "whole"].includes(of.type)) throw new Unclear();
      return { type: "math", sign: "-", left: { type: "number", value: 0 }, right: of };
    }
    if (this.take("+")) return this.#single();

    const token = this.#tokens[this.#at];
    if (!token) throw new Unclear();
    if (token.type === "number" || token.type === "string") {
      this.#at++;
      return token as Expression;
    }
    if (this.take("(")) return this.#call();
    if (this.take("[")) {
      const of = this.#list("]");
      return this.take(".", "random", "(", ")") ? picked("either", of) : { type: "list", of };
    }
    if (this.take("{")) return this.#object();
    if (token.type === "word") {
      const found = this.#word(token.value);
      if (found) return found;
    }
    const name = this.#variable();
    if (!name) throw new Unclear();
    return this.#inside({ type: "variable", name });
  }

  /** What can follow a list: whether something is in it. */
  #inside(list: Expression): Expression {
    if (this.take(".", "clamp", "(")) return limited("clamp", [list, ...this.#list(")")]);
    if (this.#peek() !== "." || this.#peek(2) !== "(") {
      if (this.#peek() === "." || this.#peek() === "'s" || this.#peek() === "[") throw new Unclear();
      return list;
    }
    const method = this.#peek(1)!;
    if (!["includes", "contains", "includesAny", "includesAll", "has"].includes(method)) throw new Unclear();
    this.#at += 3;
    const all = this.#list(")").map((right): Expression => ({ type: "contains", left: list, right }));
    if (all.length === 0) throw new Unclear();
    return all.reduce((left, right) => ({ type: method === "includesAny" ? "or" : "and", left, right }));
  }

  #word(word: string): Expression | undefined {
    const lower = word.toLowerCase();
    if (lower === "true" || lower === "false") {
      this.#at++;
      return { type: "boolean", value: lower === "true" };
    }
    if (this.#dialect === "harlowe") {
      if (lower === "it" && this.#it) {
        this.#at++;
        return this.#it;
      }
      if (lower === "visits" || lower === "visit") {
        this.#at++;
        return { type: "visits" };
      }
      throw new Unclear();
    }
    if (["visited", "hasVisited", "passage"].includes(word)) {
      if (this.take("passage", ".", "visits")) return { type: "visits" };
      if (this.#peek(1) !== "(" || word === "passage") throw new Unclear();
      this.#at += 2;
      const names = this.#list(")");
      if (names.length > 1 || names.some((name) => name.type !== "string")) throw new Unclear();
      const [name] = names;
      return { type: "visits", passage: name?.type === "string" ? name.value : undefined };
    }
    if (word === "Math" && this.#peek(1) === "." && this.#peek(3) === "(") {
      const name = this.#peek(2)!;
      this.#at += 4;
      const inside = this.#list(")");
      if (name === "random" && inside.length === 0) return { type: "fraction" };
      if (name === "floor" || name === "ceil" || name === "round") {
        if (inside.length !== 1 || !isRandom(inside[0]!)) throw new Unclear();
        return { type: "whole", how: name, of: inside[0]! };
      }
      return limited(name, inside);
    }
    if (randomWords.includes(lower)) {
      // Chapbook has "random.d6" and the like.
      const kind = this.#dialect === "plain" && this.take(word, ".") ? this.#peek() : undefined;
      if (kind) {
        this.#at++;
        if (kind === "fraction") return { type: "fraction" };
        if (kind === "coinFlip") return picked("either", [true, false].map((value) => ({ type: "boolean", value })));
        const sides = Number(kind.match(/^d([1-9]\d*)$/)?.[1]);
        if (sides) return picked("random", [1, sides].map((value) => ({ type: "number", value })));
      }
      if (this.#peek(1) !== "(") throw new Unclear(true);
      this.#at += 2;
      return picked(lower, this.#list(")"));
    }
    if (this.#dialect === "sugarcube" || this.#peek(1) === "(") throw new Unclear();
    return undefined;
  }

  /** What is in round brackets, which in Harlowe can be a macro. */
  #call(): Expression {
    const word = this.#peek();
    if (this.#dialect !== "harlowe" || this.#peek(1) !== ":" || !word) {
      const [it, last] = [this.#it, this.#last];
      const found = this.expression();
      this.#need(")");
      [this.#it, this.#last] = [it, last];
      return found;
    }
    this.#at += 2;
    const name = word.toLowerCase().replaceAll("-", "").replaceAll("_", "");
    if (randomWords.includes(name)) return picked(name, this.#list(")"));
    const known = ["a", "array", "ds", "dataset", "dm", "datamap", "history", "visited", "num", "number"];
    if (!known.includes(name) && !limits.includes(name)) throw new Unclear();
    const inside = this.#list(")");
    const [first] = inside;
    if (limits.includes(name)) return limited(name, inside);
    if (name.startsWith("num") && inside.length === 1 && (first?.type === "number" || first?.type === "variable")) {
      return first;
    }
    if (name === "a" || name === "array" || name === "ds" || name === "dataset") {
      return this.#inside({ type: "list", of: inside });
    }
    if (name === "visited" && first?.type === "string") return { type: "visits", passage: first.value };
    if (name === "dm" || name === "datamap") {
      const pairs: [string, Expression][] = [];
      for (let i = 0; i < inside.length; i += 2) {
        const [key, value] = [inside[i]!, inside[i + 1]];
        if (key.type !== "string" || !value) throw new Unclear();
        pairs.push([key.value, value]);
      }
      return { type: "object", of: pairs };
    }
    if (name === "history" && this.take("contains") && inside.length === 0) {
      const passage = this.#sum();
      if (passage.type === "string") return { type: "visits", passage: passage.value };
    }
    throw new Unclear();
  }

  #list(end: string): Expression[] {
    const found: Expression[] = [];
    while (!this.take(end)) {
      found.push(this.expression());
      if (!this.take(",") && this.#peek() !== end) throw new Unclear();
    }
    return found;
  }

  #object(): Expression {
    const pairs: [string, Expression][] = [];
    while (!this.take("}")) {
      const key = this.#tokens[this.#at++];
      if (!key || (key.type !== "word" && key.type !== "string")) throw new Unclear();
      this.#need(":");
      pairs.push([key.value, this.expression()]);
      if (!this.take(",") && this.#peek() !== "}") throw new Unclear();
    }
    return { type: "object", of: pairs };
  }
}
