import {
  cardHeight,
  cardWidth,
  headHeight,
  layers,
  onlyEnds,
  type Position,
} from "../story/arrange";
import { allChanges, causesOf, type Cause } from "../story/causes";
import { exits } from "../story/links";
import type { Condition, Project, Quest } from "../story/model";
import type { Effects, QuestEffect } from "./effects";

/** The main story, or a quest. */
export interface Lane {
  quest: Quest | null;
  top: number;
  height: number;
  /** Where the quest can be played, from its opening to its closing. */
  from: number;
  to: number;
}

/** The cards at the ends of a quest's lane. */
export type Part = { id: string; quest: Quest; at: Position; height: number } & (
  | { type: "opens"; way: "atOnce" | "when" | "link" }
  | { type: "closes" }
  /** `null` until the engine has answered. */
  | { type: "endings"; effects: readonly QuestEffect[] | null; more: number; hasFailed: boolean }
);

/** Something that helps a scene or quest open, or a quest close. */
export interface Tie {
  type: "opens" | "closes" | "effect";
  from: string;
  /** The way out of the scene, or the ending on the card. */
  exit: string | null;
  to: string;
}

export interface Lanes {
  places: Record<string, Position>;
  lanes: Lane[];
  parts: Part[];
  ties: Tie[];
  width: number;
}

export const partWidth = 190;
export const partHeight = 84;
/** The heading of the card about endings, and each line in it. */
export const partHead = 32;
export const partRow = 26;
const mostEndings = 6;

const columnGap = 60;
const rowGap = 40;
const lanePadding = 34;
const laneGap = 14;
const leastHeight = 120;

/**
 * Lays the story out in lanes, with the main story on top and every quest
 * underneath. All lanes share the same columns, so what comes after something
 * else is further to the right. That goes for links, and for whatever has to
 * happen before something opens or closes.
 */
