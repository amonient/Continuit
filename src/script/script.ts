/** The words of a story in reading order, for people instead of a game. */

import { arrange } from "../story/arrange";
import { share } from "../story/chance";
import { describe, describeEffect } from "../story/describe";
import { inSeconds, limitOf } from "../story/limits";
import { optionName } from "../story/answers";
import type { Block, Destination, Next, Project, Scene, Speaker, Varies } from "../story/model";

export interface Part {
  /** A chapter or side quest. Nothing when the story has no parts. */
  title: string | null;
  scenes: ScriptScene[];
}

export interface ScriptScene {
  id: string;
  name: string;
  /** Where it is, and how the player gets in. */
  about: string[];
  rows: Row[];
}

export type Row =
  | { type: "line"; id: string; speaker: string | null; emotion: string; onlyIf: string; text: string }
  | { type: "prompt"; id: string; text: string }
  /** With `answer`, the player has to type it, or anything else for `"other"`. */
  | { type: "option"; id: string; onlyIf: string; text: string; answer?: "typed" | "other"; then: string; to: Place }
  /** What a wording says in one case. With `isTurn`, `onlyIf` is when its turn comes, as in "Time 2". */
  | { type: "words"; id: string; onlyIf: string; isTurn?: boolean; text: string }
  /** What players do not get to see happen. */
  | { type: "aside"; text: string; to?: Place };

/** Where something leads. `scene` is an ID, when it leads to one. */
export interface Place {
  name: string;
  scene?: string;
}

/** The scenes in reading order, under their chapters and side quests. */
export function inOrder({ world, scenes, ...rest }: Project, hasMore = false): { title: string | null; ids: string[] }[] {
  // Every part is there from the start, in the author's order.
  const parts = new Map<string, { title: string | null; ids: string[] }>();
  for (const { id, name } of world.chapters) parts.set(id, { title: name || "Untitled", ids: [] });
  const isWhole = parts.size === 0;
  const others = { title: (isWhole ? "Main story" : "Other scenes") as string | null, ids: [] as string[] };
  parts.set("", others);
  for (const { id, name } of world.quests) parts.set(id, { title: `Side quest: ${name || "Untitled"}`, ids: [] });
  for (const id of arrange({ world, scenes, ...rest }).keys()) {
    const scene = scenes[id]!;
    const of = (part?: string) => (part ? parts.get(part) : undefined);
    (of(scene.quest) ?? of(scene.chapter) ?? others).ids.push(id);
  }
  const found = [...parts.values()].filter((part) => part.ids.length > 0);
  if (found.length === 1 && found[0] === others && !hasMore) others.title = null;
  return found;
}

export function script(project: Project): Part[] {
  const { world, scenes } = project;
  const wordings = world.wordings.map(({ id, name, varies, cases = [], text = "" }) => {
    const rows = cases.map((one, index) => ({
      id: one.id,
      onlyIf: varies ? turnOf(varies, index, cases.length) : one.when ? describe(one.when, project) : "",
      text: one.text ?? "",
    }));
    const isTurn = !!varies && rows.length > 0;
    const all = [...rows, ...(isTurn ? [] : [{ id, onlyIf: "", text }])].map((row) => ({
      type: "words" as const,
      ...row,
      ...(isTurn && { isTurn }),
    }));
    return { id, name: name.trim() || "Untitled", about: [], rows: all };
  });
  const parts: Part[] = inOrder(project, wordings.length > 0).map(({ title, ids }) => ({
    title,
    scenes: ids.map((id) => readScene(project, id, scenes[id]!)),
  }));
  return wordings.length > 0 ? [...parts, { title: "Wordings", scenes: wordings }] : parts;
}

/** When a wording that varies by itself says this. */
function turnOf(varies: Varies, index: number, count: number): string {
  if (varies === "random") return "at random";
  const isLast = index === count - 1 && count > 1;
  if (!isLast) return `time ${index + 1}`;
  return varies === "inOrder" ? `time ${count} and after` : `time ${count}, then from the top`;
}

export function speakerName(speaker: Speaker, project: Project): string {
  if (speaker === "narrator") return "Narrator";
  if (speaker === "player") return "Player";
  return project.world.npcs.find((npc) => npc.id === speaker.npc)?.name || "Unknown";
}

/** One scene of the script. */
export function readScene(project: Project, id: string, scene: Scene): ScriptScene {
  const about: string[] = [];
  const area = project.world.areas.find((a) => a.id === scene.area)?.name;
  if (area) about.push(area);
  if (scene.presence === "remote") about.push("From elsewhere");
  if (scene.presence === "flashback") about.push("Flashback");
  if (scene.open) {
    const { when, until } = scene.open;
    about.push(`The player can walk in${when ? ` when ${describe(when, project)}` : ""}`);
    if (until) about.push(`Closes for good when ${describe(until, project)}`);
  }
  const rows = scene.blocks.flatMap((block) => rowsOf(block, project));
  if (scene.next && scene.next !== "unset") {
    rows.push({ type: "aside", text: "Then", to: placeOf(scene.next, project) });
  }
  return { id, name: scene.name.trim() || "Untitled", about, rows };
}

