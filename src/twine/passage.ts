/** What the story formats have in common, for reading a passage. */

import { readAssignments, readExpression, split, Unclear, type Dialect } from "./expression";
import type { Node, Target, Test, Why } from "./nodes";

/** The patterns that are looked for at one place, by what they are. */
const sticky = new Map<string, RegExp>();

/** Reads what is written into a list of what it does. */
export abstract class Passage {
  protected src: string;
  protected at = 0;
  protected abstract readonly dialect: Dialect;

  constructor(src: string) {
    this.src = src.replace(/\r\n?/g, "\n");
  }

  read(): Node[] {
    const found: Node[] = [];
    // What closes nothing is plain text.
    while (this.at < this.src.length) found.push(...this.until([]), ...this.text(1));
    return found;
  }

  /** Reads up to one of these, which stay unread. */
  protected until(ends: string[]): Node[] {
    const found: Node[] = [];
    while (this.at < this.src.length && !ends.some((end) => this.sees(end))) {
      const before = this.at;
      const next = this.next(ends);
      // Joined, so that a passage does not become one node for every letter.
      for (const node of next) {
        const last = found.at(-1);
        if (node.type === "text" && last?.type === "text") last.text += node.text;
        else found.push(node);
      }
      if (this.at === before) break;
    }
    return found;
  }

  /** Reads one thing. Always moves on. */
  protected abstract next(ends: string[]): Node[];

  protected sees(text: string): boolean {
    return this.src.startsWith(text, this.at);
  }

  protected match(pattern: RegExp): RegExpExecArray | null {
    const key = `${pattern.flags}/${pattern.source}`;
    let here = sticky.get(key);
    if (!here) sticky.set(key, (here = new RegExp(pattern.source, `${pattern.flags.replace("g", "")}y`)));
    here.lastIndex = this.at;
    const found = here.exec(this.src);
    if (found) this.at += found[0].length;
    return found;
  }

  protected text(length: number): Node[] {
    const text = this.src.slice(this.at, (this.at += length));
    return text ? [{ type: "text", text }] : [];
  }

  protected isLineStart(): boolean {
    return /(?:^|\n)[ \t]*$/.test(this.src.slice(Math.max(0, this.at - 80), this.at));
  }

  /** Goes past whatever is up to and with `end`. */
  protected skip(end: string): string {
    const to = this.src.indexOf(end, this.at);
    const inside = this.src.slice(this.at, to < 0 ? undefined : to);
    this.at = to < 0 ? this.src.length : to + end.length;
    return inside;
  }

