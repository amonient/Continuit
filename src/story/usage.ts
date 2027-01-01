import type { Project, Scene } from "./model";
import { valuesIn } from "./text";

/** What a scene does with something it refers to. */
export type Role = "checks" | "changes" | "shows" | "speaks" | "set here" | "tagged" | "part of it" | "leads to it";

const known = new WeakMap<Scene, ReadonlyMap<string, ReadonlySet<Role>>>();

/** Everything a scene refers to, and what it does with it. */
export function usage(scene: Scene): ReadonlyMap<string, ReadonlySet<Role>> {
  let found = known.get(scene);
  if (!found) {
    const roles = new Map<string, Set<Role>>();
    collect(scene, "leads to it", (id, role) => {
      const all = roles.get(id);
      if (all) all.add(role);
      else roles.set(id, new Set([role]));
    });
    known.set(scene, (found = roles));
  }
  return found;
}

/** What a reference means, by the field that holds it or something around it. */
const meanings: Record<string, Role> = {
  open: "checks",
  when: "checks",
  effects: "changes",
  keep: "changes",
  speaker: "speaks",
  area: "set here",
  chapter: "part of it",
  quest: "part of it",
  tags: "tagged",
};

/** Fields that hold the author's words, which could happen to look like an ID. */
const prose = new Set(["name", "notes", "details", "text", "prompt", "emotion", "description"]);

function collect(value: unknown, role: Role, add: (id: string, role: Role) => void) {
  if (typeof value === "string") add(value, role);
  else if (Array.isArray(value)) value.forEach((item) => collect(item, role, add));
  else if (typeof value === "object" && value !== null) {
    for (const [key, field] of Object.entries(value)) {
      if ((key === "text" || key === "prompt") && typeof field === "string") {
        for (const id of valuesIn(field)) add(id, "shows");
      }
      if (prose.has(key)) continue;
      // Inside a condition or effect, everything is checked or changed.
      const settled = role === "checks" || role === "changes";
      collect(field, settled ? role : (meanings[key] ?? role), add);
    }
  }
}

/** The scenes that use something, with what each does with it. */
export function scenesUsing(project: Project, id: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const [sceneId, scene] of Object.entries(project.scenes)) {
    const roles = usage(scene).get(id);
    if (roles) found.set(sceneId, sentence([...roles]));
  }
  return found;
}

function sentence(roles: Role[]): string {
  const text = roles.sort().join(", ");
  return text[0]!.toUpperCase() + text.slice(1);
}

/** Everything written in a scene, for searching. */
const words = new WeakMap<Scene, string>();

/** Finds the scenes whose name, script, notes or details contain some words. */
export function searchScenes(project: Project, wanted: string): Map<string, string> {
  const lower = wanted.trim().toLowerCase();
  const found = new Map<string, string>();
  if (!lower) return found;
  for (const [id, scene] of Object.entries(project.scenes)) {
    let text = words.get(scene);
    if (text === undefined) words.set(scene, (text = written(scene).toLowerCase()));
    if (text.includes(lower)) found.set(id, "");
  }
  return found;
}

function written(scene: Scene): string {
  const parts = [scene.name, scene.notes, ...(scene.details ?? []).map((detail) => detail.text)];
  for (const block of scene.blocks) {
    if (block.type === "dialogue") parts.push(block.text);
    if (block.type === "choice") parts.push(block.prompt, ...block.options.map((o) => o.text));
  }
  return parts.filter(Boolean).join("\n");
}
