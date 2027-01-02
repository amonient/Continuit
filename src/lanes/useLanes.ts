import { useMemo, useState } from "react";
import type { Project, Scene } from "../story/model";
import { arrangeLanes, type Lanes } from "./arrange";
import type { Effects } from "./effects";

/** The story in lanes, or `null` when they are not on show. */
export function useLanes(project: Project, isOn: boolean, effects: Effects): Lanes | null {
  const shape = useShape(project);
  return useMemo(() => (isOn ? arrangeLanes(shape, effects) : null), [shape, effects, isOn]);
}

/** The last project that differs in more than its words, which move nothing. */
export function useShape(project: Project): Project {
  const [kept, setKept] = useState(project);
  const isSame =
    kept === project ||
    (kept.world === project.world &&
      kept.settings === project.settings &&
      hasSameShape(kept.scenes, project.scenes));
  if (!isSame) setKept(project);
  return isSame ? kept : project;
}

function hasSameShape(a: Project["scenes"], b: Project["scenes"]): boolean {
  if (a === b) return true;
  const ids = Object.keys(a);
  return (
    ids.length === Object.keys(b).length &&
    ids.every((id) => {
      const [before, after] = [a[id]!, b[id]];
      return before === after || (after !== undefined && withoutWords(before) === withoutWords(after));
    })
  );
}

const words = new Set(["name", "notes", "details", "text", "prompt", "emotion"]);
const known = new WeakMap<Scene, string>();

function withoutWords(scene: Scene): string {
  let found = known.get(scene);
  if (found === undefined) {
    found = JSON.stringify(scene, (key, value: unknown) => (words.has(key) ? undefined : value));
    known.set(scene, found);
  }
  return found;
}
