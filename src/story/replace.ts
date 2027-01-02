/** Finds words anywhere in a story, and puts others in their place. */

import type { Selection } from "../editor/editor";
import { arrange } from "./arrange";
import { kindNames, type WorldKind } from "./create";
import type { Detail, Project, World } from "./model";
import { withIds } from "./text";

export type Part = "script" | "names" | "notes";

/** A text that the author wrote, and the way to it. */
export interface Place {
  /** Its fields from the project down. */
  path: (string | number)[];
  text: string;
  part: Part;
  /** Whether it can have values in braces in it. */
  hasValues: boolean;
  /** Where to go to edit it. */
  at: Selection;
  block?: string;
  /** What that is called. */
  title: string;
  type: string;
}

export interface Wanted {
  find: string;
  with: string;
  matchCase: boolean;
  wholeWords: boolean;
  part: Part | "all";
}

const worldKinds: WorldKind[] = ["chapters", "quests", "npcs", "items", "factions", "stats", "areas", "flags", "wordings", "answers", "rules", "tags"];

/** Every text, in the order the story is read, and then the rest. */
export function places(project: Project): Place[] {
  const { settings, world, scenes } = project;
  const found: Place[] = [];
  const person = (id: string) => world.npcs.find((npc) => npc.id === id)?.name || "Unknown";

  for (const id of arrange(project).keys()) {
    const scene = scenes[id]!;
    const add = (path: Place["path"], text: string | undefined, type: string, part: Part, block?: string) => {
      if (!text) return;
      const hasValues = part === "script" && path.at(-1) !== "emotion" && path.at(-1) !== "description";
      const at = { kind: "scenes", id } as const;
      found.push({ path: ["scenes", id, ...path], text, part, hasValues, at, block, title: scene.name || "Untitled", type });
    };
    add(["name"], scene.name, "Scene", "names");
    scene.blocks.forEach((block, i) => {
      const own = ["blocks", i];
      if (block.type === "dialogue") {
        const { speaker } = block;
        const who = speaker === "narrator" ? "Narrator" : speaker === "player" ? "Player" : person(speaker.npc);
        add([...own, "emotion"], block.emotion, `${who}, emotion`, "script", block.id);
        add([...own, "text"], block.text, who, "script", block.id);
      } else if (block.type === "choice") {
        add([...own, "prompt"], block.prompt, "Question", "script", block.id);
        block.options.forEach((option, o) => {
          add([...own, "options", o, "text"], option.text, block.typed ? "Answer" : "Option", "script", block.id);
        });
      }
    });
    add(["picture", "description"], scene.picture?.description, "Picture", "script");
    add(["notes"], scene.notes, "Notes", "notes");
    scene.details?.forEach(({ name, text }, d) => {
      add(["details", d, "name"], name, "Name of a detail", "notes");
      add(["details", d, "text"], text, name || "Detail", "notes");
    });
  }

  for (const kind of worldKinds) {
    world[kind].forEach((entity, i) => {
      const noun = kindNames[kind].replace(/^./, (letter) => letter.toUpperCase());
      const add = (path: Place["path"], text: string | undefined, type: string, part: Part) => {
        const at = { kind, id: entity.id } as const;
        if (text) {
          const hasValues = part === "script" && path.at(-1) !== "emotion" && path.at(-1) !== "description";
          found.push({ path: ["world", kind, i, ...path], text, part, hasValues, at, title: entity.name || "Untitled", type });
        }
      };
      add(["name"], entity.name, noun, "names");
      if (kind === "quests") {
        world.quests[i]!.stages?.forEach((stage, s) => add(["stages", s, "name"], stage.name, "Stage", "names"));
      }
      if (kind === "npcs") add(["portrait", "description"], world.npcs[i]!.portrait?.description, "Portrait", "script");
      if (kind === "npcs") {
        world.npcs[i]!.moods?.forEach(({ emotion }, m) => add(["moods", m, "emotion"], emotion, "Portrait for an emotion", "script"));
      }
      if (kind === "answers") add(["start"], world.answers[i]!.start, "Until it is answered", "script");
      if (kind === "wordings") {
        const { cases = [], text } = world.wordings[i]!;
        cases.forEach((one, c) => add(["cases", c, "text"], one.text, "Wording", "script"));
        add(["text"], text, "Wording", "script");
      }
      add(["notes"], entity.notes, "Notes", "notes");
      const { details = [] } = entity as { details?: Detail[] };
      details.forEach(({ name, text }, d) => {
        add(["details", d, "name"], name, "Name of a detail", "notes");
        add(["details", d, "text"], text, name || "Detail", "notes");
      });
    });
  }

  const about = (path: Place["path"], text: string | undefined, type: string, part: Part) => {
    const at = { kind: "project" } as const;
    if (text) found.push({ path: ["settings", ...path], text, part, hasValues: false, at, title: "Project settings", type });
  };
  about(["name"], settings.name, "Name", "names");
  about(["playerName"], settings.playerName, "Player’s name", "names");
  about(["page", "cover", "description"], settings.page?.cover?.description, "Cover", "script");
  return found;
}

