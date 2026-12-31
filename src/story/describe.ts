import type { Compare, Condition, Project, World } from "./model";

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
  }
}

function join(of: Condition[], word: string, project: Project): string {
  const mixed = (c: Condition) => of.length > 1 && (c.type === "all" || c.type === "any");
  return of
    .map((c) => (mixed(c) ? `(${describe(c, project)})` : describe(c, project)))
    .join(word);
}
