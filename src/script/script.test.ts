import { expect, test } from "vitest";
import type { Project } from "../story/model";
import { readProject, samples } from "../test/samples";
import { documentParts } from "./document";
import { script, xml } from "./script";
import { spreadsheetParts, spreadsheetRows } from "./spreadsheet";

const every = readProject(samples["every feature"]);

function textOf(name: string, parts: { name: string; text: string }[]): Document {
  const parsed = new DOMParser().parseFromString(parts.find((p) => p.name === name)!.text, "application/xml");
  expect(parsed.querySelector("parsererror")).toBeNull();
  return parsed;
}

const paragraphs = (project: Project) =>
  [...textOf("word/document.xml", documentParts(project)).getElementsByTagName("w:p")].map((p) => p.textContent);

test("every part of the files is sound", () => {
  for (const sample of Object.values(samples)) {
    const project = readProject(sample);
    for (const parts of [documentParts(project), spreadsheetParts(project)]) {
      const names = parts.map((part) => part.name);
      for (const name of names) textOf(name, parts);
      // Everything that is listed is there, and nothing else is.
      const types = textOf("[Content_Types].xml", parts);
      const listed = [...types.getElementsByTagName("Override")].map((o) => o.getAttribute("PartName")!.slice(1));
      expect(names.filter((n) => !n.endsWith(".rels") && n !== "[Content_Types].xml").sort()).toEqual(listed.sort());
    }
    // Every link leads to a scene that is in the document.
    const { text } = documentParts(project).find((part) => part.name === "word/document.xml")!;
    const marks = new Set([...text.matchAll(/w:name="(scene\d+)"/g)].map((m) => m[1]));
    for (const [, anchor] of text.matchAll(/w:anchor="([^"]+)"/g)) expect(marks).toContain(anchor);
  }
});

test("has each scene and text once, in the order of the story", () => {
  for (const sample of Object.values(samples)) {
    const project = readProject(sample);
    const scenes = script(project).flatMap((part) => part.scenes);
    expect(scenes.map((s) => s.id).sort()).toEqual(
      [...Object.keys(project.scenes), ...project.world.wordings.map((w) => w.id)].sort(),
    );
    const written = Object.values(project.scenes)
      .flatMap((s) => s.blocks)
      .flatMap((b) =>
        b.type === "dialogue" ? [[b.id, b.text]] : b.type === "choice" ? [[b.id, b.prompt], ...b.options.map((o) => [o.id, o.text])] : [],
      )
      .concat(project.world.wordings.flatMap((w) => [...(w.cases ?? []), w].map((one) => [one.id, one.text])))
      .filter(([, text]) => text);
    const ids = spreadsheetRows(project).slice(1).map((row) => row[0]);
    expect(ids.sort()).toEqual(written.map(([id]) => id).sort());
  }
  const linear = script(readProject(samples.linear)).flatMap((part) => part.scenes.map((s) => s.name));
  expect(linear[0]).toBe("Platform nine");
});

test("the document reads like a script", () => {
  const text = paragraphs(every);
  expect(text.slice(-10)).toEqual([
    "The weather",
    "If Storm is coming off  flat water",
    expect.stringMatching(/^If Divers' guild .*  waves, and \{Divers' guild\} friends$/),
    "Otherwise  waves",
    "Nothing yet",
    "Otherwise  Nothing",
    "What gulls do",
    "At random  cry",
    "At random  wheel over you",
    "At random  Nothing",
  ]);
  expect(text[0]).toBe("The Drowned Bell");
  expect(text).toContain("Mara (wary)  Only if not (Met Mara on)");
  expect(text).toContain("Do not ring it, {player}. {Rope} ropes, {Divers' guild} friends, day {day}.");
  expect(text.find((line) => line?.includes("30% chance"))).toMatch(/^If Met Mara on: 30% chance: .*Met Mara.*goes on/);
  expect(text.find((line) => line?.includes(": visit"))).toMatch(/^If .*Met Mara.*: visit.*An echo/);
  expect(text).toContain("After 8 seconds, this is picked: Something else");
  expect(text.find((line) => line?.startsWith("→ returns"))).toBe("→ returns from the visit");
  expect(text.join("\n")).not.toContain("Hub for the first chapter");
  const { text: raw } = documentParts(every).find((part) => part.name === "word/document.xml")!;
  expect(raw).toContain('<w:rPr><w:i/></w:rPr><w:t xml:space="preserve">not</w:t>');
  // Two lines in one text stay two lines.
  expect(raw).toContain('You said &quot;never again&quot;.</w:t><w:br/><w:t xml:space="preserve">Yet here');
});

