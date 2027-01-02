import type { Compare, Condition, Effect, Project, Scene } from "./model";

/** Something that can help a condition come true. */
export type Cause =
  /** `exit` is set when it takes picking that option, or that outcome coming up. */
  | { type: "scene"; scene: string; exit?: string }
  /** A quest running out of time. */
  | { type: "expiry"; quest: string };

/** What the effects in the story change, by what they change. */
type Changes = ReadonlyMap<string, { cause: Cause; effect: Effect }[]>;

interface Change {
  effect: Effect;
  exit?: string;
}

const known = new WeakMap<Scene, Change[]>();

function changesIn(scene: Scene): Change[] {
  let found = known.get(scene);
  if (!found) {
    found = scene.blocks.flatMap((block): Change[] => {
      if (block.type === "trigger") return block.effects.map((effect) => ({ effect }));
      const ways = block.type === "choice" ? block.options : block.type === "chance" ? block.outcomes : [];
      return ways.flatMap(({ id, effects = [] }) =>
        effects.map((effect) => ({ effect, exit: id })),
      );
    });
    known.set(scene, found);
  }
  return found;
}

export function allChanges(project: Project): Changes {
  const all = new Map<string, { cause: Cause; effect: Effect }[]>();
  for (const [scene, content] of Object.entries(project.scenes)) {
    for (const { effect, exit } of changesIn(content)) {
      const cause: Cause = { type: "scene", scene, ...(exit && { exit }) };
      const subject = subjectOf(effect);
      const list = all.get(subject);
      if (list) list.push({ cause, effect });
      else all.set(subject, [{ cause, effect }]);
    }
  }
  return all;
}

/** Everything starts with its own kind of ID, so an ID says what it is. */
function subjectOf(effect: Effect): string {
  switch (effect.type) {
    case "setFlag":
      return effect.flag;
    case "giveItem":
    case "takeItem":
      return effect.item;
    case "adjustStat":
      return effect.stat;
    case "adjustFaction":
      return effect.faction;
    case "moveNpc":
    case "setNpcStatus":
      return effect.npc;
    case "setAreaUnlocked":
      return effect.area;
    case "setQuestStatus":
    case "setQuestStage":
      return effect.quest;
    case "advanceDay":
      return "day";
  }
}

/** More than this for one thing, and naming them all says very little. */
const mostCauses = 6;

/**
 * What can help a condition come true. Parts that hold in a new game need no
 * help, and are left out, as are parts that nearly everything helps with.
 */
export function causesOf(condition: Condition | undefined, project: Project, changes: Changes): Cause[] {
  const found = new Map<string, Cause>();
  if (condition) {
    eachTest(condition, true, (test, wanted) => {
      if (holdsAtStart(test, project) === wanted) return;
      const causes = helping(test, wanted, project, changes);
      if (causes.length <= mostCauses) causes.forEach((c) => found.set(JSON.stringify(c), c));
    });
  }
  return [...found.values()];
}

type Test = Exclude<Condition, { of: unknown }>;

function eachTest(condition: Condition, wanted: boolean, visit: (test: Test, wanted: boolean) => void) {
  if (condition.type === "not") eachTest(condition.of, !wanted, visit);
  else if ("of" in condition) condition.of.forEach((c) => eachTest(c, wanted, visit));
  else visit(condition, wanted);
}

function helping(test: Test, wanted: boolean, project: Project, changes: Changes): Cause[] {
  if (test.type === "scenePlayed") {
    return project.scenes[test.scene] ? [{ type: "scene", scene: test.scene }] : [];
  }
  if (test.type === "timesPlayed") {
    const helps = isTowards(1, test.compare, wanted, test.value, 0);
    return helps && project.scenes[test.scene] ? [{ type: "scene", scene: test.scene }] : [];
  }
  const { subject, helps } = helper(test, wanted, project);
  const causes = (changes.get(subject) ?? []).filter((c) => helps(c.effect)).map((c) => c.cause);
  if (test.type === "questStatus" && test.is === "failed" && wanted) {
    const quest = project.world.quests.find((q) => q.id === test.quest);
    if (quest?.availability?.until) causes.push({ type: "expiry", quest: quest.id });
  }
  return causes;
}

interface Helper {
  subject: string;
  helps: (effect: Effect) => boolean;
}

