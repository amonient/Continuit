/** Everything in a story that players read, and how far its translations are. */

import { endingWords, limitWords, noteWords, pageWords, soundWords, statusWords, typingWords } from "../page/words";
import { script } from "../script/script";
import { limitOf } from "../story/limits";
import type { Picture, Project, Translated } from "../story/model";
import { valuesIn } from "../story/text";

export interface Original {
  /** What a translation has it under. docs/story-format.md lists them. */
  key: string;
  text: string;
  /** Whether it can have values and styles in it. */
  isScript: boolean;
  part: string;
  /** The scene or wording it is from, to find it again. */
  scene?: { id: string; name: string };
  type: string;
  speaker: string;
  emotion: string;
  onlyIf: string;
  /** Whether that is a turn, such as "time 2", and not a condition. */
  isTurn?: boolean;
}

/** Lines, questions and options, in the order of the script. */
export function scriptTexts(project: Project): Original[] {
  return script(project).flatMap(({ title, scenes }) =>
    scenes.flatMap(({ id, name, rows }) =>
      rows.flatMap((row) => {
        if (row.type === "aside" || !row.text) return [];
        const about =
          row.type === "line"
            ? { speaker: row.speaker ?? "Narrator", emotion: row.emotion, onlyIf: row.onlyIf }
            : { speaker: "", emotion: "", onlyIf: row.type === "prompt" ? "" : row.onlyIf, ...(row.type === "words" && row.isTurn && { isTurn: true }) };
        return {
          key: row.id,
          text: row.text,
          isScript: true,
          part: title ?? "",
          scene: { id, name },
          type:
            row.type === "option" && row.answer
              ? "Answers"
              : { line: "Line", prompt: "Question", option: "Option", words: "Wording" }[row.type],
          ...about,
        };
      }),
    ),
  );
}

/** What a story is read by, without what only the map needs. */
type Story = Pick<Project, "scenes" | "world" | "settings" | "layout">;
let last: { of: Story; originals: Original[] } | undefined;

/** Every text there is to translate. */
export function originals(project: Project): Original[] {
  const { scenes, world, settings, layout } = project;
  const of = last?.of;
  if (of && of.scenes === scenes && of.world === world && of.settings === settings && of.layout === layout) {
    return last!.originals;
  }
  // A text such as "…" or "{Gold}" is the same in every language.
  const found = [...scriptTexts(project), ...otherTexts(project)].filter(({ text, isScript }) =>
    /\p{L}/u.test(isScript ? text.replace(/\{[^{}\n]+\}/g, "") : text),
  );
  last = { of: { scenes, world, settings, layout }, originals: found };
  return found;
}

function otherTexts({ settings, world, scenes }: Project): Original[] {
  const found: Original[] = [];
  const add = (key: string, text: string | undefined, type: string, part = "Names") => {
    if (text?.trim()) {
      found.push({ key, text, isScript: false, part, type, speaker: "", emotion: "", onlyIf: "" });
    }
  };
  add("name", settings.name, "Title");
  add("playerName", settings.playerName, "Player’s name");
  for (const { id, name } of world.npcs) add(id, name, "Person");
  for (const { id, name } of world.areas) add(id, name, "Area");
  for (const { id, name } of world.items) add(id, name, "Item");
  for (const { id, name } of world.stats) add(id, name, "Stat");
  for (const { id, name } of world.factions) add(id, name, "Faction");
  for (const { id, start } of world.answers) add(id, start, "Until it is answered");
  for (const { id, name, stages = [] } of world.quests) {
    add(id, name, "Quest");
    for (const stage of stages) add(stage.id, stage.name, "Quest stage");
  }
  // Players only see the names of scenes that they can choose to walk into.
  for (const [id, scene] of Object.entries(scenes)) if (scene.open) add(id, scene.name, "Scene");

  const page = "Web page";
  const emotions = new Set<string>();
  for (const { blocks } of Object.values(scenes)) {
    for (const block of blocks) {
      if (block.type === "dialogue" && block.emotion && block.speaker !== "narrator") emotions.add(block.emotion);
    }
  }
  for (const emotion of emotions) add(`emotion:${emotion}`, emotion, "Emotion", page);
  const pictures = new Map<string, Picture | undefined>([["cover", settings.page?.cover]]);
  for (const [id, { picture }] of Object.entries(scenes)) pictures.set(id, picture);
  for (const { id, portrait } of world.npcs) pictures.set(id, portrait);
  for (const [of, picture] of pictures) add(`picture:${of}`, picture?.description, "Picture", page);
  const hasSound = Object.values(scenes).some(
    ({ music, blocks }) => typeof music === "object" || blocks.some((b) => b.type === "dialogue" && b.sound),
  );
  const hasTyping = Object.values(scenes).some(({ blocks }) => blocks.some((b) => b.type === "choice" && b.typed));
  const hasLimit = Object.values(scenes).some(({ blocks }) => blocks.some((b) => b.type === "choice" && limitOf(b)));
  const words = { ...pageWords, ...(hasSound && soundWords), ...(hasLimit && limitWords), ...(hasTyping && typingWords), ...(settings.page?.status && statusWords), ...(settings.page?.endings && endingWords), ...(settings.page?.notes && noteWords) };
  for (const [word, text] of Object.entries(words)) add(`page:${word}`, text, "Page", page);
  return found;
}

/** What a translation still needs. */
export type State =
  /** There is none. */
  | "missing"
  /** The author's text is another by now. */
  | "changed"
  /** It shows other values than the author's text. */
  | "values"
  | "done";

export function stateOf({ text, isScript }: Original, translated: Translated | undefined): State {
  if (!translated?.to) return "missing";
  if (translated.from !== text) return "changed";
  return isScript && !showsTheSame(text, translated.to) ? "values" : "done";
}

/** Whether two texts have the same values in them. */
export function showsTheSame(one: string, other: string): boolean {
  const [a, b] = [new Set(valuesIn(one)), new Set(valuesIn(other))];
  return a.size === b.size && [...a].every((value) => b.has(value));
}

export function countStates(project: Project, language: string): Record<State, number> {
  const texts = project.translations?.[language]?.texts ?? {};
  const count: Record<State, number> = { missing: 0, changed: 0, values: 0, done: 0 };
  for (const original of originals(project)) count[stateOf(original, texts[original.key])]++;
  return count;
}

/** Leaves out what nobody should be sent: what readers said, and translations of what is gone. */
export function forPlayers({ readerNotes: _, ...project }: Project): Project {
  if (!project.translations) return project;
  const keys = new Set(originals(project).map(({ key }) => key));
  const translations = Object.entries(project.translations).map(([language, { texts }]) => [
    language,
    { texts: Object.fromEntries(Object.entries(texts).filter(([key, { to }]) => keys.has(key) && to)) },
  ]);
  return { ...project, translations: Object.fromEntries(translations) };
}
