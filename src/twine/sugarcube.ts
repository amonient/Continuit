/** Reads passages written for SugarCube, and for Sugarcane before it. */

import type { Dialect } from "./expression";
import type { Branch, Node, Target } from "./nodes";
import { onOneLine, Passage } from "./passage";

/** Macros with an end of their own, which show what is inside as it is. */
const looks = /^(?:nobr|type|do|createaudiogroup|createplaylist)$/;
/** Show what is inside later or after a click. */
const reveals = /^(?:linkreplace|linkappend|linkprepend|timed|repeat)$/;
/** Change something elsewhere in the passage. */
const revisions = /^(?:replace|append|prepend|copy)$/;
const inputs = /^(?:textbox|textarea|numberbox|checkbox|radiobutton|listbox|cycle)$/;
const quiet = /^(?:addclass|removeclass|toggleclass|css|done|remember|forget|stop|break|continue|redo|audio|cacheaudio|removeaudiogroup|removeplaylist|playlist|masteraudio|waitforaudio|unset|capture)$/;

export class SugarCube extends Passage {
  protected readonly dialect: Dialect = "sugarcube";
  /** Where each macro is closed for the last time, so that a long passage is not searched over and over. */
  #lastEnds = new Map<string, number>();

  protected next(ends: string[]): Node[] {
    const start = this.at;
    const character = this.src[start]!;
    if (this.sees("<<")) return this.#macro();
    if (character === "<") {
      if (this.match(/<nowiki>/i)) return [{ type: "text", text: this.skip("</nowiki>") }];
      const html = this.html();
      if (html) return html;
    }
    if (character === "&") {
      const entity = this.entity();
      if (entity) return entity;
    }
    if (this.match(/"""/)) return [{ type: "text", text: this.skip('"""') }];
    if (this.match(/\{\{\{/)) return [{ type: "text", text: this.skip("}}}") }];
    const comment = this.match(/\/[*%]/);
    if (comment) {
      this.skip(comment[0] === "/*" ? "*/" : "%/");
      return [];
    }
    if (this.match(/\\\n[ \t]*/) || this.match(/\n[ \t]*\\/)) return [];
    if (this.isLineStart()) {
      if (this.match(/-{4,}[ \t]*(?=\n|$)/)) return [{ type: "break" }];
      if (this.match(/!{1,6}(?!!)[ \t]*/)) return [{ type: "break" }];
      if (this.match(/(?:\*+|#+)[ \t]*(?=\S)/)) return [{ type: "text", text: "- " }];
      if (this.match(/>+(?=\s*\S)/)) return [];
    }
    const image = this.match(/\[<?>?img\[([^\]]*)\](?:\[([^\]]*)\])?(?:\[([^\]]*)\])?\]/i);
    if (image) {
      const [code, , to, setter] = image;
      const picture: Node = { type: "lost", why: "media", code };
      return to ? [picture, ...this.leads([], to.trim(), setter ? this.set(setter, code) : [], code)] : [picture];
    }
    if (this.sees("[[")) return this.link();
    if (this.match(/\$\$/)) return [{ type: "text", text: "$" }];
    if (character === "$" || character === "_") {
      const found = this.match(/[$_][A-Za-z$_][\w$]*(?:\.[A-Za-z_$][\w$]*|\[(?:\d+|"[^"\]]*"|'[^'\]]*'|[$_]\w+)\])*/);
      if (found && (character === "$" || !/\w/.test(this.src[start - 1] ?? ""))) return this.value(found[0]);
      this.at = start;
    }
    if (this.match(/@@/)) {
      this.match(/(?:[\w-]+\s*:[^;@]*;|[.#][\w.#-]+;)+/);
      const inside = this.until(["@@", ...ends]);
      if (this.sees("@@")) this.at += 2;
      return inside;
    }
    if (this.sees("//") && this.src[start - 1] !== ":") return this.style("//", "italic", ends);
    if (this.sees("''")) return this.style("''", "bold", ends);
    for (const mark of ["__", "==", "~~", "^^"]) if (this.sees(mark)) return this.style(mark, null, ends);
    return this.match(/[^\\\n<&"{[$_@/'=~^]+/)
      ? [{ type: "text", text: this.src.slice(start, this.at) }]
      : this.text(1);
  }

  /** The name of a macro and what it is given, or null when it is not one. */
  #tag(): { name: string; given: string; code: string } | null {
    const start = this.at;
    this.at += 2;
    const name = this.match(/(?:\/|end)?[A-Za-z][\w-]*|[-=]/)?.[0];
    if (!name) {
      this.at = start;
      return null;
    }
    const from = this.at;
    const given = this.code(">>");
    if (this.at === from) {
      this.at = start;
      return null;
    }
    return { name: name.toLowerCase(), given: given.trim(), code: this.src.slice(start, this.at) };
  }

  /** Reads up to one of these macros, which stays unread. */
  #inside(names: string[]): Node[] {
    return this.until(names.flatMap((name) => [`<<${name}>>`, `<<${name} `]));
  }

  /** Goes past the end of a macro. */
  #end(name: string) {
    this.match(new RegExp(`<<(?:/|end)${name}\\s*>>`, "i"));
  }

  #ends(name: string): string[] {
    return [`/${name}`, `end${name}`];
  }

  /** Whether a macro is still closed further on. */
  #has(name: string): boolean {
    let last = this.#lastEnds.get(name);
    if (last === undefined) {
      last = [...this.src.matchAll(new RegExp(`<<(?:/|end)${name}\\s*>>`, "gi"))].at(-1)?.index ?? -1;
      this.#lastEnds.set(name, last);
    }
    return last >= this.at;
  }

  #macro(): Node[] {
    const start = this.at;
    const tag = this.#tag();
    if (!tag) return this.text(2);
    const { name, given, code } = tag;
    if (name === "set") return this.set(given, code);
    if (name === "run") {
      if (/^(?:SugarCube\.)?(?:Engine|UI)\.restart\(/.test(given)) return [{ type: "goto", to: "restart", code }];
      // It can do anything, and often does what "set" does.
      return this.set(given, code);
    }
    if (name === "print" || name === "=" || name === "-") return this.value(given, code);
    if (name === "if") return [{ type: "if", branches: this.#branches(given) }];
    if (name === "switch") return [{ type: "if", branches: this.#cases(given) }];
    if (name === "link" || name === "button" || name === "click") return this.#clickable(name, given, code);
    if (name === "goto") return [{ type: "goto", to: this.#to(given), code }];
    if (name === "include" || name === "display") {
      const to = this.#to(given);
      return typeof to === "object" && "passage" in to ? [{ type: "include", ...to }] : [{ type: "lost", why: "code", code }];
    }
    if (name === "back" || name === "return") {
      const text = given.match(/^["']([^"']*)["']/)?.[1] ?? (name === "back" ? "Back" : "Return");
      return [{ type: "link", text: this.inner(text), to: "back", then: [], code }];
    }
    if (name === "actions" || name === "choice") {
      const names = given.startsWith("[[") ? [] : [...given.matchAll(/(["'])(.*?)\1/g)].map((m) => m[2]!);
      if (names.length === 0) return given.startsWith("[[") ? this.inner(given) : [{ type: "lost", why: "target", code }];
      const all = name === "choice" ? [[names[0]!, names[1] ?? names[0]!]] : names.map((n) => [n, n]);
      return all.map(([to, text]) => ({
        type: "link",
        text: [{ type: "text", text: text! }],
        to: { passage: to! },
        then: [],
        code,
      }));
    }
    if (name === "silently" || name === "silent") {
      const inside = this.#inside(this.#ends(name));
      this.#end(name);
      return quietly(inside);
    }
    if (name === "script" || name === "widget" || name === "for") {
      this.match(new RegExp(`[^]*?<<(?:/|end)${name}\\s*>>`, "i"));
      return [{ type: "lost", why: "code", code: this.src.slice(start, this.at) }];
    }
    if (looks.test(name) || reveals.test(name) || revisions.test(name) || (name === "capture" && this.#has(name))) {
      const inside = this.#inside(this.#ends(name));
      this.#end(name);
      if (name === "nobr") return onOneLine(inside);
      if (/^create/.test(name)) return [{ type: "lost", why: "media", code }];
      if (looks.test(name) || name === "capture") return inside;
      if (revisions.test(name)) return [{ type: "lost", why: "code", code: this.src.slice(start, this.at) }];
      const words = this.#first(given);
      if (!name.startsWith("link") || !words) return [{ type: "lost", why: "reveal", code }, ...inside];
      return [{ type: "link", text: words, then: inside, code }];
    }
    if (inputs.test(name)) {
      if (this.#has(name) && /^(?:listbox|cycle)$/.test(name)) {
        this.match(new RegExp(`[^]*?<<(?:/|end)${name}\\s*>>`, "i"));
      }
      const bound = given.match(/^["']\$([\w.]+)["']/);
      if (!bound) return [{ type: "lost", why: "input", code }];
      const isTyped = name.startsWith("text");
      const input: Node = { type: "input", name: bound[1]!, isTyped, code };
      // A passage to go to on Enter comes after the value to begin with.
      const more = isTyped ? given.match(/(?:"(?:\\[^]|[^"\\])*"|'(?:\\[^]|[^'\\])*'|\[\[[^]*?\]\]|[^\s"'[]+)/g)?.[2] : undefined;
      if (!more || more === "autofocus") return [input];
      return [input, { type: "link", text: [{ type: "text", text: "Go on" }], to: this.#to(more), then: [], code }];
    }
    if (/audio|playlist/.test(name)) return [{ type: "lost", why: "media", code }];
    if (quiet.test(name)) return name === "unset" ? [{ type: "lost", why: "change", code }] : [];
    // An end without a beginning, or a macro that the author made.
    if (/^(?:\/|end|else|case|default|option|next|stop)/.test(name)) return [];
    return [{ type: "lost", why: "code", code }];
  }

  #branches(given: string): Branch[] {
    const names = ["elseif", "else", ...this.#ends("if")];
    const branches: Branch[] = [{ when: this.test(given), body: this.#inside(names) }];
    for (;;) {
      const at = this.at;
      const tag = this.sees("<<") ? this.#tag() : null;
      if (tag?.name === "elseif" || (tag?.name === "else" && /^if\b/i.test(tag.given))) {
        const when = tag.given.replace(tag.name === "else" ? /^if\s*/i : "", "");
        branches.push({ when: this.test(when), body: this.#inside(names) });
      } else if (tag?.name === "else") {
        branches.push({ body: this.#inside(names) });
      } else {
        if (tag?.name !== "/if" && tag?.name !== "endif") this.at = at;
        return branches;
      }
    }
  }

  #cases(given: string): Branch[] {
    const names = ["case", "default", ...this.#ends("switch")];
    const branches: Branch[] = [];
    this.#inside(names);
    for (;;) {
      const at = this.at;
      const tag = this.sees("<<") ? this.#tag() : null;
      if (tag?.name === "case") {
        const values = tag.given.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
        const when = values.map((value) => `(${given}) is ${value}`).join(" or ");
        branches.push({ when: this.test(when), body: this.#inside(names) });
      } else if (tag?.name === "default") {
        branches.push({ body: this.#inside(names) });
      } else {
        if (tag?.name !== "/switch" && tag?.name !== "endswitch") this.at = at;
        return branches;
      }
    }
  }

  /** The words a macro is given first, or null when they are not clear. */
  #first(given: string): Node[] | null {
    const text = given.match(/^(["'])((?:\\[^]|(?!\1)[^\\])*)\1/);
    if (text) return this.inner(text[2]!.replace(/\\([^])/g, "$1"));
    const variable = given.match(/^\$[\w.]+/);
    return variable ? this.value(variable[0]) : null;
  }

  #clickable(name: string, given: string, code: string): Node[] {
    const hasEnd = this.#has(name);
    const then = hasEnd ? this.#inside(this.#ends(name)) : [];
    if (hasEnd) this.#end(name);
    if (given.startsWith("[[")) {
      return this.inner(given.match(/^\[\[[^]*?\]\]/)?.[0] ?? "").map((node) =>
        node.type === "link" ? { ...node, then: [...node.then, ...then], code } : node,
      );
    }
    const words = this.#first(given);
    if (!words) return [{ type: "lost", why: "target", code }];
    const rest = given.replace(/^(?:(["'])(?:\\[^]|(?!\1)[^\\])*\1|\S+)\s*/, "");
    const to = rest && !/^(?:class|id)\s/.test(rest) ? this.#to(rest) : undefined;
    return [{ type: "link", text: words, to, then, code }];
  }

  #to(given: string): Target {
    const link = given.match(/^\[\[([^]*?)\]\]/);
    if (link) {
      const [node] = this.inner(link[0]);
      return node?.type === "link" && node.to ? node.to : "unclear";
    }
    if (/^either\s*\(/.test(given)) return this.target(given);
    const first = given.match(/^(?:"[^"]*"|'[^']*'|\S+)/)?.[0] ?? "";
    // Without quotes it is still the name of a passage.
    if (/^[^\s"'$_(]+$/.test(first) && !/[.(]/.test(first)) return { passage: first };
    return this.target(first);
  }
}

/** Keeps what happens, without what would be shown. */
export function quietly(nodes: Node[]): Node[] {
  return nodes.flatMap((node): Node[] => {
    if (node.type === "if") {
      return [{ ...node, branches: node.branches.map((b) => ({ ...b, body: quietly(b.body) })) }];
    }
    if (node.type === "include") return [];
    return node.type === "set" || node.type === "goto" || node.type === "lost" ? [node] : [];
  });
}
