import type { Compare, Condition, Effect, Project, World } from "./model";

const signs: Record<Compare, string> = {
  "==": "=",
  "!=": "≠",
  "<": "<",
  "<=": "≤",
  ">": ">",
  ">=": "≥",
};

/** Puts a condition into a few words. */
export function describe(condition: Condition, project: Project): string {
  const name = (kind: keyof World, id: string) =>
    project.world[kind].find((entity) => entity.id === id)?.name || "?";
  const c = condition;
  switch (c.type) {
    case "all":
      return join(c.of, " and ", project);
    case "any":
      return join(c.of, " or ", project);
    case "atLeast":
      return `${c.count} of (${join(c.of, ", ", project)})`;
    case "not":
      return `not (${describe(c.of, project)})`;
    case "flag":
      return `${name("flags", c.flag)} ${c.is ? "on" : "off"}`;
    case "item":
      return `${name("items", c.item)} ${signs[c.compare]} ${c.value}`;
    case "stat":
      return `${name("stats", c.stat)} ${signs[c.compare]} ${c.value}`;
    case "faction":
      return `${name("factions", c.faction)} ${signs[c.compare]} ${c.value}`;
    case "npcStatus":
      return `${name("npcs", c.npc)} ${c.is}`;
    case "npcIn":
      return `${name("npcs", c.npc)} in ${name("areas", c.area)}`;
    case "areaUnlocked":
      return `${name("areas", c.area)} ${c.is ? "unlocked" : "locked"}`;
    case "questStatus":
      return `${name("quests", c.quest)} ${c.is === "notStarted" ? "not started" : c.is}`;
    case "questStage": {
      const quest = project.world.quests.find((q) => q.id === c.quest);
      const stage = quest?.stages?.find((s) => s.id === c.stage)?.name || "?";
      return `${quest?.name || "?"} ${signs[c.compare]} ${stage}`;
    }
    case "day":
      return `Day ${signs[c.compare]} ${c.value}`;
    case "scenePlayed":
      return `${project.scenes[c.scene]?.name || "?"} ${c.is ? "played" : "not played"}`;
    case "timesPlayed":
      return `${project.scenes[c.scene]?.name || "?"} played ${signs[c.compare]} ${c.value} ${c.value === 1 ? "time" : "times"}`;
  }
}

function join(of: Condition[], word: string, project: Project): string {
  const mixed = (c: Condition) => of.length > 1 && (c.type === "all" || c.type === "any");
  return of
    .map((c) => (mixed(c) ? `(${describe(c, project)})` : describe(c, project)))
    .join(word);
}

/** Puts what an effect does into a few words. */
export function describeEffect(effect: Effect, project: Project): string {
  const name = (kind: keyof World, id: string) =>
    project.world[kind].find((entity) => entity.id === id)?.name || "?";
  const signed = (by: number) => (by < 0 ? `−${-by}` : `+${by}`);
  const e = effect;
  switch (e.type) {
    case "setFlag":
      return `${name("flags", e.flag)} ${e.value ? "on" : "off"}`;
    case "giveItem":
      return `${name("items", e.item)} ${signed(e.count)}`;
    case "takeItem":
      return `${name("items", e.item)} −${e.count}`;
    case "adjustStat":
      return `${name("stats", e.stat)} ${signed(e.by)}`;
    case "adjustFaction":
      return `${name("factions", e.faction)} ${signed(e.by)}`;
    case "moveNpc":
      return `${name("npcs", e.npc)} goes ${e.to ? `to ${name("areas", e.to)}` : "nowhere the player can go"}`;
    case "setNpcStatus":
      return `${name("npcs", e.npc)} is ${e.status}`;
    case "setAreaUnlocked":
      return `${name("areas", e.area)} ${e.unlocked ? "unlocked" : "locked"}`;
    case "setQuestStatus":
      return `${name("quests", e.quest)} ${e.status === "notStarted" ? "not started" : e.status}`;
    case "setQuestStage": {
      const quest = project.world.quests.find((q) => q.id === e.quest);
      return `${quest?.name || "?"}: ${quest?.stages?.find((s) => s.id === e.stage)?.name || "?"}`;
    }
    case "advanceDay":
      return e.by === 1 ? "1 day goes by" : `${e.by} days go by`;
  }
}
