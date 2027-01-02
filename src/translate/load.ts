/** Finds the translations in a spreadsheet that came back. */

import { mayBeCut } from "../script/spreadsheet";
import type { Project, Translated } from "../story/model";
import { swap, valuesIn, valuesOf, withIds, withNames } from "../story/text";
import { languages } from "./languages";
import type { Table } from "./table";
import { originals, type Original } from "./texts";

export interface Returned {
  /** The columns that could have the translation in them. */
  columns: { index: number; name: string }[];
  /** The column for the language that was asked for, when the file says so. */
  column?: number;
  /** The language it was made for, when that is another one. */
  other?: string;
  id: number;
  text?: number;
  withIds?: number;
  /** What tells whether the text was changed in the file. */
  check?: number;
  /** Without what is above the first text. */
  rows: Table;
}

const noIds =
  "This file has no column called ID, which is how Continuit knows where each text belongs. Use the spreadsheet that you exported, with the translation filled in.";

/** Finds out which column is which. */
export function look(tables: Table[], language: string): Returned {
  for (const table of tables) {
    // Someone may have put a title above the names.
    const top = table.slice(0, 20).findIndex((row) => row.some((cell) => cell.trim().toLowerCase() === "id"));
    if (top < 0) continue;
    const names = table[top]!.map((name) => name.trim());
    const at = (name: string) => {
      const index = names.findIndex((each) => each.toLowerCase() === name);
      return index < 0 ? undefined : index;
    };
    const id = at("id")!;
    const column = names.findIndex((name) => name.endsWith(`(${language})`));
    const other = languages.find(([code, name]) => names.includes(`${name} (${code})`))?.[0];
    return {
      columns: names.map((name, index) => ({ index, name })).filter(({ index, name }) => name && index !== id),
      ...(column >= 0 ? { column } : other && { other }),
      id,
      text: at("text"),
      withIds: at("text with ids"),
      check: at("check"),
      rows: table.slice(top + 1),
    };
  }
  throw new Error(noIds);
}

export interface Loaded {
  texts: Record<string, Translated>;
  /** Rows with a translation for something that is not in the story any more. */
  gone: number;
  /** Translations that fill a whole cell, so that the end may be missing. */
  cut: number;
}

/** Reads the translations in a column. */
export function load(project: Project, returned: Returned, column: number): Loaded {
  const byKey = new Map(originals(project).map((original) => [original.key, original]));
  const known = new Set(valuesOf(project).map(({ id }) => id));
  const texts: Record<string, Translated> = {};
  let gone = 0;
  let cut = 0;
  for (const row of returned.rows) {
    const key = row[returned.id]?.trim();
    const to = row[column]?.trim();
    if (!key || !to) continue;
    const original = byKey.get(key);
    if (!original) {
      gone++;
      continue;
    }
    if (mayBeCut(row[column]!)) {
      // Unless it is the original, which was not translated.
      if (column !== returned.text || !isStartOf(row[column]!, shown(project, original))) cut++;
      continue;
    }
    const from = column === returned.text ? original.text : wasFrom(project, original, returned, row);
    // Where the original was typed over, what is still the same was left out.
    if (column === returned.text && (to === shown(project, original).trim() || to === original.text.trim())) continue;
    texts[key] = { from, to: original.isScript ? putBack(project, to, from, row, returned, known) : to };
  }
  return { texts, gone, cut };
}

function shown(project: Project, { text, isScript }: Original): string {
  return isScript ? withNames(text, project.world) : text;
}

/** Whether a cell has as much of a text as fits. Spreadsheets can change spaces. */
function isStartOf(cell: string, text: string): boolean {
  const even = (text: string) => text.replace(/\s+/g, " ").trim();
  return mayBeCut(cell) && even(text).startsWith(even(cell));
}

/** The author's text at the time the file was made, in case it changed since. */
function wasFrom(project: Project, original: Original, returned: Returned, row: string[]): string {
  const cell = (column: number | undefined) => (column === undefined ? "" : (row[column] ?? ""));
  const text = cell(returned.text);
  const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();
  // Spreadsheets can change spaces.
  if (!text || same(text, shown(project, original)) || isStartOf(text, shown(project, original))) return original.text;
  const from = cell(returned.withIds) || (original.isScript ? withIds(text, project.world) : text);
  return same(from, original.text) ? original.text : from;
}

/** Puts the IDs back in the braces, where translators see names. */
function putBack(
  project: Project,
  to: string,
  from: string,
  row: string[],
  returned: Returned,
  known: Set<string>,
): string {
  // The names in the file come first, since things can have been renamed.
  const ids = new Map<string, string>();
  const names = valuesIn(row[returned.text ?? -1] ?? "");
  const values = valuesIn(from);
  if (names.length === values.length) names.forEach((name, i) => ids.set(name.toLowerCase(), values[i]!));
  const text = withIds(
    swap(to, (name) => ids.get(name.trim().toLowerCase())),
    project.world,
  );
  return onlyOneLeft(text, from, known);
}

/** A name in braces that is not known, as it was translated or renamed, can only be the one that is left. */
export function onlyOneLeft(text: string, from: string, known: Set<string>): string {
  const values = valuesIn(from);
  const strange = new Set(valuesIn(text).filter((name) => !known.has(name) && !values.includes(name)));
  const left = new Set(values.filter((value) => !valuesIn(text).includes(value)));
  if (strange.size !== 1 || left.size !== 1) return text;
  const [only] = left;
  return swap(text, (name) => (strange.has(name) ? only : undefined));
}
