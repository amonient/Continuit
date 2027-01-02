import { languageName } from "../translate/languages";
import { originals } from "../translate/texts";
import type { WorldKind } from "./create";
import type { Project } from "./model";
import { valuesIn } from "./text";

/** Somewhere that refers to a thing. */
export interface Use {
  kind: "project" | "scenes" | "translation" | WorldKind;
  /** The language, for a translation. */
  id: string;
  name: string;
}

/**
 * Finds everything that refers to an ID. References are always whole IDs, so
 * looking at every value finds them all without knowing where they can be.
 * Translations of texts that are gone do not count.
 */
export function findUses(project: Project, id: string): Use[] {
  const uses: Use[] = [];
  if (references(project.settings).has(id)) {
    uses.push({ kind: "project", id: "", name: "Project settings" });
  }
  for (const [sceneId, scene] of Object.entries(project.scenes)) {
    if (references(scene).has(id)) uses.push({ kind: "scenes", id: sceneId, name: scene.name });
  }
  for (const kind of ["quests", "npcs", "rules", "wordings"] as const) {
    for (const entity of project.world[kind]) {
      if (entity.id !== id && references(entity).has(id)) {
        uses.push({ kind, id: entity.id, name: entity.name });
      }
    }
  }
  for (const [language, { texts }] of Object.entries(project.translations ?? {})) {
    const shows = ({ key, isScript }: { key: string; isScript: boolean }) => {
      const to = isScript && texts[key]?.to;
      return to && to.includes(id) && valuesIn(to).includes(id);
    };
    if (originals(project).some(shows)) {
      uses.push({ kind: "translation", id: language, name: `${languageName(language)} translation` });
    }
  }
  return uses.sort(byName);
}

/** Fields that hold the author's words, which could happen to look like an ID. */
const prose = new Set(["name", "notes", "details", "text", "prompt", "emotion", "description"]);

/** Parts of a project are never changed in place, so each is read only once. */
const known = new WeakMap<object, ReadonlySet<string>>();

function references(part: object): ReadonlySet<string> {
  let found = known.get(part);
  if (!found) {
    const ids = new Set<string>();
    collect(part, ids);
    known.set(part, (found = ids));
  }
  return found;
}

function collect(value: unknown, into: Set<string>) {
  if (typeof value === "string") into.add(value);
  else if (Array.isArray(value)) value.forEach((item) => collect(item, into));
  else if (typeof value === "object" && value !== null) {
    for (const [key, field] of Object.entries(value)) {
      if ((key === "text" || key === "prompt") && typeof field === "string") {
        valuesIn(field).forEach((id) => into.add(id));
      }
      if (!prose.has(key)) collect(field, into);
    }
  }
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

export function byName(a: { name: string }, b: { name: string }): number {
  return collator.compare(a.name, b.name);
}
