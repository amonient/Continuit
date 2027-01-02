import type { Condition, Project } from "./model";

const counted = new WeakMap<Project, Map<string, number>>();

/**
 * How far the engine counts the times a scene was played: just past the highest number that
 * anything asks about, as more makes no difference.
 */
export function mostTimes(project: Project, scene: string): number {
  let most = counted.get(project);
  if (!most) {
    counted.set(project, (most = new Map()));
    look([project.world, project.scenes], most);
  }
  return most.get(scene) ?? 1;
}

/** Conditions are in many places, so this goes through everything. */
function look(at: unknown, most: Map<string, number>) {
  if (typeof at !== "object" || at === null) return;
  const condition = at as Condition;
  if (condition.type === "timesPlayed") {
    const { scene, compare, value } = condition;
    const needed = compare === ">=" || compare === "<" ? value : value + 1;
    most.set(scene, Math.max(1, needed, most.get(scene) ?? 1));
  }
  Object.values(at).forEach((inside) => look(inside, most));
}
