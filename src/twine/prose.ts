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
  /** Whether that value is words that vary. */
  isVaried?: boolean;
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

/** Makes something of words that depend on conditions, and gives what a text has in its place. */
export type Vary = (ways: Line[]) => string;

/** Makes lines of dialogue from a paragraph. One that is partly conditional can be several. */
export function linesOf(paragraph: Piece[], vary: Vary): Line[] {
  const found: Line[] = [];
  for (const row of withoutLinks(paragraph)) {
    for (const { held, text } of rowsOf(row, vary)) {
      const last = found.at(-1);
      if (!text) continue;
      // Rows under the same conditions are one line, as they were in Twine.
      if (last && isSame(last.held, held)) last.text += `\n${text}`;
      else found.push({ held, text });
    }
  }
  return found;
}

function rowsOf(row: Piece[], vary: Vary): Line[] {
  const parts: Piece[][] = [];
  for (const piece of row) {
    const last = parts.at(-1);
    // A space alone belongs to what is around it.
    if (last && (isSame(last[0]!.held, piece.held) || !piece.text.trim())) last.push(piece);
    else parts.push([piece]);
  }
  const apart = parts.map((part) => ({ held: part[0]!.held, text: written(part) }));
  if (apart.filter(({ text }) => text).length < 2 || parts.every(isSentence)) return apart;
  return inPlace(parts, vary) ?? versions(parts.flat(), []) ?? apart;
}

/**
 * One line, with what is conditional in it as words that vary. Nothing when all
 * of it is conditional, or when there are too many ways for it to go.
 */
function inPlace(parts: Piece[][], vary: Vary): Line[] | null {
  const helds = parts.map((part) => part[0]!.held);
  const shared = helds.reduce((a, b) => {
    const end = a.findIndex((one, index) => !b[index] || !isSame([one], [b[index]]));
    return end < 0 ? a : a.slice(0, end);
  });
  const isFixed = (part: Piece[]) => part[0]!.held.length === shared.length;
  if (!parts.some((part) => isFixed(part) && part.some((piece) => /[\p{L}\p{N}]/u.test(piece.text)))) return null;
  // What follows from the same condition belongs together, such as an "else".
  const groups: Piece[][] = [];
  for (const part of parts) {
    const last = groups.at(-1);
    const isOn = last && !isFixed(part) && last[0]!.held[shared.length]?.guard === part[0]!.held[shared.length]!.guard;
    if (isOn) last.push(...part);
    else groups.push([...part]);
  }
  const found: (Piece[] | Line[])[] = [];
  for (const group of groups) {
    if (isFixed(group)) {
      found.push(group);
      continue;
    }
    // Words that vary cannot have others in them.
    if (group.some((piece) => piece.isVaried)) return null;
    const own = group.map((piece) => ({ ...piece, held: piece.held.slice(shared.length) }));
    const ways = versions(own, [], marked);
    if (!ways) return null;
    found.push(ways);
  }
  const isPieces = (one: Piece[] | Line[] | undefined): one is Piece[] => !!one && one.length > 0 && "bold" in one[0]!;
  /** Whether what comes before always ends with a space, or is nothing. */
  let isSpaced = true;
  found.forEach((ways, index) => {
    if (isPieces(ways)) {
      const text = ways.map((piece) => piece.text).join("");
      if (text) isSpaced = /\s$/.test(text);
      return;
    }
    const wasSpaced = isSpaced;
    if (wasSpaced) for (const way of ways) way.text = way.text.trimStart();
    isSpaced = ways.every(({ text }) => (text ? /\s$/.test(text) : wasSpaced));
    if (ways.every(({ text }) => text)) return;
    // Without the words there would be two spaces, so one of them goes along.
    const [before, after] = [found[index - 1], found[index + 1]];
    const last = isPieces(before) ? before.at(-1)! : undefined;
    const first = isPieces(after) ? after[0]! : undefined;
    if (wasSpaced && first && /^\s/.test(first.text)) {
      after![0] = { ...first, text: first.text.trimStart() };
      for (const way of ways) if (way.text) way.text = `${way.text.trimEnd()} `;
      isSpaced = true;
    } else if (last && wasSpaced && !after) {
      (before as Piece[])[before!.length - 1] = { ...last, text: last.text.trimEnd() };
      for (const way of ways) if (way.text) way.text = ` ${way.text}`;
    }
  });
  const pieces = found.flatMap((one): Piece[] =>
    isPieces(one) ? one : [{ held: shared, text: vary(one as Line[]), isValue: true, isVaried: true, bold: false, italic: false }],
  );
  return [{ held: shared, text: written(pieces) }];
}

export function isSame(a: Held, b: Held): boolean {
  return a.length === b.length && a.every(({ guard, is }, index) => guard === b[index]!.guard && is === b[index]!.is);
}

function isSentence(part: Piece[]): boolean {
  const text = part.map((piece) => (piece.isValue ? "0" : piece.text)).join("");
  if (!text.trim()) return true;
  return /^\s*["“'‘(—–-]?\s*[\p{Lu}\p{N}]/u.test(text) && /[.!?…:]["”'’)]*\s*$/.test(text);
}

/**
 * The whole paragraph once for each way that its conditions can turn out. What
 * holds comes before what does not.
 */
function versions(pieces: Piece[], held: Held, write = written): Line[] | null {
  const open = pieces.find((piece) => piece.held.length > 0 && piece.text.trim());
  if (!open) return [{ held, text: write(pieces) }];
  const { guard } = open.held[0]!;
  const found: Line[] = [];
  for (const is of [true, false]) {
    const left = pieces.flatMap((piece) => {
      if (piece.held.some((one) => one.guard === guard && one.is !== is)) return [];
      return [{ ...piece, held: piece.held.filter((one) => one.guard !== guard) }];
    });
    const lines = versions(left, [...held, { guard, is }], write);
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
  return marked(pieces).replace(/ ?\n ?/g, "\n").trim();
}

/** The same with the spaces around it. */
function marked(pieces: Piece[]): string {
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
  let result = "";
  for (let i = 0; i < joined.length; i++) {
    const { bold, italic } = joined[i]!;
    let text = plainText(joined[i]!);
    // A value inside bold text is a piece of its own, in the same marks.
    while (i + 1 < joined.length && joined[i + 1]!.bold === bold && joined[i + 1]!.italic === italic) {
      text += plainText(joined[++i]!);
    }
    const marks = "*".repeat((bold ? 2 : 0) + (italic ? 1 : 0));
    const [, before, inside, after] = text.match(/^(\s*)([^]*?)(\s*)$/)!;
    result += marks && inside ? `${before}${marks}${inside}${marks}${after}` : text;
  }
  const without = joined.map(plainText).join("");
  // Marks next to each other can mean something else, so then there are none.
  const read = (text: string) => runs(text, (name) => name).map((run) => run.text).join("");
  const text = read(result) === read(without) ? result : without;
  return text.replace(/ {2,}/g, " ");
}