  /** Reads code up to the bracket that closes it, which it goes past. */
  protected code(close: string): string {
    const start = this.at;
    const pairs: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
    const open: string[] = [];
    while (this.at < this.src.length) {
      if (open.length === 0 && this.sees(close)) {
        const code = this.src.slice(start, this.at);
        this.at += close.length;
        return code;
      }
      // An apostrophe after a letter is in a word, or in "$bag's 1st".
      const isWord = /[\w)]/.test(this.src[this.at - 1] ?? "") && this.sees("'s ");
      if (!isWord && this.match(/(["'`])(?:\\[^]|(?!\1)[^\\])*\1/)) continue;
      const character = this.src[this.at++]!;
      if (pairs[character]) open.push(pairs[character]);
      else if (character === open.at(-1)) open.pop();
    }
    // Never closed, so it is not code after all.
    this.at = start;
    return "";
  }

  /** Italic or bold text, when it ends in the same paragraph. */
  protected style(mark: string, style: "bold" | "italic" | null, ends: string[]): Node[] {
    // Only as far as the next mark, since the rest can be very long.
    const from = this.at + mark.length;
    const to = this.src.indexOf(mark, from);
    if (to <= from || /\n[ \t]*\n/.test(this.src.slice(from, to))) return this.text(mark.length);
    this.at += mark.length;
    const inside = this.until([mark, ...ends]);
    if (!this.sees(mark)) return [{ type: "text", text: mark }, ...inside];
    this.at += mark.length;
    if (!style) return inside;
    return [{ type: "style", style, on: true }, ...inside, { type: "style", style, on: false }];
  }

  // ---- Code ----

  protected test(code: string): Test {
    try {
      return { of: readExpression(code, this.dialect), code: code.trim() };
    } catch (error) {
      if (!(error instanceof Unclear)) throw error;
      return { code: code.trim() };
    }
  }

  protected value(code: string, whole = code): Node[] {
    try {
      return [{ type: "value", of: readExpression(code, this.dialect), code: code.trim() }];
    } catch (error) {
      return [lost(error, "value", whole)];
    }
  }

  protected set(code: string, whole: string): Node[] {
    // One that is not clear does not hold back the others.
    const parts = split(code, ",;");
    return parts.flatMap((part): Node[] => {
      const own = parts.length > 1 ? part : whole;
      try {
        return readAssignments(part, this.dialect).map((assignment) => ({ type: "set", ...assignment, code: own }));
      } catch (error) {
        return [lost(error, "change", own)];
      }
    });
  }

  /** Where a link goes, from code that says it. */
  protected target(code: string): Target {
    try {
      const found = readExpression(code, this.dialect);
      if (found.type === "string") return { passage: found.value };
      if (found.type !== "random") return "unclear";
      const oneOf = found.of.flatMap((one) => (one.type === "string" ? [one.value] : []));
      return oneOf.length === found.of.length ? { oneOf } : "unclear";
    } catch (error) {
      if (!(error instanceof Unclear)) throw error;
      return "unclear";
    }
  }

  /** Reads "[[text->passage]]" and its other forms. */
  protected link(): Node[] {
    const found = this.match(/\[\[((?:(?!\]\])[^])+?)\](?:\[((?:(?!\]\])[^])*)\])?\]/);
    if (!found) return this.text(2);
    const [code, inside = "", setter] = found;
    const right = inside.lastIndexOf("->");
    const left = inside.indexOf("<-");
    const bar = inside.lastIndexOf("|");
    let [text, to] = [inside, inside];
    if (right >= 0) [text, to] = [inside.slice(0, right), inside.slice(right + 2)];
    else if (left >= 0) [to, text] = [inside.slice(0, left), inside.slice(left + 2)];
    else if (bar >= 0) [text, to] = [inside.slice(0, bar), inside.slice(bar + 1)];
    const then = setter ? this.set(setter, code) : [];
    return this.leads(this.inner(text.trim()), to, then, code);
  }

  protected leads(text: Node[], name: string, then: Node[], code: string): Node[] {
    // Elsewhere " Hall" is another passage than "Hall", as Twine has it too.
    const to = this.dialect === "sugarcube" ? name.trim() : name;
    // Another website is not a part of the story.
    if (/^(?:https?:|mailto:|www\.)/i.test(to)) return [...text, { type: "lost", why: "target", code }];
    const isCode = /^[$_]\w/.test(to) && this.dialect !== "plain";
    const isPicked = this.dialect === "sugarcube" && /^either\s*\(/.test(to);
    return [{ type: "link", text, to: isPicked ? this.target(to) : isCode ? "unclear" : { passage: to }, then, code }];
  }

  /** Reads something that is written inside something else. */
  protected inner(src: string): Node[] {
    const Format = this.constructor as new (src: string) => Passage;
    return new Format(src).read();
  }

  // ---- HTML ----

  protected html(): Node[] | null {
    const start = this.at;
    if (this.match(/<!--/)) {
      this.skip("-->");
      return [];
    }
    const tag = this.match(/<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/i);
    if (!tag) return null;
    const [code, slash, found = "", rest = ""] = tag;
    const name = found.toLowerCase();
    const attribute = (wanted: string) =>
      rest.match(new RegExp(`(?:^|\\s)${wanted}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|(\\S+))`, "i"))?.slice(1).find(Boolean);
    if (name === "br") return [{ type: "text", text: "\n" }];
    if (name === "b" || name === "strong") return [{ type: "style", style: "bold", on: !slash }];
    if (name === "i" || name === "em") return [{ type: "style", style: "italic", on: !slash }];
    if (/^(?:p|div|h[1-6r]|blockquote|ul|ol|li|table|tr|section|article|center)$/.test(name)) return [{ type: "break" }];
    if (slash) return [];
    if (attribute("onclick")) return [{ type: "lost", why: "code", code }];
    if (name === "script" || name === "style") {
      this.skip(`</${found}>`);
      // How it looks is never kept, so that is not worth a word.
      return name === "style" ? [] : [{ type: "lost", why: "code", code: this.src.slice(start, this.at) }];
    }
    if (/^(?:img|audio|video|iframe|svg|canvas|object|embed)$/.test(name)) {
      if (!/^(?:img|embed)$/.test(name) && !rest.endsWith("/")) this.skip(`</${found}>`);
      return [{ type: "lost", why: "media", code }];
    }
    if (/^(?:input|select|textarea)$/.test(name)) return [{ type: "lost", why: "input", code }];
    const passage = attribute("data-passage");
    if (passage) {
      const text = this.skip(`</${found}>`);
      return [{ type: "link", text: this.inner(text), to: { passage }, then: [], code: this.src.slice(start, this.at) }];
    }
    return [];
  }

  /** A character by its name, such as "&mdash;". */
  protected entity(): Node[] | null {
    const found = this.match(/&(?:[a-z][a-z\d]*|#\d+|#x[\da-f]+);/i);
    if (!found) return null;
    const text = new DOMParser().parseFromString(found[0], "text/html").body.textContent ?? "";
    return [{ type: "text", text: text.replaceAll("\u00a0", " ") }];
  }
}

export function lost(error: unknown, why: Why, code: string): Node {
  if (!(error instanceof Unclear)) throw error;
  return { type: "lost", why: error.isRandom ? "random" : why, code };
}

/** Removes the line breaks, for text that is spread out only in the code. */
export function onOneLine(nodes: Node[]): Node[] {
  return nodes.map((node): Node => {
    if (node.type === "text") return { ...node, text: node.text.replace(/\s*\n\s*/g, " ") };
    if (node.type === "if") {
      return { ...node, branches: node.branches.map((b) => ({ ...b, body: onOneLine(b.body) })) };
    }
    return node;
  });
}