function rowsOf(block: Block, project: Project): Row[] {
  const only = (when: Parameters<typeof describe>[0] | undefined) => (when ? describe(when, project) : "");
  const effects = (list: Parameters<typeof describeEffect>[0][] = []) =>
    list.map((effect) => describeEffect(effect, project)).join(", ");
  switch (block.type) {
    case "dialogue":
      return [
        {
          type: "line",
          id: block.id,
          speaker: block.speaker === "narrator" ? null : speakerName(block.speaker, project),
          emotion: block.emotion ?? "",
          onlyIf: only(block.when),
          text: block.text,
        },
      ];
    case "choice": {
      const limit = limitOf(block);
      return [
        ...(block.prompt ? [{ type: "prompt" as const, id: block.id, text: block.prompt }] : []),
        ...block.options.map((option) => ({
          type: "option" as const,
          id: option.id,
          onlyIf: [only(option.when), option.once ? "not picked before" : ""].filter(Boolean).join(", and "),
          text: option.anyOther ? "" : option.text,
          ...(block.typed && { answer: option.anyOther ? ("other" as const) : ("typed" as const) }),
          then: effects(option.effects),
          to: placeOf(option.to, project),
        })),
        ...(block.typed && !block.options.some((o) => o.anyOther)
          ? [{ type: "aside" as const, text: "For any other answer, the player is asked again" }]
          : []),
        ...(block.typed && block.keep
          ? [{ type: "aside" as const, text: `What they type is remembered as ${project.world.answers.find((a) => a.id === block.keep)?.name || "something that is missing"}` }]
          : []),
        ...(limit
          ? [
              {
                type: "aside" as const,
                text: `After ${inSeconds(limit.seconds)}, this is picked: ${optionName(limit.option, project.world)}`,
              },
            ]
          : []),
      ];
    }
    case "trigger": {
      const text = effects(block.effects);
      if (!text) return [];
      return [{ type: "aside", text: block.when ? `If ${only(block.when)}: ${text}` : text }];
    }
    case "check":
      return [
        ...block.branches.map((branch) => ({
          type: "aside" as const,
          text: `If ${only(branch.when)}`,
          to: placeOf(branch.to, project),
        })),
        { type: "aside", text: "Otherwise", to: placeOf(block.otherwise, project) },
      ];
    case "visit":
      return [
        {
          type: "aside",
          text: block.when ? `If ${only(block.when)}: visit` : "Visit",
          to: placeOf(block.scene ? { scene: block.scene } : "unset", project),
        },
      ];
    case "chance": {
      const start = block.when ? `If ${only(block.when)}: ` : "";
      return block.outcomes.map((outcome) => {
        const then = effects(outcome.effects);
        return {
          type: "aside",
          text: `${start}${share(outcome, block.outcomes)} chance${then && `: ${then}`}`,
          to: placeOf(outcome.to, project),
        };
      });
    }
  }
}

function placeOf(to: Destination | Next = "unset", project: Project): Place {
  if (typeof to === "object") {
    const scene = project.scenes[to.scene];
    return scene ? { name: scene.name || "Untitled", scene: to.scene } : { name: "a scene that is gone" };
  }
  return {
    name: { unset: "not decided yet", continue: "goes on", leave: "free roam", return: "returns from the visit", ending: "the story ends" }[to],
  };
}

/** A file inside a Word or Excel file. */
export interface FilePart {
  name: string;
  text: string;
}

/** Makes a text safe to put in XML, which has no way to write some characters. */
export function xml(text: string): string {
  const escapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
  return text
    .replace(/\p{Surrogate}/gu, "\ufffd")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/[&<>"]/g, (character) => escapes[character]!);
}

const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const packages = "http://schemas.openxmlformats.org/package/2006";
export const officeRelations = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

export function part(name: string, content: string): FilePart {
  return { name, text: head + content };
}

/** Says how the files in a folder belong together. */
export function relations(name: string, targets: [type: string, target: string][]): FilePart {
  const links = targets.map(
    ([type, target], index) => `<Relationship Id="rId${index + 1}" Type="${type}" Target="${target}"/>`,
  );
  return part(name, `<Relationships xmlns="${packages}/relationships">${links.join("")}</Relationships>`);
}

/** What Word and Excel files have in common. `main` is the file to open first. */
export function wrap(title: string, main: string, types: Record<string, string>): FilePart[] {
  const overrides = Object.entries({
    ...types,
    "docProps/core.xml": "application/vnd.openxmlformats-package.core-properties+xml",
    "docProps/app.xml": "application/vnd.openxmlformats-officedocument.extended-properties+xml",
  }).map(([name, type]) => `<Override PartName="/${name}" ContentType="${type}"/>`);
  return [
    part(
      "[Content_Types].xml",
      `<Types xmlns="${packages}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides.join("")}</Types>`,
    ),
    relations("_rels/.rels", [
      [`${officeRelations}/officeDocument`, main],
      [`${packages}/relationships/metadata/core-properties`, "docProps/core.xml"],
      [`${officeRelations}/extended-properties`, "docProps/app.xml"],
    ]),
    part(
      "docProps/core.xml",
      `<cp:coreProperties xmlns:cp="${packages}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(title)}</dc:title></cp:coreProperties>`,
    ),
    // The desktop app looks for this before it replaces a file.
    part(
      "docProps/app.xml",
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Continuit</Application></Properties>',
    ),
  ];
}