/** Some of a text. With `next`, it was looked for, and that is what comes in its place. */
export interface Piece {
  text: string;
  next?: string;
}

export interface Match {
  place: Place;
  pieces: Piece[];
  count: number;
}

const value = "(?<!\\\\)\\{[^{}\\n]+\\}";

/** Gives the places that have it, with each text cut at what was found. */
export function search(all: Place[], wanted: Wanted, world: World): Match[] {
  if (!wanted.find) return [];
  // The author sees names in braces, and the story has IDs.
  const inValues = reader(withIds(wanted.find, world), withIds(wanted.with, world), wanted);
  const inWords = reader(wanted.find, wanted.with, wanted);
  return all.flatMap((place) => {
    if (wanted.part !== "all" && wanted.part !== place.part) return [];
    const pieces = (place.hasValues ? inValues : inWords)(place.text, place.hasValues);
    const count = pieces.filter(({ next }) => next !== undefined).length;
    return count > 0 ? [{ place, pieces, count }] : [];
  });
}

function reader(find: string, next: string, { matchCase, wholeWords }: Wanted) {
  let words = find.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
  const inWord = "[\\p{L}\\p{M}\\p{N}_]";
  const isWord = new RegExp(inWord, "u");
  // Only where it is a letter that could go on.
  const [first, last] = [[...find][0]!, [...find].at(-1)!];
  if (wholeWords && isWord.test(first)) words = `(?<!${inWord})${words}`;
  if (wholeWords && isWord.test(last)) words += `(?!${inWord})`;
  const flags = matchCase ? "gu" : "giu";
  const plain = new RegExp(`(${words})`, flags);
  // What a value is called is not part of the text, unless it is what is looked for.
  const pastValues = new RegExp(/\{[^{}\n]+\}/.test(find) ? `(${words})|${value}` : `${value}|(${words})`, flags);

  return (text: string, hasValues: boolean): Piece[] => {
    const pieces: Piece[] = [];
    let done = 0;
    for (const match of text.matchAll(hasValues ? pastValues : plain)) {
      if (match[1] === undefined) continue;
      if (match.index > done) pieces.push({ text: text.slice(done, match.index) });
      pieces.push({ text: match[1], next: matchCase ? next : inCaseOf(match[1], next) });
      done = match.index + match[1].length;
    }
    if (done < text.length) pieces.push({ text: text.slice(done) });
    return pieces;
  };
}

/** Keeps the capital of a word at the start of a sentence, unless the author chose capitals. */
function inCaseOf(found: string, next: string): string {
  if (next !== next.toLowerCase() || next.includes("{")) return next;
  const first = [...next][0] ?? "";
  const letters = found.match(/\p{L}/gu) ?? [];
  const isUpper = (text: string) => text === text.toUpperCase() && text !== text.toLowerCase();
  if (letters.length > 1 && isUpper(found)) return next.toUpperCase();
  return isUpper([...found][0]!) ? first.toUpperCase() + next.slice(first.length) : next;
}

const mayBeLeftOut = ["emotion", "prompt", "notes", "playerName", "description"];

/** Changes a draft of the project that the matches were found in. */
export function replace(project: Project, matches: Match[]) {
  for (const { place, pieces } of matches) {
    let on = project as unknown as Record<string | number, unknown>;
    for (const field of place.path.slice(0, -1)) on = on[field] as typeof on;
    const field = place.path.at(-1)!;
    const text = pieces.map(({ text, next }) => next ?? text).join("");
    if (!text && mayBeLeftOut.includes(String(field))) delete on[field];
    else on[field] = text;
  }
}
