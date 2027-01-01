import { freeSpot } from "./arrange";
import { newId, unsetId } from "./create";
import type { Block, Project, Scene } from "./model";

/** The same blocks, with IDs of their own. */
export function copyBlocks(blocks: Block[]): Block[] {
  return blocks.map((block) => {
    const id = newId("blocks");
    switch (block.type) {
      case "choice": {
        const options = block.options.map((o) => ({ ...o, id: newId("options") }));
        const copy = { ...block, id, options };
        if (block.timeLimit) {
          const index = block.options.findIndex((o) => o.id === block.timeLimit!.option);
          copy.timeLimit = { ...block.timeLimit, option: options[index]?.id ?? unsetId("options") };
        }
        return copy;
      }
      case "check":
        return { ...block, id, branches: block.branches.map((b) => ({ ...b, id: newId("branches") })) };
      case "chance":
        return { ...block, id, outcomes: block.outcomes.map((o) => ({ ...o, id: newId("outcomes") })) };
      default:
        return { ...block, id };
    }
  });
}

/**
 * Adds a copy of a scene beside it, and returns its ID. What the scene says
 * about itself, such as a link back to its start, the copy says about itself.
 */
export function duplicateScene(project: Project, id: string, scene: Scene): string {
  const copy = newId("scenes");
  const names = new Set(Object.values(project.scenes).map((s) => s.name));
  const base = `${scene.name || "Untitled"} copy`;
  let name = base;
  for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
  project.layout.scenes[copy] = freeSpot(project, id);
  project.scenes[copy] = { ...retarget(scene, id, copy), name, blocks: copyBlocks(retarget(scene.blocks, id, copy)) };
  return copy;
}

/** Fields that hold the author's words, which could happen to look like an ID. */
const prose = new Set(["name", "notes", "details", "text", "prompt", "emotion", "description"]);

function retarget<T>(value: T, from: string, to: string): T {
  if (value === from) return to as T;
  if (Array.isArray(value)) return value.map((item) => retarget(item, from, to)) as T;
  if (typeof value !== "object" || value === null) return value;
  const fields = Object.entries(value).map(([key, field]) => [
    key,
    prose.has(key) ? field : retarget(field, from, to),
  ]);
  return Object.fromEntries(fields) as T;
}
