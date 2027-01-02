import { expect, test } from "vitest";
import type { Project } from "../story/model";
import { replace } from "../story/replace";
import { readProject, samples } from "../test/samples";
import { look } from "../translate/load";
import { findChanges } from "./changes";
import { spreadsheetRows } from "./spreadsheet";

const every = readProject(samples["every feature"]);

/** What the file says for each ID, in the column with the text. */
function edited(project: Project, texts: Record<string, string>): string[][] {
  const rows = spreadsheetRows(project);
  const column = rows[0]!.indexOf("Text");
  return rows.map((row) => row.map((cell, c) => (c === column ? (texts[row[0]!] ?? cell) : cell)));
}

const find = (project: Project, rows: string[][]) => findChanges(project, look([rows], ""));

/** The project with everything from the file in it. */
function loaded(project: Project, rows: string[][]): Project {
  const next = structuredClone(project);
  replace(next, find(project, rows).changes.map(({ match }) => match));
  return next;
}

test("a file that nobody changed changes nothing", () => {
  for (const sample of Object.values(samples)) {
    const project = readProject(sample);
    expect(find(project, spreadsheetRows(project))).toEqual({ changes: [], gone: 0, empty: 0, cut: 0, knowsBefore: true });
  }
});

test("lines, questions, options and wordings come back, with their values", () => {
  const wording = every.world.wordings.find((one) => one.cases?.length)!;
  const words = wording.cases![0]!.id;
  const rows = edited(every, {
    blk_3: "Never ring it, {Player}! Day {day}: {divers' guild} friends, {Rope} ropes.",
    blk_5: "Where now?",
    opt_dive: "Dive in",
    [words]: "something else",
  });
  const { changes } = find(every, rows);
  expect(changes).toHaveLength(4);
  expect(changes.every(({ isBoth, hasOtherValues }) => !isBoth && !hasOtherValues)).toBe(true);
  const next = loaded(every, rows);
  const { blocks } = next.scenes["scn_harbour"]!;
  expect(blocks.find(({ id }) => id === "blk_3")).toMatchObject({
    text: "Never ring it, {player}! Day {day}: {fac_divers} friends, {itm_rope} ropes.",
  });
  expect(blocks.find(({ id }) => id === "blk_5")).toMatchObject({ prompt: "Where now?" });
  expect(JSON.stringify(blocks)).toContain('"text":"Dive in"');
  expect(next.world.wordings.find(({ id }) => id === wording.id)!.cases![0]!.text).toBe("something else");
});

test("what the author wrote since is never put back to what it was", () => {
  const rows = edited(every, { blk_1: "From the file." });
  const since = structuredClone(every);
  const write = (id: string, text: string) => {
    const block = since.scenes["scn_harbour"]!.blocks.find((block) => block.id === id)!;
    if (block.type === "dialogue") block.text = text;
  };
  write("blk_2", "Written since.");
  expect(find(since, rows).changes.map(({ key, isBoth }) => [key, isBoth])).toEqual([["blk_1", false]]);
  write("blk_1", "Written since as well.");
  expect(find(since, rows).changes.map(({ key, isBoth }) => [key, isBoth])).toEqual([["blk_1", true]]);
  // Both wrote the same.
  write("blk_1", "From the file.");
  expect(find(since, rows).changes).toEqual([]);
});

test("a value that was renamed since is still the same one", () => {
  const rows = edited(every, { blk_3: "Keep {Rope} ropes, {player}, {Divers' guild}, {day}." });
  const since = structuredClone(every);
  since.world.items.find(({ id }) => id === "itm_rope")!.name = "Cord";
  const [change] = find(since, rows).changes;
  expect(change!.to).toBe("Keep {itm_rope} ropes, {player}, {fac_divers}, {day}.");
  expect(find(every, edited(every, { blk_3: "No values." })).changes[0]!.hasOtherValues).toBe(true);
});

test("a file without the check lists all that is not the same", () => {
  const rows = edited(every, { blk_1: "From the file." }).map((row) => row.slice(0, -1));
  const since = structuredClone(every);
  const block = since.scenes["scn_harbour"]!.blocks.find(({ id }) => id === "blk_2")!;
  if (block.type === "dialogue") block.text = "Written since.";
  const found = find(since, rows);
  expect(found.knowsBefore).toBe(false);
  expect(found.changes.map(({ key }) => key)).toEqual(["blk_1", "blk_2"]);
});

test("says what could not be used", () => {
  const rows = edited(every, { blk_1: " ", blk_2: "x".repeat(32_767), blk_3: "For a line that is gone." });
  const since = structuredClone(every);
  const scene = since.scenes["scn_harbour"]!;
  scene.blocks = scene.blocks.filter(({ id }) => id !== "blk_3");
  expect(find(since, rows)).toMatchObject({ changes: [], gone: 1, empty: 1, cut: 1 });
  expect(() => findChanges(every, look([[["ID", "French (fr)"], ["blk_1", "Oui"]]], ""))).toThrow(/French/);
  expect(() => findChanges(every, look([[["ID", "Name"], ["blk_1", "x"]]], ""))).toThrow(/column called Text/);
});
