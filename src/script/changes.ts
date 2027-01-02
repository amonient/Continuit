/** Finds what someone changed in the spreadsheet of the script, to take it back into the story. */

import type { Project } from "../story/model";
import { places, type Match, type Place } from "../story/replace";
import { valuesOf, withIds } from "../story/text";
import { languageName } from "../translate/languages";
import { onlyOneLeft, type Returned } from "../translate/load";
import { scriptTexts, showsTheSame, type Original } from "../translate/texts";
import { checkOf, mayBeCut } from "./spreadsheet";

export interface Change {
  /** The ID in the file. */
  key: string;
  original: Original;
  to: string;
  /** Whether the author wrote something else there since the file was made. */
  isBoth: boolean;
  /** Whether what is in braces is not what it was. */
  hasOtherValues: boolean;
  /** To be put in the story. */
  match: Match;
}

export interface Found {
  changes: Change[];
  /** Changes to texts that are not in the story any more. */
  gone: number;
  /** Texts that are in the story, and were taken out of the file. */
  empty: number;
  /** Changes that fill a whole cell, so that the end may be missing. */
  cut: number;
  /** Whether the file says what was in it at first. Those from 1.6.0 and before do not. */
  knowsBefore: boolean;
}

export function findChanges(project: Project, { rows, id, text, withIds: idsAt, check, other }: Returned): Found {
  if (other) {
    throw new Error(
      `This is a translation into ${languageName(other)}. Load it in the project settings, under Languages.`,
    );
  }
  if (text === undefined) {
    throw new Error("This file has no column called Text, which is where the changes are. Use the spreadsheet that you exported.");
  }
  const originals = new Map(scriptTexts(project).map((original) => [original.key, original]));
  const placed = placesByKey(project);
  const known = new Set(valuesOf(project).map(({ id }) => id));
  const changes = new Map<string, Change>();
  const found = { gone: 0, empty: 0, cut: 0, knowsBefore: check !== undefined };
  for (const row of rows) {
    const key = row[id]?.trim();
    if (!key) continue;
    const cell = row[text] ?? "";
    const before = check === undefined ? "" : (row[check]?.trim() ?? "");
    if (before && checkOf(cell) === before) continue;
    const original = originals.get(key);
    const place = placed.get(key);
    if (!original || !place) {
      if (cell.trim()) found.gone++;
      continue;
    }
    if (!cell.trim()) {
      found.empty++;
      continue;
    }
    if (mayBeCut(cell)) {
      found.cut++;
      continue;
    }
    // It has the IDs of a text with values, as it was when the file was made.
    const withValues = idsAt === undefined ? "" : (row[idsAt] ?? "").trim();
    const to = onlyOneLeft(withIds(cell.trim(), project.world), withValues || original.text, known);
    if (to === original.text.trim()) continue;
    changes.set(key, {
      key,
      original,
      to,
      isBoth:
        before !== "" &&
        (withValues && !mayBeCut(withValues)
          ? withValues !== original.text.trim()
          : checkOf(original.text) !== before),
      hasOtherValues: !showsTheSame(original.text, to),
      match: { place, pieces: [{ text: original.text, next: to }], count: 1 },
    });
  }
  return { changes: [...changes.values()], ...found };
}

/** Where each text of the script is, by the ID of what has it. */
function placesByKey(project: Project): Map<string, Place> {
  const found = new Map<string, Place>();
  for (const place of places(project)) {
    const field = place.path.at(-1);
    if (place.part !== "script" || (field !== "text" && field !== "prompt")) continue;
    let on = project as unknown as Record<string | number, unknown>;
    for (const step of place.path.slice(0, -1)) on = on[step] as typeof on;
    if (typeof on.id === "string") found.set(on.id, place);
  }
  return found;
}
