import { exits } from "./links";
import type { Project, Scene, StickyNote } from "./model";

/** The size of a scene on the map. The map draws them to match. */
export const cardWidth = 240;
export const headHeight = 58;
export const rowHeight = 26;
export const cardPadding = 6;
/** Room for the tags, under everything else. */
export const tagsHeight = 24;

export function cardHeight(scene: Scene): number {
  const tags = scene.tags?.length ? tagsHeight : 0;
  return headHeight + exits(scene).length * rowHeight + tags + cardPadding;
}

const columnWidth = 340;
const rowGap = 56;
/** Longer stories carry on underneath, like lines of text. */
const mostColumns = 24;

export interface Position {
  x: number;
  y: number;
}

/**
 * Lays scenes out so that play reads from left to right. Scenes that no link
 * connects to the rest make groups of their own.
 */
export function arrange(project: Project, ids = Object.keys(project.scenes)): Map<string, Position> {
  const included = new Set(ids);
  const links = new Map<string, string[]>();
  const hasLinkIn = new Set<string>();
  for (const id of ids) {
    const targets = new Set<string>();
    for (const { to } of exits(project.scenes[id]!)) {
      if (typeof to === "object" && included.has(to.scene) && to.scene !== id) targets.add(to.scene);
    }
    links.set(id, [...targets]);
    targets.forEach((target) => hasLinkIn.add(target));
  }

  // The start comes first, then whatever nothing leads to, by quest and chapter.
  const { start } = project.settings;
  const group = (id: string) => {
    const { chapter = "", quest = "" } = project.scenes[id]!;
    return `${quest}/${chapter}`;
  };
  const roots = ids
    .filter((id) => id !== start && !hasLinkIn.has(id))
    .sort((a, b) => (group(a) < group(b) ? -1 : group(a) > group(b) ? 1 : 0));
  if (start && included.has(start)) roots.unshift(start);

  const visited = new Set<string>();
  const groups: Placed[] = [];
  // What is left after the roots only leads around in circles.
  for (const root of [...roots, ...ids]) {
    if (!visited.has(root)) groups.push(layOut(project, layers(root, links, visited), links));
  }
  return pack(groups);
}

interface Placed {
  width: number;
  height: number;
  positions: Map<string, Position>;
}

/** Sorts what can be reached into columns, each after all that lead to it. */
export function layers(root: string, links: Map<string, string[]>, visited: Set<string>): string[][] {
  // Depth first, without recursion, since stories can be thousands of scenes long.
  const finished: string[] = [];
  const open = new Set([root]);
  const forward = new Map<string, string[]>();
  const stack = [{ id: root, next: 0 }];
  visited.add(root);
  while (stack.length > 0) {
    const top = stack.at(-1)!;
    const target = links.get(top.id)![top.next++];
    if (target === undefined) {
      stack.pop();
      open.delete(top.id);
      finished.push(top.id);
    } else if (!open.has(target)) {
      // Links back to where play came from do not push it further along.
      const list = forward.get(top.id);
      if (list) list.push(target);
      else forward.set(top.id, [target]);
      if (!visited.has(target)) {
        visited.add(target);
        open.add(target);
        stack.push({ id: target, next: 0 });
      }
    }
  }

  const order = finished.reverse();
  const own = new Set(order);
  const depth = new Map(order.map((id) => [id, 0]));
  const columns: string[][] = [];
  for (const id of order) {
    const at = depth.get(id)!;
    (columns[at] ??= []).push(id);
    for (const target of forward.get(id) ?? []) {
      if (own.has(target)) depth.set(target, Math.max(depth.get(target)!, at + 1));
    }
  }
  return columns;
}

