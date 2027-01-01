import { expect, test } from "vitest";
import list from "../../crates/continuit-core/tests/fixtures/text.json";
import { readProject, samples } from "../test/samples";
import { duplicateScene } from "./copy";
import type { Project } from "./model";
import { inShort, runs, valuesIn, valuesOf, withIds, withNames } from "./text";
import { scenesUsing } from "./usage";
import { findUses } from "./uses";

test.each(list.texts)("shows $text like the engine and Unity do", ({ text, runs: expected, shows }) => {
  const values: Record<string, string> = list.values;
  const wordings: Record<string, string> = list.wordings;
  const found = runs(text, (name) => values[name], (name) => wordings[name]);
  expect(found.map(({ text, bold, italic }) => [text, `${bold ? "b" : ""}${italic ? "i" : ""}`])).toEqual(
    expected.map(([text, style = ""]) => [text, style]),
  );
  expect(valuesIn(text)).toEqual(shows);
});

const named = (names: [string, string][]): Project => ({
  ...readProject(samples.linear),
  settings: { format: 7, name: "", lastDay: 3 },
  world: {
    chapters: [], quests: [], npcs: [], factions: [], areas: [], flags: [], rules: [], wordings: [], answers: [], tags: [],
    items: names.filter(([id]) => id.startsWith("itm")).map(([id, name]) => ({ id, name, max: 1 })),
    stats: names.filter(([id]) => id.startsWith("stt")).map(([id, name]) => ({ id, name, min: 0, start: 0, max: 1 })),
  },
});

test("the author sees names, and the story keeps IDs", () => {
  const { world } = named([["itm_c", "Gold *coins*"]]);
  expect(withNames("{itm_c} of \\{itm_c} {day} {itm_gone}", world)).toBe("{Gold *coins*} of \\{itm_c} {day} {itm_gone}");
  expect(withIds("{gold *COINS*} {Day} {Silver} {gol", world)).toBe("{itm_c} {day} {Silver} {gol");
  expect(inShort("**Pay** {itm_c}", world)).toBe("Pay {Gold *coins*}");
});

test("every name leads back to what it is for", () => {
  const project = named([
    ["itm_a", "Luck"], ["stt_a", "luck"], ["itm_b", "Key"], ["itm_c", "Key"], ["itm_d", "day"],
    ["itm_e", ""], ["itm_f", "a}b"], ["itm_g", "itm_a"], ["itm_h", "Luck (stat)"], ["stt_b", " Nerve "],
  ]);
  const values = valuesOf(project);
  expect(values.map((v) => v.label)).toEqual([
    "player", "day", "Luck (item)", "itm_b", "itm_c", "day (item)", "itm_e", "itm_f", "itm_a (item)", "Luck (stat) (item)", "stt_a", "Nerve",
  ]);
  for (const { id } of values) expect(withIds(withNames(`{${id}}`, project.world), project.world)).toBe(`{${id}}`);
});

test("a value in a text counts as using it", () => {
  const project = readProject(samples.linear);
  const [id, scene] = Object.entries(project.scenes)[0]!;
  const text = "{itm_new} \\{itm_not}";
  const blocks = [{ type: "dialogue" as const, id: "blk_n", speaker: "narrator" as const, text }];
  const next = { ...project, scenes: { ...project.scenes, [id]: { ...scene, blocks } } };
  expect(scenesUsing(next, "itm_new")).toEqual(new Map([[id, "Shows"]]));
  expect(findUses(next, "itm_new").map((use) => use.id)).toEqual([id]);
  expect(findUses(next, "itm_not")).toEqual([]);
});

test("a copy of a scene shares no IDs, and is about itself", () => {
  for (const sample of Object.values(samples)) {
    const project = readProject(sample);
    for (const [id, scene] of Object.entries(project.scenes)) {
      const next = structuredClone(project);
      const copy = duplicateScene(next, id, scene);
      expect(next.scenes[id]).toEqual(project.scenes[id]);
      const own = /"((?:blk|opt|brn|out)_[^"]+)"/g;
      const ids = [...JSON.stringify(next.scenes).matchAll(/"id":"([^"]+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size).toBe(ids.length);
      const said = JSON.stringify(next.scenes[copy]);
      expect(said).not.toContain(`"${id}"`);
      // Nothing but the IDs and the name is different.
      const blank = (text: string) =>
        text.replace(own, '"x"').replaceAll(`"${copy}"`, `"${id}"`).replace(/^\{"name":"[^"]*"/, "");
      expect(blank(said)).toBe(blank(JSON.stringify(scene)));
      expect(next.layout.scenes[copy]).toBeDefined();
    }
  }
});

test("copies of a copy get names of their own", () => {
  const project = structuredClone(readProject(samples.linear));
  const [id, scene] = Object.entries(project.scenes)[0]!;
  const names = [1, 2, 3].map(() => project.scenes[duplicateScene(project, id, scene)]!.name);
  expect(names).toEqual([`${scene.name} copy`, `${scene.name} copy 2`, `${scene.name} copy 3`]);
});
