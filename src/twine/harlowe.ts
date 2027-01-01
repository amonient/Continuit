/** Reads passages written for Harlowe, which Twine starts with. */

import { split, type Dialect } from "./expression";
import type { Branch, Node } from "./nodes";
import { onOneLine, Passage } from "./passage";

/** Shows what it is attached to later or after a click. */
const reveals = /^(?:link|linkreveal|linkrepeat|linkreplace|linkrerun|click|clickreplace|clickappend|clickprepend|clickrerun|mouseover|mouseout|live|event|after|aftererror|show|more)$/;
/** Changes something elsewhere in the passage. */
const revisions = /^(?:replace|append|prepend|replacewith|appendwith|prependwith|rerun|hide)$/;
/** Matters to how things look or sound, and not to the story. */
const looks =
  /^(?:textstyle|font|align|css|hook|transition|transitiontime|transitiondepart|transitionarrive|transitiondelay|transitionskip|t8n\w*|background|bg|textcolou?r|colou?r|textsize|size|textrotate\w*|textindent|opacity|border\w*|b4r\w*|cornerradius|box|floatbox|linestyle|charstyle|linkstyle|hoverstyle|collapse|nobr|enchant|enchantin|change|changein|columns|cols|icon\w*|scroll|animate|stop|savegame|loadgame|savedgames|forgetundos|forgetvisits|ignore|verbatimsource|button|meter|action|testtrue|debug|metadata|partial|matches|window|dialog|alert)$/;

export class Harlowe extends Passage {
  protected readonly dialect: Dialect = "harlowe";
  /** The conditions that an "else" would go with. */
  #chain: Branch[] | null = null;

  protected next(ends: string[]): Node[] {
    const start = this.at;
    const character = this.src[start]!;
    if (character === "<") {
      const html = this.html();
      if (html) return html;
    }
    if (character === "&") {
      const entity = this.entity();
      if (entity) return entity;
    }
    if (character === "`") {
      const [marks = "`"] = this.match(/`+/) ?? [];
      return [{ type: "text", text: this.skip(marks) }];
    }
    if (character === "\\" && this.match(/\\\n/)) return [];
    if (character === "\n" && this.match(/\n\\/)) return [];
    if (this.isLineStart()) {
      if (this.match(/-{3,}[ \t]*(?=\n|$)/) || this.match(/[=|]*[<>=]{3,}[=|]*[ \t]*(?=\n|$)/)) return [{ type: "break" }];
      if (this.match(/#{1,6}(?!#)/)) return [{ type: "break" }];
      if (this.match(/\*+[ \t]+/) || this.match(/(?:0\.)+[ \t]+/)) return [{ type: "text", text: "- " }];
    }

    if (this.match(/\((?=[\w-]+:)|\((?=[$_]\w+:)/)) return this.#macro(start);
    if (this.sees("[[") && !this.sees("[[[")) return this.link();
    // "|name>[…]", "[…]<name|" and "[…]"
    if (this.match(/\|[\w-]*[>)](?=\[)/) || character === "[") return this.#hook();
    if (character === "$" || character === "_") {
      const found = this.match(/(?:\$[A-Za-z_]|_[A-Za-z])\w*(?:'s\s+[A-Za-z]\w*)*/);
      if (found && (character === "$" || !/\w/.test(this.src[start - 1] ?? ""))) return this.#variable(found[0]);
      this.at = start;
    }
    if (this.match(/\{=*/)) {
      const isOpen = this.src[this.at - 1] === "=";
      const inside = this.until(isOpen ? ends : ["}", ...ends]);
      if (!isOpen && this.sees("}")) this.at++;
      return onOneLine(inside);
    }
    if (this.sees("//") && this.src[start - 1] !== ":") return this.style("//", "italic", ends);
    if (this.sees("''")) return this.style("''", "bold", ends);
    if (this.sees("~~") || this.sees("^^")) return this.style(this.src.slice(start, start + 2), null, ends);
    if (this.match(/\*+(?=\s)/)) return [{ type: "text", text: this.src.slice(start, this.at) }];
    if (this.sees("***")) {
      const [bold] = this.style("***", "bold", ends);
      if (bold?.type !== "style") return bold ? [bold] : [];
      this.at = start + 3;
      const inside = this.until(["***", ...ends]);
      this.match(/\*\*\*/);
      const both = (on: boolean): Node[] => [
        { type: "style", style: "bold", on },
        { type: "style", style: "italic", on },
      ];
      return [...both(true), ...inside, ...both(false)];
    }
    if (this.sees("**")) return this.style("**", "bold", ends);
    if (character === "*") return this.style("*", "italic", ends);
    return this.match(/[^\\\n<&`[\]({})$_|/'~^*]+/)
      ? [{ type: "text", text: this.src.slice(start, this.at) }]
      : this.text(1);
  }

  #hook(): Node[] {
    const start = this.at;
    this.at++;
    const isOpen = this.match(/=+/) !== null;
    const chain = this.#chain;
    this.#chain = null;
    const inside = this.until(isOpen ? [] : ["]"]);
    this.#chain = chain;
    // One that never ends is only a bracket.
    if (!isOpen && !this.sees("]")) return [{ type: "text", text: this.src.slice(start, start + 1) }, ...inside];
    if (!isOpen) this.at++;
    this.match(/[<(][\w-]+\|/);
    return inside;
  }

  /** What a changer is attached to. */
  #attached(): Node[] | null {
    const start = this.at;
    this.match(/\s*/);
    if (this.sees("[[") && !this.sees("[[[")) return this.link();
    this.match(/\|[\w-]*[>)]/);
    if (this.sees("[")) return this.#hook();
    this.at = start;
    return null;
  }