function layOut(project: Project, columns: string[][], links: Map<string, string[]>): Placed {
  const height = (id: string) => cardHeight(project.scenes[id]!);
  const positions = new Map<string, Position>();
  /** Where the links into each scene come from. */
  const pulls = new Map<string, number[]>();
  let top = 0;
  for (let first = 0; first < columns.length; first += mostColumns) {
    const line = columns.slice(first, first + mostColumns);
    const heights = line.map((c) => c.reduce((sum, id) => sum + height(id) + rowGap, -rowGap));
    const tallest = Math.max(...heights);
    line.forEach((column, index) => {
      const pull = (id: string) => {
        const from = pulls.get(id);
        return from ? from.reduce((a, b) => a + b, 0) / from.length : 0;
      };
      column.sort((a, b) => pull(a) - pull(b));
      let y = top + (tallest - heights[index]!) / 2;
      for (const id of column) {
        positions.set(id, { x: index * columnWidth, y: Math.round(y) });
        links.get(id)!.forEach((target, i) => {
          const from = y + headHeight + i * rowHeight;
          const list = pulls.get(target);
          if (list) list.push(from);
          else pulls.set(target, [from]);
        });
        y += height(id) + rowGap;
      }
    });
    top += tallest + rowGap * 2;
  }
  const width = Math.min(columns.length, mostColumns) * columnWidth;
  return { width, height: top - rowGap * 2, positions };
}

/** Puts groups next to each other, and starts a new line when one is full. */
function pack(groups: Placed[]): Map<string, Position> {
  const all = new Map<string, Position>();
  let x = 0;
  let y = 0;
  let tallest = 0;
  for (const group of groups) {
    if (x > 0 && x + group.width > mostColumns * columnWidth) {
      x = 0;
      y += tallest + rowGap * 2;
      tallest = 0;
    }
    for (const [id, at] of group.positions) all.set(id, { x: x + at.x, y: y + at.y });
    x += group.width;
    tallest = Math.max(tallest, group.height);
  }
  return all;
}

/** Finds a place for every scene that has none, below those that do. */
export function placeAll(project: Project): Project {
  const { scenes, layout } = project;
  const missing = Object.keys(scenes).filter((id) => !layout.scenes[id]);
  if (missing.length === 0) return project;
  let left = Infinity;
  let bottom = -Infinity;
  for (const [id, { x, y }] of Object.entries(layout.scenes)) {
    if (!scenes[id]) continue;
    left = Math.min(left, x);
    bottom = Math.max(bottom, y + cardHeight(scenes[id]) + rowGap * 2);
  }
  if (left === Infinity) left = bottom = 0;
  const placed = { ...layout.scenes };
  for (const [id, { x, y }] of arrange(project, missing)) placed[id] = { x: x + left, y: y + bottom };
  return { ...project, layout: { ...layout, scenes: placed } };
}

/** Whether every way out of a scene ends the story. */
export function onlyEnds(scene: Scene): boolean {
  return exits(scene).every(({ to }) => to === "ending");
}

/** The nearest free place to the right of a scene, or at a point. */
export function freeSpot(project: Project, near: string | Position | undefined): Position {
  const { scenes, layout } = project;
  const beside = typeof near === "string" ? layout.scenes[near] : undefined;
  const from = typeof near === "object" ? near : beside && { x: beside.x + columnWidth, y: beside.y };
  let { x, y } = from ?? { x: 0, y: 0 };
  const height = headHeight + rowHeight + cardPadding;
  const inTheWay = Object.entries(layout.scenes)
    .filter(([id, at]) => scenes[id] && Math.abs(at.x - x) < cardWidth + 20)
    .sort(([, a], [, b]) => a.y - b.y);
  for (const [id, at] of inTheWay) {
    const below = at.y + cardHeight(scenes[id]!) + rowGap / 2;
    if (at.y < y + height + rowGap / 2 && below > y) y = below;
  }
  return { x: Math.round(x), y: Math.round(y) };
}

/** Moves each note as far as the scene that it was closest to, when all of them move. */
export function carryNotes(project: Project, to: Map<string, Position>): StickyNote[] | undefined {
  const { scenes, layout } = project;
  const cards = Object.entries(layout.scenes).flatMap(([id, from]) => {
    const [scene, next] = [scenes[id], to.get(id)];
    return scene && next ? [{ from, next, height: cardHeight(scene) }] : [];
  });
  return layout.notes?.map((note) => {
    const away = ({ from, height }: (typeof cards)[number]) =>
      Math.hypot(
        Math.max(from.x - note.x - note.width, note.x - from.x - cardWidth, 0),
        Math.max(from.y - note.y - note.height, note.y - from.y - height, 0),
      );
    const closest = cards.reduce<(typeof cards)[number] | null>((a, b) => (a && away(a) <= away(b) ? a : b), null);
    if (!closest) return note;
    const { from, next } = closest;
    return { ...note, x: Math.round(note.x + next.x - from.x), y: Math.round(note.y + next.y - from.y) };
  });
}
