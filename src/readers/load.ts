import { isTooLong, mostMoves, type PathStep } from "./path";
import type { Project, ReaderNote } from "../story/model";
import { isLanguage } from "../translate/languages";

/** A file that a reader sent. */
export interface Sent {
  story: string;
  start?: string;
  notes: ReaderNote[];
}

/** The newest kind of file that this can read. */
const version = 1;

const isId = (value: unknown, kind: string): value is string =>
  typeof value === "string" && value.length <= 64 && new RegExp(`^${kind}_[a-z0-9_-]+$`).test(value);

const text = (value: unknown, most: number) => (typeof value === "string" ? value.slice(0, most) : "");

/** Reads what a page saved. Anyone could have made the file, so it is taken to be anything. */
export function readSent(file: string): Sent {
  let found: unknown;
  try {
    found = JSON.parse(file.replace(/^\uFEFF/, ""));
  } catch {
    // It says so below.
  }
  const sent = (typeof found === "object" && found !== null ? found : {}) as Record<string, unknown>;
  if (typeof sent.continuitNotes !== "number" || !Array.isArray(sent.notes)) {
    throw new Error("This file has no notes in it. Choose the one that the reader saved on the web page.");
  }
  if (sent.continuitNotes > version) {
    throw new Error("These notes are from a newer version of Continuit. Update it to load them.");
  }
  const reader = text(sent.reader, 60).trim();
  const notes = sent.notes.flatMap((one: unknown): ReaderNote[] => {
    if (typeof one !== "object" || one === null) return [];
    const { id, scene, block, language, path, ...rest } = one as Record<string, unknown>;
    const words = text(rest.text, 5000).trim();
    if (!isId(id, "not") || !isId(scene, "scn") || !words) return [];
    const about = text(rest.about, 5000);
    const steps = Array.isArray(path) ? path.filter(isStep) : [];
    return [
      {
        id,
        ...(reader && { reader }),
        scene,
        ...(isId(block, "blk") && { block }),
        text: words,
        ...(about && { about }),
        ...(typeof language === "string" && isLanguage(language) && { language }),
        // With a step gone, the rest would lead somewhere else.
        ...(steps.length > 0 && steps.length === (path as unknown[]).length && !isTooLong(steps) && { path: steps }),
      },
    ];
  });
  return { story: text(sent.story, 200), ...(isId(sent.start, "scn") && { start: sent.start }), notes };
}

function isStep(step: unknown): step is PathStep {
  if (typeof step === "number") return Number.isInteger(step) && step > 0 && step <= mostMoves;
  return isId(step, "opt") || isId(step, "out") || isId(step, "scn");
}

/** Whether notes are about this story, or one that it came from. */
export function isAbout({ settings, scenes }: Project, { start, notes }: Sent): boolean {
  return start === settings.start || notes.some(({ scene }) => scene in scenes);
}

/**
 * Adds notes to those that are there. A reader can go on and send everything
 * again, so what is known already stays as it is, unless they changed it.
 */
export function merge(known: ReaderNote[], sent: ReaderNote[]): { notes: ReaderNote[]; fresh: number } {
  const notes = [...known];
  const places = new Map(notes.map(({ id }, at) => [id, at]));
  let fresh = 0;
  for (const note of sent) {
    const at = places.get(note.id);
    if (at === undefined) places.set(note.id, notes.push(note) - 1);
    else if (notes[at]!.text !== note.text) notes[at] = note;
    else continue;
    fresh++;
  }
  return { notes, fresh };
}