test("the spreadsheet has a row for every text", () => {
  const rows = spreadsheetRows(every);
  expect(rows[0]).toEqual(["ID", "Part", "Scene", "Type", "Speaker", "Emotion", "Only if", "Text", "Text with IDs", "Check"]);
  expect(rows.find((row) => row[0] === "blk_3")).toEqual([
    "blk_3", expect.any(String), "Harbour at dawn", "Line", expect.any(String), "", "",
    "Do *not* ring it, {player}. {Rope} ropes, {Divers' guild} friends, day {day}.",
    "Do *not* ring it, {player}. {itm_rope} ropes, {fac_divers} friends, day {day}.",
    expect.stringMatching(/^[0-9a-z]+$/),
  ]);
  expect(rows.find((row) => row[0] === "opt_lantern")!.slice(3, 8)).toEqual(["Answers", "", "", "", "lantern, a lantern"]);
  expect(rows.find((row) => row[0] === "opt_dive")!.slice(3, 8)).toEqual(["Option", "", "", "Vault key ≥ 1", "Dive"]);
  // Without values there is nothing to put back.
  expect(spreadsheetRows(readProject(samples.linear))[0]!.slice(7)).toEqual(["Text", "Check"]);
  // A translation says by itself what it is from.
  expect(spreadsheetRows(every, "fr")[0]).not.toContain("Check");
  // Nobody has to look at it.
  const columns = [...textOf("xl/worksheets/sheet1.xml", spreadsheetParts(every)).querySelectorAll("col")];
  expect(columns.map((column) => column.getAttribute("hidden"))).toEqual([...Array(9).fill(null), "1"]);
});

test("any text can go in", () => {
  const odd = "=1+1 <b>&\"\u0000\u000b\ud800 ]]> \t\u202e\n- 😀";
  const blocks = [{ type: "dialogue" as const, id: "blk_x", speaker: "narrator" as const, text: odd }];
  const project = { ...every, scenes: { scn_x: { name: odd, blocks } } };
  const cell = textOf("xl/worksheets/sheet1.xml", spreadsheetParts(project)).querySelector('c[r="H2"]')!;
  expect(cell.getAttribute("t")).toBe("inlineStr");
  expect(cell.textContent).toBe("=1+1 <b>&\"\ufffd ]]> \t\u202e\n- 😀");
  textOf("word/document.xml", documentParts(project));
  expect(xml("a\u0007<")).toBe("a&lt;");
});

test("a scene in a chapter is listed there", () => {
  const world = { ...every.world, chapters: [{ id: "cha_x", name: "Arrival" }], quests: [], wordings: [] };
  const scenes = { scn_x: { name: "In it", chapter: "cha_x", blocks: [] }, scn_y: { name: "Not in it", blocks: [] } };
  const parts = script({ ...every, world, scenes } as unknown as typeof every);
  expect(parts.map(({ title, scenes }) => [title, scenes.map(({ name }) => name)])).toEqual([
    ["Arrival", ["In it"]],
    ["Other scenes", ["Not in it"]],
  ]);
});

test("scenes go under their chapters and side quests, or stand alone", () => {
  expect(script(every).map((part) => part.title)).toContain("Other scenes");
  // The side quests come after the story that they are beside.
  const hub = script(readProject(samples.hub));
  expect(hub.map((part) => part.title)).toEqual([
    "Main story",
    "Side quest: Oil for the lanterns",
    "Side quest: The missing verse",
    "Side quest: The highest kite",
  ]);
  expect(hub[0]!.scenes[0]!.name).toBe("Festival eve");

  const world = { ...every.world, chapters: [], quests: [], wordings: [] };
  const scenes = { scn_x: { name: "Only", blocks: [] } };
  expect(script({ ...every, world, scenes }).map((part) => part.title)).toEqual([null]);
});

test("stars in a name are no styles", () => {
  const world = { ...every.world, items: [{ id: "itm_x", name: "The *old* **rope", max: 1 }], npcs: [{ id: "npc_x", name: "*Mo*" }], wordings: [] };
  const text = "{itm_x} and *{itm_x}* and {itm_x}";
  const blocks = [{ type: "dialogue" as const, id: "blk_x", speaker: { npc: "npc_x" }, emotion: "*sad*", text }];
  const project = { ...every, world, scenes: { scn_x: { name: "*Only*", blocks } } };
  const found = paragraphs(project);
  expect(found).toContain("{The *old* **rope} and {The *old* **rope} and {The *old* **rope}");
  expect(found).toContain("*Mo* (*sad*)");
  const { text: raw } = documentParts(project).find((part) => part.name === "word/document.xml")!;
  const inItalics = [...raw.matchAll(/<w:i\/><\/w:rPr><w:t xml:space="preserve">([^<]*)/g)].map((m) => m[1]);
  expect(inItalics).toEqual([" (*sad*)", "{The *old* **rope}"]);
});
