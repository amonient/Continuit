/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Project, World } from "../story/model";

const kinds = ["chapters", "quests", "npcs", "items", "factions", "stats", "areas", "flags", "rules", "wordings", "answers", "tags"];

/** Reads a project folder, as the desktop app does. */
export function readProject(folder: string): Project {
  const read = (file: string, otherwise: unknown) => {
    const path = join(folder, file);
    return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : otherwise;
  };
  const all = (dir: string) => {
    const files = existsSync(join(folder, dir)) ? readdirSync(join(folder, dir)) : [];
    return Object.fromEntries(files.map((file) => [basename(file, ".json"), read(`${dir}/${file}`, null)]));
  };
  const translations = all("translations");
  const readerNotes = read("reader-notes.json", undefined);
  return {
    settings: read("continuit.json", null),
    world: Object.fromEntries(
      kinds.map((kind) => [kind, read(`world/${kind}.json`, [])]),
    ) as unknown as World,
    scenes: all("scenes"),
    layout: read("layout.json", { scenes: {} }),
    ...(Object.keys(translations).length > 0 && { translations }),
    ...(readerNotes && { readerNotes }),
  };
}

export const samples = {
  linear: "samples/linear",
  hub: "samples/hub",
  open: "samples/open",
  days: "samples/days",
  "every feature": "crates/continuit-core/tests/fixtures/every-feature",
};

/** Leaves out what is at its default, as the desktop app does when saving. */
export function tidy(value: unknown, key = ""): unknown {
  if (Array.isArray(value)) return value.map((item) => tidy(item));
  if (typeof value !== "object" || value === null) return value;
  const type = "type" in value ? value.type : undefined;
  const isDefault = (name: string, field: unknown) =>
    field === undefined ||
    (["notes", "emotion", "prompt"].includes(name) && field === "") ||
    (["to", "next", "otherwise"].includes(name) && field === "unset") ||
    (name === "effects" && type !== "trigger" && Array.isArray(field) && field.length === 0) ||
    (name === "stages" && Array.isArray(field) && field.length === 0) ||
    (name === "availability" && Object.keys(field as object).length === 0) ||
    (name === "repeatable" && field === false) ||
    (name === "presence" && field === "here" && type === undefined) ||
    (key === "rules" && name === "at" && field === "anytime") ||
    (["wordings", "cases"].includes(key) && name === "text" && field === "") ||
    (name === "tags" && Array.isArray(field) && field.length === 0 && key === "") ||
    (name === "details" && Array.isArray(field) && field.length === 0) ||
    (name === "cases" && Array.isArray(field) && field.length === 0) ||
    (key === "items" && name === "start" && field === 0) ||
    (key === "flags" && name === "start" && field === false) ||
    (key === "npcs" && name === "status" && field === "alive");
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name, field]) => !isDefault(name, field))
      .map(([name, field]) => [
        name,
        Array.isArray(field) ? field.map((item) => tidy(item, name)) : tidy(field, name),
      ]),
  );
}
