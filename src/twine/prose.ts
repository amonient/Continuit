/** Turns the text of a passage into lines of dialogue. */

import type { Condition } from "../story/model";
import { runs } from "../story/text";

/** A condition, as it was at one point in a passage. */
export interface Guard {
  when: Condition;
  /** The variables that it depends on. */
  reads: Set<string>;
}

/** What has to hold, and what must not. */
export type Held = { guard: Guard; is: boolean }[];

export interface Piece {
  held: Held;
  text: string;
  /** Whether the text is a value, such as "{stt_coins}". */
  isValue?: boolean;
  /** The words of a link, which are also what the player picks. */
  isLink?: boolean;
  bold: boolean;
  italic: boolean;
}

export interface Line {
  held: Held;
  text: string;
}

/** More versions of one paragraph than this are hard to work with. */
const mostVersions = 6;

/** Makes lines of dialogue from a paragraph. One that is partly conditional can be several. */
export function linesOf(paragraph: Piece[]): Line[] {
  const found: Line[] = [];
  for (const row of withoutLinks(paragraph)) {
    for (const { held, text } of rowsOf(row)) {
      const last = found.at(-1);
      if (!text) continue;
      // Rows under the same conditions are one line, as they were in Twine.
      if (last && isSame(last.held, held)) last.text += `\n${text}`;
      else found.push({ held, text });
    }
  }
  return found;
}

function rowsOf(row: Piece[]): Line[] {
  const parts: Piece[][] = [];
  for (const piece of row) {
    const last = parts.at(-1);
    // A space alone belongs to what is around it.
    if (last && (isSame(last[0]!.held, piece.held) || !piece.text.trim())) last.push({ ...piece, held: last[0]!.held });
    else parts.push([piece]);
  }
  const apart = parts.map((part) => ({ held: part[0]!.held, text: written(part) }));
  if (apart.filter(({ text }) => text).length < 2 || parts.every(isSentence)) return apart;
  return versions(parts.flat(), []) ?? apart;
}

export function isSame(a: Held, b: Held): boolean {
  return a.length === b.length && a.every(({ guard, is }, index) => guard === b[index]!.guard && is === b[index]!.is);
}

function isSentence(part: Piece[]): boolean {
  const text = part.map((piece) => (piece.isValue ? "0" : piece.text)).join("");
  if (!text.trim()) return true;
  return /^\s*["“'‘(—–-]?\s*[\p{Lu}\p{N}]/u.test(text) && /[.!?…:]["”'’)]*\s*$/.test(text);
}

/** The whole paragraph once for each way that its conditions can turn out. */
function versions(pieces: Piece[], held: Held): Line[] | null {
  const open = pieces.find((piece) => piece.held.length > 0 && piece.text.trim());
  if (!open) return [{ held, text: written(pieces) }];
  const { guard } = open.held[0]!;
  const found: Line[] = [];
  for (const is of [true, false]) {
    const left = pieces.flatMap((piece) => {
      if (piece.held.some((one) => one.guard === guard && one.is !== is)) return [];
      return [{ ...piece, held: piece.held.filter((one) => one.guard !== guard) }];
    });
    const lines = versions(left, [...held, { guard, is }]);
    if (!lines || found.length + lines.length > mostVersions) return null;
    found.push(...lines);
  }
  return found;
}

/** The rows of a paragraph, without those that only have links, which are options instead. */
function withoutLinks(pieces: Piece[]): Piece[][] {
  const rows: Piece[][] = [[]];
  for (const piece of pieces) {
    piece.text.split("\n").forEach((text, index) => {
      if (index > 0) rows.push([]);
      if (text) rows.at(-1)!.push({ ...piece, text });
    });
  }
  return rows.filter((row) => {
    if (!row.some((piece) => piece.isLink)) return true;
    const rest = row.filter((piece) => !piece.isLink).map((piece) => (piece.isValue ? "0" : piece.text));
    return /[\p{L}\p{N}]/u.test(rest.join(" ").replace(/\b(?:or|and)\b/gi, ""));
  });
}

/** Puts pieces together with the marks for what is bold or italic. */
export function written(pieces: Piece[]): string {
  const joined: Piece[] = [];
  for (const piece of pieces) {
    const last = joined.at(-1);
    const text = piece.text.replace(/[ \t]+/g, " ");
    if (!text) continue;
    const isAlike = last && last.bold === piece.bold && last.italic === piece.italic;
    if (isAlike && !last.isValue && !piece.isValue) last.text += text;
    else joined.push({ ...piece, text });
  }
  const plainText = (piece: Piece) => (piece.isValue ? piece.text : piece.text.replace(/[*{]/g, "\\$&"));
  let marked = "";
  for (let i = 0; i < joined.length; i++) {
    const { bold, italic } = joined[i]!;
    let text = plainText(joined[i]!);
    // A value inside bold text is a piece of its own, in the same marks.
    while (i + 1 < joined.length && joined[i + 1]!.bold === bold && joined[i + 1]!.italic === italic) {
      text += plainText(joined[++i]!);
    }
    const marks = "*".repeat((bold ? 2 : 0) + (italic ? 1 : 0));
    const [, before, inside, after] = text.match(/^(\s*)([^]*?)(\s*)$/)!;
    marked += marks && inside ? `${before}${marks}${inside}${marks}${after}` : text;
  }
  const without = joined.map(plainText).join("");
  // Marks next to each other can mean something else, so then there are none.
  const read = (text: string) => runs(text, (name) => name).map((run) => run.text).join("");
  const text = read(marked) === read(without) ? marked : without;
  return text.replace(/ {2,}/g, " ").replace(/ ?\n ?/g, "\n").trim();
}
