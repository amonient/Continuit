/** Reads passages written for Chapbook. */

import type { Dialect } from "./expression";
import type { Branch, Node } from "./nodes";
import { Passage } from "./passage";

/** What Chapbook and Snowman share: text in Markdown. */
abstract class Markdown extends Passage {
  protected readonly dialect: Dialect = "plain";

  protected next(ends: string[]): Node[] {
    const start = this.at;
    const character = this.src[start]!;
    const own = this.special(ends);
    if (own) return own;
    if (character === "<") {
      const html = this.html();
      if (html) return html;
    }
    if (character === "&") {
      const entity = this.entity();
      if (entity) return entity;
    }
    const escaped = this.match(/\\([^\w\s])/);
    if (escaped) return [{ type: "text", text: escaped[1]! }];
    if (this.isLineStart()) {
      if (this.match(/(?:-[ \t]*){3,}(?=\n|$)|(?:\*[ \t]*){3,}(?=\n|$)|(?:_[ \t]*){3,}(?=\n|$)/)) return [{ type: "break" }];
      if (this.match(/#{1,6}[ \t]+/)) return [{ type: "break" }];
      if (this.match(/[-*+][ \t]+/)) return [{ type: "text", text: "- " }];
    }
    if (this.match(/!\[[^\]]*\]\([^)]*\)/)) {
      return [{ type: "lost", why: "media", code: this.src.slice(start, this.at) }];
    }
    if (this.sees("[[")) return this.link();
    for (const mark of ["**", "__"]) if (this.sees(mark)) return this.style(mark, "bold", ends);
    if (character === "*") return this.style("*", "italic", ends);
    // An underscore inside a word is only that.
    if (character === "_" && !/\w/.test(this.src[start - 1] ?? "")) return this.style("_", "italic", ends);
    return this.match(/[^\\\n<&![*_{]+/)
      ? [{ type: "text", text: this.src.slice(start, this.at) }]
      : this.text(1);
  }

  protected abstract special(ends: string[]): Node[] | null;
}

export class Chapbook extends Markdown {
  read(): Node[] {
    const found = this.#variables();
    // A modifier in square brackets, on a line of its own, holds until the next.
    const parts = this.src.slice(this.at).split(/^\[([^[\]\n]+)\][ \t]*$/m);
    found.push(...this.inner(parts[0]!));
    let chain: Branch[] | null = null;
    for (let i = 1; i < parts.length; i += 2) {
      const modifiers = parts[i]!.split(";").map((modifier) => modifier.trim());
      const text = parts[i + 1]!;
      const isAppended = modifiers.some((modifier) => /^append$/i.test(modifier));
      if (!isAppended) found.push({ type: "break" });
      if (modifiers.some((modifier) => /^(?:note(?: to (?:my)?self)?|n\.?b\.?|todo|fixme|css|ifnever\b.*)$/i.test(modifier))) continue;
      const code = `[${parts[i]}]`;
      if (modifiers.some((modifier) => /^javascript$/i.test(modifier))) {
        found.push({ type: "lost", why: "code", code: `${code}${text}`.trim() });
        continue;
      }
      let body = this.inner(text);
      let branches: Branch[] | null = null;
      for (const modifier of modifiers) {
        const [, word, given = ""] = modifier.match(/^(\w+)\s*([^]*)$/) ?? [];
        if (/^if$/i.test(word ?? "")) branches = [{ when: this.test(given), body }];
        else if (/^unless$/i.test(word ?? "")) {
          const test = this.test(given);
          if (test.of) test.of = { type: "not", of: test.of };
          branches = [{ when: { ...test, code: `not (${test.code})` }, body }];
        } else if (/^else$/i.test(word ?? "")) {
          chain?.push({ body });
          body = [];
        } else if (/^after$/i.test(word ?? "")) found.push({ type: "lost", why: "reveal", code });
        else if (!/^(?:append|align|cont(?:inued?|'d)?|ifalways)\b/i.test(modifier)) {
          found.push({ type: "lost", why: "code", code });
        }
      }
      if (branches) chain = branches;
      found.push(...(branches ? [{ type: "if" as const, branches }] : body));
    }
    return found;
  }

  /** Reads what is set at the top, above two dashes. */
  #variables(): Node[] {
    const section = this.match(/([^]*?)(?:^|\n)--[ \t]*(?:\n|$)/)?.[1];
    if (section === undefined) return [];
    const lines = section.split("\n").filter((line) => line.trim());
    if (!lines.every((line) => /^\s*[A-Za-z_$][\w$.]*\s*(?:\([^]*\))?\s*:/.test(line))) {
      // Dashes in the text, and not the end of a list of variables.
      this.at = 0;
      return [];
    }
    return lines.flatMap((line): Node[] => {
      const [, name = "", condition, value = ""] = line.match(/^\s*([\w$.]+)\s*(?:\(([^]*?)\))?\s*:\s*([^]*)$/) ?? [];
      // Chapbook's own settings.
      if (name.startsWith("config.")) return [];
      if (name.startsWith("sound.")) return [{ type: "lost", why: "media", code: line.trim() }];
      const set = this.set(`${name} = ${value}`, line.trim());
      return condition ? [{ type: "if", branches: [{ when: this.test(condition), body: set }] }] : set;
    });
  }

  protected inner(src: string): Node[] {
    return new Inside(src).read();
  }

  protected special(): Node[] | null {
    return null;
  }
}

/** The text of a passage, below its variables and between its modifiers. */
class Inside extends Markdown {
  protected special(): Node[] | null {
    const start = this.at;
    // "> [[link]]"
    if (this.isLineStart() && this.match(/>[ \t]*(?=\[\[|\{)/)) return [{ type: "text", text: "\n" }];
    if (!this.sees("{")) return null;
    this.at++;
    const inside = this.code("}").trim();
    if (!inside) {
      this.at = start;
      return null;
    }
    const code = this.src.slice(start, this.at);
    if (!/^[\w$.]+(?:\[[^\]]*\])?$/.test(inside)) return this.#insert(inside, code);
    return this.value(inside, code);
  }

  #insert(inside: string, code: string): Node[] {
    const name = inside.match(/^[\w ]+/)?.[0].trim().toLowerCase() ?? "";
    const given = (wanted: string): string | undefined => {
      const found = inside.match(new RegExp(`(?:^|[,\\s])${wanted}\\s*:\\s*(["'])((?:\\\\[^]|(?!\\1)[^\\\\])*)\\1`, "i"));
      return found?.[2]?.replace(/\\([^])/g, "$1");
    };
    const words = (text: string | undefined): Node[] => this.inner(text ?? "");
    if (name.startsWith("embed passage")) {
      const passage = given("embed passage(?: named)?");
      return [passage ? { type: "include", passage } : { type: "lost", why: "code", code }];
    }
    if (name.startsWith("reveal link")) {
      const passage = given("passage");
      const then: Node[] = passage ? [{ type: "include", passage }] : words(given("text"));
      return [{ type: "link", text: words(given("reveal link")), then, code }];
    }
    if (name === "link to") {
      const passage = given("link to");
      const text = words(given("label") ?? passage);
      return passage && !/^https?:/.test(passage)
        ? [{ type: "link", text, to: { passage }, then: [], code }]
        : [{ type: "lost", why: "target", code }];
    }
    if (name === "back link") return [{ type: "link", text: words(given("label") ?? "Back"), to: "back", then: [], code }];
    if (name === "restart link") {
      return [{ type: "link", text: words(given("label") ?? "Restart"), to: "restart", then: [], code }];
    }
    if (/^(?:cycling link|dropdown menu|text input)/.test(name)) {
      const bound = inside.match(/\bfor\s*:?\s*(["'])([\w.]+)\1/)?.[2];
      return [bound ? { type: "input", name: bound, isTyped: name.startsWith("text input"), code } : { type: "lost", why: "input", code }];
    }
    if (/^(?:embed|ambient|sound|no ambient|theme)/.test(name)) return [{ type: "lost", why: "media", code }];
    if (/^[\w ]+:/.test(inside)) return [{ type: "lost", why: "code", code }];
    return this.value(inside, code);
  }
}

/** Reads passages written for Snowman, whose code is all JavaScript. */
export class Snowman extends Markdown {
  protected special(): Node[] | null {
    const start = this.at;
    const shows = this.match(/<%[=-]/);
    if (shows) {
      const inside = this.skip("%>").trim();
      return this.value(inside.replace(/;$/, ""), this.src.slice(start, this.at));
    }
    if (this.match(/<%/)) {
      const inside = this.skip("%>").trim();
      const code = this.src.slice(start, this.at);
      // Only what plainly changes values. Everything else is a program.
      return /^(?:(?:window\.story\.state|story\.state|s)\.[\w$.]+\s*(?:[-+*/]?=(?!=)|\+\+|--)[^{}]*?;?\s*)+$/.test(inside)
        ? this.set(inside.replaceAll(/(?:window\.)?story\.state\./g, "s."), code)
        : [{ type: "lost", why: "code", code }];
    }
    return this.match(/\/\*/) ? (this.skip("*/"), []) : null;
  }
}
