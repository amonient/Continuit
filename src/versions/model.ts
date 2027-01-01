import { freeSpot, placeAll } from "../story/arrange";
import { copyBlocks } from "../story/copy";
import type { Block, Project, World } from "../story/model";

/** The project as it was at some time, without the story itself. */
export interface Version {
  /** Seconds since 1970. */
  id: number;
  /** What the author called it. Those without a name go when they get old. */
  label: string;
  scenes: number;
  words: number;
}

/** A version, and what is not the same in the project now. Scenes are IDs. */
export interface Comparison {
  project: Project;
  gone: string[];
  changed: string[];
  added: string[];
  others: ("settings" | "translations" | "stickyNotes" | keyof World)[];
}

/** Makes the story what it was. What readers said since then stays. */
export function bringBackAll(project: Project, then: Project) {
  const { readerNotes } = project;
  delete project.translations;
  Object.assign(project, placeAll(then));
  if (readerNotes) project.readerNotes = readerNotes;
  else delete project.readerNotes;
}

/** Makes one scene what it was, and leaves the rest as it is. */
export function bringBackScene(project: Project, then: Project, id: string) {
  const scene = then.scenes[id]!;
  const taken = new Set(
    Object.entries(project.scenes).flatMap(([other, { blocks }]) => (other === id ? [] : blocks.flatMap(idsOf))),
  );
  // Blocks that were moved to another scene since then are there already, and every ID is there once.
  const blocks = scene.blocks.map((block) => (idsOf(block).some((each) => taken.has(each)) ? copyBlocks([block])[0]! : block));
  project.layout.scenes[id] ??= then.layout.scenes[id] ?? freeSpot(project, undefined);
  project.scenes[id] = { ...scene, blocks };
}

function idsOf(block: Block): string[] {
  const parts =
    block.type === "choice"
      ? block.options
      : block.type === "check"
        ? block.branches
        : block.type === "chance"
          ? block.outcomes
          : [];
  return [block.id, ...parts.map(({ id }) => id)];
}

const day = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** Says when it was, as people do. */
export function when(id: number, now = new Date()): { day: string; time: string } {
  const date = new Date(id * 1000);
  const ago = Math.round((day(now) - day(date)) / 86_400_000);
  const year = date.getFullYear() === now.getFullYear() ? undefined : "numeric";
  return {
    day:
      ago === 0
        ? "Today"
        : ago === 1
          ? "Yesterday"
          : date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year }),
    time: date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
  };
}