function helper(test: Exclude<Test, { type: "scenePlayed" | "timesPlayed" }>, wanted: boolean, project: Project): Helper {
  const { world } = project;
  switch (test.type) {
    case "flag":
      return {
        subject: test.flag,
        helps: (e) => e.type === "setFlag" && (e.value === test.is) === wanted,
      };
    case "item":
      return {
        subject: test.item,
        helps: (e) => {
          const by = e.type === "giveItem" ? e.count : e.type === "takeItem" ? -e.count : 0;
          return isTowards(by, test.compare, wanted, test.value, startOf(world.items, test.item));
        },
      };
    case "stat":
      return {
        subject: test.stat,
        helps: (e) =>
          e.type === "adjustStat" &&
          isTowards(e.by, test.compare, wanted, test.value, startOf(world.stats, test.stat)),
      };
    case "faction":
      return {
        subject: test.faction,
        helps: (e) =>
          e.type === "adjustFaction" &&
          isTowards(e.by, test.compare, wanted, test.value, startOf(world.factions, test.faction)),
      };
    case "npcStatus":
      return {
        subject: test.npc,
        helps: (e) => e.type === "setNpcStatus" && (e.status === test.is) === wanted,
      };
    case "npcIn":
      return {
        subject: test.npc,
        helps: (e) => e.type === "moveNpc" && (e.to === test.area) === wanted,
      };
    case "areaUnlocked":
      return {
        subject: test.area,
        helps: (e) => e.type === "setAreaUnlocked" && (e.unlocked === test.is) === wanted,
      };
    case "questStatus":
      return {
        subject: test.quest,
        helps: (e) => {
          // Going to a stage also makes the quest active.
          const status =
            e.type === "setQuestStatus" ? e.status : e.type === "setQuestStage" ? "active" : null;
          return status !== null && (status === test.is) === wanted;
        },
      };
    case "questStage": {
      const stages = world.quests.find((q) => q.id === test.quest)?.stages ?? [];
      const place = (stage: string) => stages.findIndex((s) => s.id === stage);
      return {
        subject: test.quest,
        helps: (e) => {
          // A quest that only becomes active is at its first stage.
          const isStart = e.type === "setQuestStatus" && e.status === "active";
          if (!isStart && e.type !== "setQuestStage") return false;
          const at = e.type === "setQuestStage" ? place(e.stage) : 0;
          return compares(at, test.compare, place(test.stage)) === wanted;
        },
      };
    }
    case "day":
      return {
        subject: "day",
        helps: (e) => e.type === "advanceDay" && isTowards(e.by, test.compare, wanted, test.value, 1),
      };
  }
}

function startOf(list: { id: string; start?: number }[], id: string): number {
  return list.find((entity) => entity.id === id)?.start ?? 0;
}

function compares(a: number, compare: Compare, b: number): boolean {
  switch (compare) {
    case "==":
      return a === b;
    case "!=":
      return a !== b;
    case "<":
      return a < b;
    case "<=":
      return a <= b;
    case ">":
      return a > b;
    case ">=":
      return a >= b;
  }
}

/** Whether going up or down by some amount helps a comparison come out right. */
function isTowards(by: number, compare: Compare, wanted: boolean, value: number, start: number): boolean {
  if (by === 0) return false;
  if (compare === "==" || compare === "!=") {
    const isExact = (compare === "==") === wanted;
    return isExact ? by > 0 === value > start : true;
  }
  const wantsMore = (compare === ">" || compare === ">=") === wanted;
  return by > 0 === wantsMore;
}

function holdsAtStart(test: Test, { world, settings, scenes }: Project): boolean {
  switch (test.type) {
    case "flag":
      return (world.flags.find((f) => f.id === test.flag)?.start ?? false) === test.is;
    case "item":
      return compares(startOf(world.items, test.item), test.compare, test.value);
    case "stat":
      return compares(startOf(world.stats, test.stat), test.compare, test.value);
    case "faction":
      return compares(startOf(world.factions, test.faction), test.compare, test.value);
    case "npcStatus":
      return (world.npcs.find((n) => n.id === test.npc)?.status ?? "alive") === test.is;
    case "npcIn":
      return world.npcs.find((n) => n.id === test.npc)?.area === test.area;
    case "areaUnlocked":
      return (world.areas.find((a) => a.id === test.area)?.unlocked ?? false) === test.is;
    case "questStatus":
      return test.is === "notStarted";
    case "questStage":
      return false;
    case "day":
      return settings.lastDay !== undefined && compares(1, test.compare, test.value);
    case "scenePlayed":
      return scenes[test.scene] !== undefined && !test.is;
    case "timesPlayed":
      return scenes[test.scene] !== undefined && compares(0, test.compare, test.value);
  }
}
