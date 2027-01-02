import { freeSpot, type Position } from "./arrange";
import type { Block, Color, Condition, Effect, Project, Scene, World } from "./model";

/** ID prefixes, as listed in docs/story-format.md. */
const prefixes = {
  scenes: "scn",
  chapters: "chp",
  quests: "qst",
  npcs: "npc",
  items: "itm",
  factions: "fac",
  stats: "stt",
  areas: "are",
  flags: "flg",
  rules: "rul",
  wordings: "wrd",
  answers: "ans",
  cases: "cas",
  tags: "tag",
  stickyNotes: "stk",
  stages: "stg",
  blocks: "blk",
  options: "opt",
  branches: "brn",
  outcomes: "out",
  notes: "not",
} as const;

export type IdKind = keyof typeof prefixes;
export type WorldKind = keyof World;

/** Makes a permanent ID that is, for practical purposes, never repeated. */
export function newId(kind: IdKind): string {
  const letters = Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) =>
    String.fromCharCode(97 + (n % 26)),
  );
  return `${prefixes[kind]}_${letters.join("")}`;
}

/**
 * Stands in for something the author has not chosen yet. The checker reports
 * it as missing, like any other ID that leads nowhere.
 */
export function unsetId(kind: IdKind): string {
  return `${prefixes[kind]}_unset`;
}

export function isUnset(id: string): boolean {
  return id.endsWith("_unset");
}

export const kindNames: Record<WorldKind | "scenes", string> = {
  scenes: "scene",
  chapters: "chapter",
  quests: "quest",
  npcs: "NPC",
  items: "item",
  factions: "faction",
  stats: "stat",
  areas: "area",
  flags: "flag",
  rules: "rule",
  wordings: "wording",
  answers: "answer",
  tags: "tag",
};

/** What an ID is for, from how it starts. */
export function kindOf(id: string): WorldKind | "scenes" | null {
  const kinds = Object.keys(kindNames) as (WorldKind | "scenes")[];
  return kinds.find((kind) => id.startsWith(`${prefixes[kind]}_`)) ?? null;
}

export const colors: Color[] = ["purple", "teal", "pink", "olive", "brown", "slate"];

const defaults: { [K in WorldKind]: (world: World) => Omit<World[K][number], "id" | "name"> } = {
  chapters: () => ({}),
  quests: () => ({}),
  npcs: () => ({}),
  items: () => ({ max: 1 }),
  factions: () => ({ min: -10, start: 0, max: 10 }),
  stats: () => ({ min: 0, start: 0, max: 10 }),
  areas: () => ({ unlocked: true }),
  flags: () => ({}),
  rules: () => ({ must: "never", when: newCondition("flag") }),
  wordings: () => ({ cases: [newCase()] }),
  answers: () => ({}),
  tags: ({ tags }) => ({ color: leastUsed(tags.map((tag) => tag.color)) }),
};

/** So that the first few can all be told apart. */
export function leastUsed(used: Color[]): Color {
  const times = (color: Color) => used.filter((each) => each === color).length;
  return colors.toSorted((a, b) => times(a) - times(b))[0]!;
}

/** Adds something to the world and returns its ID. */
export function addEntity(project: Project, kind: WorldKind, name: string): string {
  const id = newId(kind);
  const list = project.world[kind] as { id: string; name: string }[];
  list.push({ id, name, ...defaults[kind](project.world) });
  return id;
}

interface NewScene {
  within?: Pick<Scene, "chapter" | "quest">;
  /** A place on the map, or a scene to put it beside. */
  near?: Position | string;
}

/** Adds a scene and returns its ID. The first one becomes the start. */
export function addScene(project: Project, name: string, { within, near }: NewScene = {}): string {
  const id = newId("scenes");
  project.layout.scenes[id] = freeSpot(project, near ?? project.settings.start);
  project.scenes[id] = { name, ...within, blocks: [] };
  project.settings.start ??= id;
  return id;
}

/** Puts a scene in a quest, or back in the main story. */
export function setQuest(project: Project, sceneId: string, quest: string | undefined) {
  const scene = project.scenes[sceneId];
  if (!scene) return;
  if (quest === undefined) delete scene.quest;
  else scene.quest = quest;
}

/** Deletes scenes. What leads to them from elsewhere stays, for the author to fix. */
export function removeScenes(project: Project, ids: string[]) {
  for (const id of ids) {
    delete project.scenes[id];
    delete project.layout.scenes[id];
    if (project.settings.start === id) delete project.settings.start;
  }
}

export function newBlock(type: Block["type"]): Block {
  const id = newId("blocks");
  switch (type) {
    case "dialogue":
      return { type, id, speaker: "narrator", text: "" };
    case "choice":
      return { type, id, options: [newOption(), newOption()] };
    case "trigger":
      return { type, id, effects: [newEffect("setFlag")] };
    case "check":
      return { type, id, branches: [newBranch()] };
    case "chance":
      return { type, id, outcomes: [newOutcome(), newOutcome()] };
    case "visit":
      return { type, id };
  }
}

export function newOption() {
  return { id: newId("options"), text: "" };
}

export function newBranch() {
  return { id: newId("branches"), when: newCondition("flag") };
}

export function newCase() {
  return { id: newId("cases"), when: newCondition("flag") };
}

export function newOutcome(weight = 50) {
  return { id: newId("outcomes"), weight };
}

export function newCondition(type: Condition["type"]): Condition {
  switch (type) {
    case "all":
    case "any":
      return { type, of: [newCondition("flag")] };
    case "atLeast":
      return { type, count: 1, of: [newCondition("flag")] };
    case "not":
      return { type, of: newCondition("flag") };
    case "flag":
      return { type, flag: unsetId("flags"), is: true };
    case "item":
      return { type, item: unsetId("items"), compare: ">=", value: 1 };
    case "stat":
      return { type, stat: unsetId("stats"), compare: ">=", value: 1 };
    case "faction":
      return { type, faction: unsetId("factions"), compare: ">=", value: 1 };
    case "npcStatus":
      return { type, npc: unsetId("npcs"), is: "alive" };
    case "npcIn":
      return { type, npc: unsetId("npcs"), area: unsetId("areas") };
    case "areaUnlocked":
      return { type, area: unsetId("areas"), is: true };
    case "questStatus":
      return { type, quest: unsetId("quests"), is: "completed" };
    case "questStage":
      return { type, quest: unsetId("quests"), compare: "==", stage: unsetId("stages") };
    case "day":
      return { type, compare: ">=", value: 2 };
    case "scenePlayed":
      return { type, scene: unsetId("scenes"), is: true };
    case "timesPlayed":
      return { type, scene: unsetId("scenes"), compare: ">=", value: 2 };
  }
}

export function newEffect(type: Effect["type"]): Effect {
  switch (type) {
    case "setFlag":
      return { type, flag: unsetId("flags"), value: true };
    case "giveItem":
    case "takeItem":
      return { type, item: unsetId("items"), count: 1 };
    case "adjustStat":
      return { type, stat: unsetId("stats"), by: 1 };
    case "adjustFaction":
      return { type, faction: unsetId("factions"), by: 1 };
    case "moveNpc":
      return { type, npc: unsetId("npcs") };
    case "setNpcStatus":
      return { type, npc: unsetId("npcs"), status: "dead" };
    case "setAreaUnlocked":
      return { type, area: unsetId("areas"), unlocked: true };
    case "setQuestStatus":
      return { type, quest: unsetId("quests"), status: "completed" };
    case "setQuestStage":
      return { type, quest: unsetId("quests"), stage: unsetId("stages") };
    case "advanceDay":
      return { type, by: 1 };
  }
}