  #variable(code: string): Node[] {
    if (!this.sees("[") || (this.sees("[[") && !this.sees("[[["))) return this.value(code);
    const branch: Branch = { when: this.test(code), body: this.#hook() };
    this.#chain = [branch];
    return [{ type: "if", branches: this.#chain }];
  }

  #macro(start: number): Node[] {
    const written = this.match(/[$_]?[\w-]+:/)![0];
    const name = written.toLowerCase().replace(/[-_:]/g, "");
    const inside = this.code(")");
    if (this.at === start + 1 + written.length) {
      // Never closed.
      this.at = start;
      return this.text(1);
    }
    const whole = () => this.src.slice(start, this.at);
    const says = (why: "code" | "input" | "media" | "reveal" | "change"): Node => ({
      type: "lost",
      why,
      code: whole(),
    });

    if (name === "set" || name === "put") return this.set(inside, whole());
    if (name === "move" || name === "unpack") return [says("change")];
    if (name === "print") return this.value(inside, whole());
    if (name === "display") {
      const to = this.target(inside);
      return typeof to === "object" && "passage" in to ? [{ type: "include", ...to }] : [says("code")];
    }
    if (name === "goto") return [{ type: "goto", to: this.target(inside), code: whole() }];
    if (name === "redirect") return [{ type: "goto", to: this.target(inside), code: whole() }];
    if (name === "undo") return [{ type: "goto", to: "back", code: whole() }];
    if (name === "restart" || name === "reload") return [{ type: "goto", to: "restart", code: whole() }];

    const given = split(inside, ",");
    const words = (code: string | undefined): Node[] => {
      const found = this.target(code ?? "");
      return typeof found === "object" && "passage" in found ? this.inner(found.passage) : this.value(code ?? "''", whole());
    };
    if (name === "linkgoto") {
      return [{ type: "link", text: words(given[0]), to: this.target(given[1] ?? given[0] ?? ""), then: [], code: whole() }];
    }
    if (name === "linkrevealgoto") {
      const to = this.target(given[1] ?? given[0] ?? "");
      const then = this.#attached() ?? [];
      return [{ type: "link", text: words(given[0]), to, then, code: whole() }];
    }
    if (name === "linkundo" || name === "linkfullscreen" || name === "linkstorylet") {
      if (name === "linkfullscreen") return [];
      const to = name === "linkundo" ? "back" : "unclear";
      return [{ type: "link", text: words(given[0]), to, then: [], code: whole() }];
    }
    if (name === "prompt" || name === "confirm") return [says("input")];
    if (/^(?:inputbox|forceinputbox|dropdown|cyclinglink|checkbox|seqlink|sequencelink|input|forceinput)$/.test(name)) {
      const bound = inside.match(/(?:2bind|bind)\s+\$([\w]+)/);
      return bound ? [{ type: "input", name: bound[1]!, isTyped: name.includes("input"), code: whole() }] : [says("input")];
    }
    if (name === "either" || name === "random") return this.value(whole());

    // The rest changes what is attached to it. Several can be joined with "+".
    let when = name === "if" || name === "unless" || name === "elseif" ? inside : undefined;
    let isUnless = name === "unless";
    let isReveal = reveals.test(name);
    let isKnown = when !== undefined || name === "else" || isReveal || revisions.test(name) || looks.test(name);
    const clicked = name.startsWith("link") ? given[0] : undefined;
    const styles = name === "textstyle" ? inside : "";
    while (this.match(/\s*\+\s*\(/)) {
      const more = this.match(/[\w-]+:/)?.[0].toLowerCase().replace(/[-_:]/g, "") ?? "";
      const code = this.code(")");
      if (more === "if" || more === "unless") [when, isUnless] = [code, more === "unless"];
      isReveal ||= reveals.test(more);
      isKnown ||= looks.test(more);
    }
    const chain = this.#chain;
    const before = this.at;
    const body = this.#attached();
    if (body === null) {
      if (isKnown && !isReveal && !revisions.test(name)) return [];
      return [says(/^(?:track|masteraudio|newtrack|newgroup|newplaylist)/.test(name) ? "media" : "code")];
    }
    const written2 = this.src.slice(start, before);
    if (revisions.test(name)) return [says("code")];

    if (name === "else" || name === "elseif") {
      this.#chain = chain;
      if (!chain) return [says("code")];
      chain.push(name === "else" ? { body } : { when: this.test(when!), body });
      return [];
    }
    if (when !== undefined) {
      const test = this.test(when);
      if (isUnless && test.of) test.of = { type: "not", of: test.of };
      if (isUnless) test.code = `not (${test.code})`;
      this.#chain = [{ when: test, body }];
      return [{ type: "if", branches: this.#chain }];
    }
    if (isReveal) {
      return clicked === undefined
        ? [{ type: "lost", why: "reveal", code: written2 }, ...body]
        : [{ type: "link", text: words(clicked), then: body, code: written2 }];
    }
    if (/bold|italic|emphas/i.test(styles)) {
      const style = /bold/i.test(styles) ? "bold" : "italic";
      return [{ type: "style", style, on: true }, ...body, { type: "style", style, on: false }];
    }
    return isKnown ? body : [{ type: "lost", why: "code", code: written2 }, ...body];
  }
}
