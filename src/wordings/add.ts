import { addEntity, newCase } from "../story/create";
import type { Project, Wording } from "../story/model";

/** How much of the words it is named after. */
const longest = 40;

/** Adds a wording that says this for now, and returns its ID. */
export function addWording(project: Project, text: string): string {
  return addNamed(project, text, { cases: [newCase()], text });
}

/** Adds a wording that is named after some of its words, and returns its ID. */
export function addNamed(project: Project, text: string, says: Omit<Wording, "id" | "name">): string {
  const { items, stats, factions, wordings } = project.world;
  const taken = new Set([...items, ...stats, ...factions, ...wordings].map(({ name }) => name.trim().toLowerCase()));
  // Its name goes in braces, where some signs would mean something else.
  const words = text.replace(/\{[^{}\n]*\}/g, " ").replace(/[*\\{}\s]+/g, " ").trim();
  const short = words.length > longest ? `${words.slice(0, longest).replace(/\s+\S*$/, "")}…` : words;
  const base = short || "New wording";
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} ${n}`;
  const id = addEntity(project, "wordings", name);
  Object.assign(project.world.wordings.find((w) => w.id === id)!, says);
  return id;
}
