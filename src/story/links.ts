import { anyOtherAnswer } from "./answers";
import { share } from "./chance";
import type { Block, Condition, Destination, Next, Project, Scene } from "./model";

/** One of the ways out of a scene. */
export interface Exit {
  /** The option, branch or outcome, `<check block>:otherwise`, the block that visits, or "next". */
  id: string;
  /** What leads here. "next" is what follows the last block. */
  from:
    | { type: "option"; text: string }
    | { type: "branch"; when: Condition }
    | { type: "otherwise" }
    | { type: "outcome"; share: string }
    | { type: "visit" }
    | { type: "next" };
  to: Destination | Next;
}

/** Scenes are never changed in place, so each is read only once. */
const known = new WeakMap<Scene, Exit[]>();

/** Every way out of a scene, in the order they are written. */
export function exits(scene: Scene): Exit[] {
  let found = known.get(scene);
  if (!found) known.set(scene, (found = list(scene)));
  return found;
}

function list(scene: Scene): Exit[] {
  const found: Exit[] = [];
  for (const block of scene.blocks) {
    if (block.type === "choice") {
      for (const { id, text, anyOther, to = "unset" } of block.options) {
        found.push({ id, from: { type: "option", text: anyOther ? anyOtherAnswer : text }, to });
      }
    } else if (block.type === "check") {
      for (const { id, when, to = "unset" } of block.branches) {
        found.push({ id, from: { type: "branch", when }, to });
      }
      const { id, otherwise = "unset" } = block;
      found.push({ id: `${id}:otherwise`, from: { type: "otherwise" }, to: otherwise });
    } else if (block.type === "chance") {
      for (const outcome of block.outcomes) {
        const { id, to = "unset" } = outcome;
        found.push({ id, from: { type: "outcome", share: share(outcome, block.outcomes) }, to });
      }
    } else if (block.type === "visit") {
      found.push({ id: block.id, from: { type: "visit" }, to: block.scene ? { scene: block.scene } : "unset" });
    }
  }
  const { next = "unset" } = scene;
  // Out of reach, it only matters when it was decided anyway.
  if (reachesEnd(scene.blocks) || next !== "unset") {
    found.push({ id: "next", from: { type: "next" }, to: next });
  }
  return found;
}

/** Whether links lead on from a scene to one that returns from a visit. */
export function canReturn({ scenes }: Pick<Project, "scenes">, id: string): boolean {
  const seen = new Set([id]);
  for (const id of seen) {
    for (const { from, to } of scenes[id] ? exits(scenes[id]) : []) {
      if (to === "return") return true;
      if (from.type !== "visit" && typeof to === "object") seen.add(to.scene);
    }
  }
  return false;
}

/**
 * Whether play can run off the end of the blocks, by the checker's rule.
 * Without a project, every visit is taken to return.
 */
export function reachesEnd(blocks: Block[], project?: Project): boolean {
  return blocks.every((block) => {
    if (block.type === "visit") {
      return !project || !!block.when || !block.scene || canReturn(project, block.scene);
    }
    if (block.type === "choice") return block.options.some((o) => o.to === "continue");
    if (block.type === "chance") return !!block.when || block.outcomes.some((o) => o.to === "continue");
    if (block.type !== "check") return true;
    return [block.otherwise, ...block.branches.map((b) => b.to)].includes("continue");
  });
}

/** Points one way out of a scene somewhere else. For use in an edit. */
export function setExit(project: Project, sceneId: string, exitId: string, to: "unset" | { scene: string }) {
  const scene = project.scenes[sceneId];
  if (!scene) return;
  if (exitId === "next") scene.next = to;
  for (const block of scene.blocks) {
    if (block.type === "choice") {
      for (const option of block.options) if (option.id === exitId) option.to = to;
    } else if (block.type === "check") {
      for (const branch of block.branches) if (branch.id === exitId) branch.to = to;
      if (`${block.id}:otherwise` === exitId) block.otherwise = to;
    } else if (block.type === "chance") {
      for (const outcome of block.outcomes) if (outcome.id === exitId) outcome.to = to;
    } else if (block.type === "visit" && block.id === exitId) {
      block.scene = to === "unset" ? undefined : to.scene;
    }
  }
}