export function arrangeLanes(project: Project, found: Effects): Lanes {
  const effects = found === "unknown" ? null : found;
  const { scenes, settings, world } = project;
  const ids = Object.keys(scenes);
  const quests = new Map(world.quests.map((quest) => [quest.id, quest]));
  const laneOf = (id: string) => {
    const { quest } = scenes[id]!;
    return quest !== undefined && quests.has(quest) ? quest : "";
  };
  const own = new Map<string, string[]>(["", ...quests.keys()].map((quest) => [quest, []]));
  for (const id of ids) own.get(laneOf(id))!.push(id);

  // ---- What comes after what ----

  const ties: Tie[] = [];
  const next = new Map<string, Set<string>>([["", new Set()]]);
  const isAfter = (from: string, to: string) => {
    if (from === to) return;
    const list = next.get(from);
    if (list) list.add(to);
    else next.set(from, new Set([to]));
  };
  const changes = allChanges(project);
  const tie = (type: "opens" | "closes", causes: Cause[], to: string) => {
    for (const cause of causes) {
      const from = cause.type === "scene" ? cause.scene : `closes:${cause.quest}`;
      if (from === to) continue;
      const exit = cause.type === "scene" ? (cause.exit ?? exits(scenes[from]!)[0]?.id) : null;
      if (exit === undefined) continue;
      isAfter(from, to);
      ties.push({ type, from, exit, to });
    }
  };

  for (const [id, scene] of Object.entries(scenes)) {
    for (const { to } of exits(scene)) {
      if (typeof to === "object" && scenes[to.scene]) isAfter(id, to.scene);
    }
    if (scene.open) {
      tie("opens", causesOf(scene.open.when, project, changes), id);
      // Nobody can walk into a scene in an area that is still locked.
      const isThere: Condition | undefined = scene.area
        ? { type: "areaUnlocked", area: scene.area, is: true }
        : undefined;
      tie("opens", causesOf(isThere, project, changes), id);
    }
  }
  for (const [id, { availability = {} }] of quests) {
    tie("opens", causesOf(availability.when, project, changes), `opens:${id}`);
    tie("closes", causesOf(availability.until, project, changes), `closes:${id}`);
    for (const { cause, effect } of changes.get(id) ?? []) {
      const starts =
        effect.type === "setQuestStage" ||
        (effect.type === "setQuestStatus" && effect.status === "active");
      // A quest can also be started from somewhere else, open or not.
      if (starts && cause.type === "scene" && laneOf(cause.scene) !== id) {
        tie("opens", [cause], `opens:${id}`);
      }
    }
    isAfter(`opens:${id}`, `closes:${id}`);
    isAfter(`closes:${id}`, `endings:${id}`);
    for (const scene of own.get(id)!) {
      isAfter(`opens:${id}`, scene);
      isAfter(scene, `closes:${id}`);
    }
  }

  // Free roam begins once a scene lets go of the player, and with it all that
  // nothing else leads to.
  const all = [...ids, ...world.quests.map(({ id }) => `opens:${id}`)];
  const led = new Set([...next.values()].flatMap((list) => [...list]));
  const start = settings.start && scenes[settings.start] ? settings.start : "";
  if (start) isAfter("", start);
  const letsGo = firstLeaving(project, start) ?? start;
  for (const id of all) {
    // What is open from the start goes beside it.
    if (!led.has(id) && id !== start && id in scenes) isAfter(letsGo, id);
    isAfter("", id);
  }

  const links = new Map<string, string[]>();
  const ends = world.quests.flatMap(({ id }) => [`closes:${id}`, `endings:${id}`]);
  for (const id of ["", ...all, ...ends]) {
    links.set(id, [...(next.get(id) ?? [])]);
  }
  // The endings of the main story go last, below each other.
  const isLast = (id: string) => id in scenes && laneOf(id) === "" && onlyEnds(scenes[id]!);
  const isShown = (id: string) =>
    id !== "" && (!id.startsWith("closes:") || quests.get(id.slice(7))!.availability?.until !== undefined);
  const columns = layers("", links, new Set())
    .map((column) => column.filter((id) => isShown(id) && !isLast(id)))
    .filter((column) => column.length > 0);
  const last = ids.filter(isLast);
  if (last.length > 0) columns.push(last);

  // ---- Where everything goes ----

  const effectsOf = groupBy(effects ?? [], (e) => e.quest);
  const shownEffects = (quest: string) =>
    effects &&
    (effectsOf.get(quest) ?? [])
      .filter((e) => scenes[e.ending])
      .sort((a, b) => order.indexOf(a.effect) - order.indexOf(b.effect));
  const split = (id: string): [Part["type"] | "scene", string] => {
    const at = id.indexOf(":");
    return at < 0 ? ["scene", laneOf(id)] : [id.slice(0, at) as Part["type"], id.slice(at + 1)];
  };
  const heightOf = (id: string) => {
    const [type, quest] = split(id);
    if (type === "scene") return cardHeight(scenes[id]!);
    if (type !== "endings") return partHeight;
    const count = shownEffects(quest)?.length ?? 1;
    const rows = Math.max(1, Math.min(count, mostEndings) + (count > mostEndings ? 1 : 0));
    return partHead + rows * partRow + 8;
  };

  const inLanes = columns.map((column) => groupBy(column, (id) => split(id)[1]));
  const lanes: Lane[] = [];
  const tall = (stack: string[]) => stack.reduce((sum, id) => sum + heightOf(id) + rowGap, -rowGap);
  const tallestIn = new Map<string, number>();
  for (const column of inLanes) {
    for (const [lane, stack] of column) {
      tallestIn.set(lane, Math.max(tallestIn.get(lane) ?? 0, tall(stack)));
    }
  }
  const laneById = new Map<string, Lane>();
  let top = 0;
  for (const quest of [null, ...world.quests]) {
    const tallest = tallestIn.get(quest?.id ?? "") ?? 0;
    const height = Math.max(leastHeight, tallest + lanePadding * 2);
    const lane = { quest, top, height, from: 0, to: 0 };
    lanes.push(lane);
    laneById.set(quest?.id ?? "", lane);
    top += height + laneGap;
  }

  const at = new Map<string, Position>();
  /** How high up the things that lead somewhere are. */
  const pulls = new Map<string, number[]>();
  const pull = (id: string) => {
    const from = pulls.get(id);
    return from ? from.reduce((a, b) => a + b, 0) / from.length : 0;
  };
  let x = 0;
  columns.forEach((column, index) => {
    const isWide = column.some((id) => split(id)[0] === "scene");
    for (const [lane, stack] of inLanes[index]!) {
      const { top, height } = laneById.get(lane)!;
      stack.sort((a, b) => pull(a) - pull(b));
      let y = Math.round(top + (height - tall(stack)) / 2);
      for (const id of stack) {
        at.set(id, { x, y });
        for (const to of links.get(id)!) {
          if (split(to)[1] !== split(id)[1]) continue;
          const list = pulls.get(to);
          if (list) list.push(y);
          else pulls.set(to, [y]);
        }
        y += heightOf(id) + rowGap;
      }
    }
    x += (isWide ? cardWidth : partWidth) + columnGap;
  });
  const width = Math.max(0, x - columnGap);

  const parts: Part[] = [];
  for (const lane of lanes) {
    lane.to = width;
    if (!lane.quest) continue;
    const { quest } = lane;
    const card = (type: Part["type"]) => {
      const id = `${type}:${quest.id}`;
      return { id, quest, at: at.get(id)!, height: heightOf(id) };
    };
    const scenesHere = own.get(quest.id)!;
    const isWalkedInto = scenesHere.length === 0 || scenesHere.some((id) => scenes[id]!.open);
    const { when, until } = quest.availability ?? {};
    const opens = card("opens");
    lane.from = opens.at.x + partWidth / 2;
    parts.push({ ...opens, type: "opens", way: !isWalkedInto ? "link" : when ? "when" : "atOnce" });
    if (until) {
      const closes = card("closes");
      lane.to = closes.at.x + partWidth / 2;
      parts.push({ ...closes, type: "closes" });
    }
    const all = shownEffects(quest.id);
    const shown = all && all.slice(0, mostEndings);
    const more = all && shown ? all.length - shown.length : 0;
    parts.push({ ...card("endings"), type: "endings", effects: shown, more, hasFailed: found === "unknown" });
    for (const { ending } of shown ?? []) {
      ties.push({ type: "effect", from: `endings:${quest.id}`, exit: ending, to: ending });
    }
  }

  const places = Object.fromEntries(ids.map((id) => [id, at.get(id)!]));
  return {
    places,
    lanes,
    parts,
    // What goes round in circles would only draw lines back over the rest.
    ties: ties.filter(({ from, to }) => {
      const [start, end] = [at.get(from), at.get(to)];
      return start && end && start.x < end.x;
    }),
    width,
  };
}

const order: QuestEffect["effect"][] = ["needed", "rulesOut", "affects", "notProven"];

function groupBy<T>(list: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of list) {
    const group = groups.get(keyOf(item));
    if (group) group.push(item);
    else groups.set(keyOf(item), [item]);
  }
  return groups;
}

/** The first scene that leads to free roam, following links from the start. */
function firstLeaving({ scenes }: Project, start: string): string | undefined {
  if (!start) return undefined;
  const seen = new Set([start]);
  // Where nothing was visited, returning comes to the same.
  let returning: string | undefined;
  for (const id of seen) {
    for (const { to } of exits(scenes[id]!)) {
      if (to === "leave") return id;
      if (to === "return") returning ??= id;
      if (typeof to === "object" && scenes[to.scene]) seen.add(to.scene);
    }
  }
  return returning;
}

/** The lane at some height, or the nearest one. */
export function laneAt(lanes: Lane[], y: number): Lane {
  return lanes.findLast((lane) => y >= lane.top - laneGap / 2) ?? lanes[0]!;
}

/** How far down the lines into and out of a card are. */
export const partPort = headHeight / 2;
