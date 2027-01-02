import { expect, test } from "vitest";
import { countCut, spreadsheetParts, spreadsheetRows } from "../script/spreadsheet";
import type { Block, Project } from "../story/model";
import { readProject, samples } from "../test/samples";
import { load, look } from "./load";
import { languages } from "./languages";
import { readTables } from "./table";
import { countStates, forPlayers, originals, stateOf } from "./texts";

const every = readProject(samples["every feature"]);
const bytes = (text: string) => new TextEncoder().encode(text);

/** Puts files together as the desktop app does, or packed as Excel does. */
async function zip(parts: { name: string; text: string }[], isPacked = false): Promise<Uint8Array> {
  const blobs: Uint8Array[] = [];
  const list: Uint8Array[] = [];
  let at = 0;
  const numbers = (...all: [value: number, size: 2 | 4][]) => {
    const view = new DataView(new ArrayBuffer(all.reduce((sum, [, size]) => sum + size, 0)));
    let to = 0;
    for (const [value, size] of all) {
      if (size === 2) view.setUint16(to, value, true);
      else view.setUint32(to, value, true);
      to += size;
    }
    return new Uint8Array(view.buffer);
  };
  for (const { name, text } of parts) {
    let data = bytes(text);
    const size = data.length;
    if (isPacked) {
      const packed = new Response(data).body!.pipeThrough(new CompressionStream("deflate-raw"));
      data = new Uint8Array(await new Response(packed).arrayBuffer());
    }
    const title = bytes(name);
    const about: [number, 2 | 4][] = [
      [20, 2], [0, 2], [isPacked ? 8 : 0, 2], [0, 4], [0, 4], [data.length, 4], [size, 4], [title.length, 2], [0, 2],
    ];
    const head = numbers([0x04034b50, 4], ...about);
    list.push(numbers([0x02014b50, 4], [20, 2], ...about, [0, 2], [0, 4], [0, 4], [at, 4]), title);
    blobs.push(head, title, data);
    at += head.length + title.length + data.length;
  }
  const size = list.reduce((sum, { length }) => sum + length, 0);
  const end = numbers([0x06054b50, 4], [0, 4], [parts.length, 2], [parts.length, 2], [size, 4], [at, 4], [3, 2]);
  return new Uint8Array(await new Blob([...blobs, ...list, end, bytes("end")] as BlobPart[]).arrayBuffer());
}

const say = (id: string, text: string): Block => ({ type: "dialogue", id, speaker: "narrator", text });

/** A story with one scene, some gold and some luck. */
function story(blocks: Block[], change: Partial<Project> = {}): Project {
  const world = {
    chapters: [], quests: [], npcs: [], factions: [], areas: [], flags: [], rules: [], wordings: [], answers: [], tags: [],
    items: [{ id: "itm_gold", name: "Gold", max: 9 }],
    stats: [{ id: "stt_luck", name: "Luck", min: 0, start: 0, max: 9 }],
  };
  return {
    settings: { format: 7, name: "Mill" },
    world,
    scenes: { scn_a: { name: "Yard", blocks } },
    layout: { scenes: {} },
    ...change,
  };
}

/** Exports for a translator, lets them work, and loads what comes back into a story. */
function back(before: Project, work: (row: string[], text: string) => string | undefined, after = before) {
  const rows = spreadsheetRows(before, "fr").map((row, index) => {
    const done = index > 0 ? work(row, row[7]!) : undefined;
    return done === undefined ? row : row.with(8, done);
  });
  const returned = look([rows], "fr");
  expect(returned.column).toBe(8);
  return load(after, returned, returned.column!);
}

test("everything that players read is there once, and nothing else", () => {
  const all = originals(every);
  const keys = all.map(({ key }) => key);
  expect(new Set(keys).size).toBe(keys.length);
  for (const key of ["name", "playerName", "npc_mara", "blk_3", "opt_dive", "emotion:wary", "picture:cover", "page:end"]) {
    expect(keys).toContain(key);
  }
  // The name of a scene that is only led to would give things away.
  expect(keys.filter((key) => key.startsWith("scn_"))).toEqual(
    Object.keys(every.scenes).filter((id) => every.scenes[id]!.open),
  );
  expect(all.some(({ text }) => text.includes("Lost at sea"))).toBe(false);
  // Nothing in these needs translating.
  // What readers need for notes is only there when they can write some.
  const withNotes = (notes?: boolean) =>
    originals({ ...every, settings: { ...every.settings, page: { notes } } }).map(({ key }) => key);
  expect(withNotes(true)).toContain("page:saveNotes");
  expect(withNotes()).not.toContain("page:saveNotes");

  // So are the words about time limits.
  expect(keys).toContain("page:limitsOff");
  expect(originals(story([say("blk_a", "Hello")])).map(({ key }) => key)).not.toContain("page:limitsOff");

  // Answers are translated like options, and the one for the rest has no words.
  expect(all.find(({ key }) => key === "opt_lantern")!.text).toBe("lantern, a lantern");
  expect(keys).toContain("page:giveAnswer");
  expect(keys).not.toContain("opt_wrong");

  const signs = originals(story([say("blk_a", "…"), say("blk_b", "{itm_gold}!"), say("blk_c", "おはよう")]));
  expect(signs.map(({ key }) => key).filter((key) => key.startsWith("blk"))).toEqual(["blk_c"]);
});

test("says what a translation still needs", () => {
  const of = (key: string) => {
    const original = originals(every).find((each) => each.key === key)!;
    return stateOf(original, every.translations!.fr!.texts[key]);
  };
  expect([of("blk_1"), of("blk_3"), of("npc_mara")]).toEqual(["done", "changed", "missing"]);
  const gold = originals(story([say("blk_a", "{itm_gold} gold")]))[0]!;
  expect(stateOf(gold, { from: gold.text, to: "{itm_gold} or" })).toBe("done");
  expect(stateOf(gold, { from: gold.text, to: "{Or} or" })).toBe("values");
  expect(stateOf(gold, { from: gold.text, to: "de l’or" })).toBe("values");
  expect(countStates(every, "fr")).toMatchObject({ changed: 1, values: 0, done: 3 });
});

test("players are not sent what is no longer in the story", () => {
  const texts = { blk_a: { from: "A", to: "Un" }, blk_gone: { from: "Secret", to: "Secret" } };
  const project = story([say("blk_a", "A")], { translations: { fr: { texts } } });
  expect(forPlayers(project).translations).toEqual({ fr: { texts: { blk_a: texts.blk_a } } });
  expect(forPlayers(story([]))).not.toHaveProperty("translations");
});

test("a translator gets what is done, what is not, and why", () => {
  const rows = spreadsheetRows(every, "fr");
  expect(rows[0]!.slice(7)).toEqual(["Text", "French (fr)", "To do", "Text with IDs"]);
  const row = (id: string) => rows.find((row) => row[0] === id)!.slice(7);
  expect(row("blk_1")).toEqual([
    "Gulls. Salt. A bell, somewhere under the water.",
    "Des mouettes. Du sel. Une cloche, quelque part sous l’eau.", "", "",
  ]);
  expect(row("blk_3").slice(1, 3)).toEqual(["Ne la sonne *pas*. {Rope} cordes.", "The text changed"]);
  expect(row("npc_mara")).toEqual(["Mara", "", "New", ""]);
});

test("every sample comes back as it was translated", async () => {
  for (const sample of Object.values(samples)) {
    const project = readProject(sample);
    for (const isPacked of [false, true]) {
      const file = await zip(spreadsheetParts(project, "fr"), isPacked);
      const [rows] = await readTables(file);
      expect(rows!.map((row) => row.slice(0, 9))).toEqual(spreadsheetRows(project, "fr").map((row) => row.slice(0, 9)));
    }
    const { texts, gone } = back(project, (_, text) => `«${text}»`);
    expect(gone).toBe(0);
    const translated = { ...project, translations: { fr: { texts } } };
    expect(countStates(translated, "fr")).toEqual({ missing: 0, changed: 0, values: 0, done: originals(project).length });
  }
});

test("a text that changed meanwhile is pointed out", () => {
  const before = story([say("blk_a", "Ten {itm_gold}"), say("blk_b", "Stay"), say("blk_c", "Gone"), say("blk_d", "Later")]);
  const after = story([say("blk_a", "Six {itm_gold}"), say("blk_b", "Stay")]);
  const work: Record<string, string> = { blk_a: "Dix {Gold}", blk_b: " Reste\r\n", blk_c: "Parti", blk_d: " " };
  const { texts, gone } = back(before, ([id]) => work[id!]?.replace("\r", ""), after);
  expect(texts).toEqual({
    blk_a: { from: "Ten {itm_gold}", to: "Dix {itm_gold}" },
    blk_b: { from: "Stay", to: "Reste" },
  });
  expect(gone).toBe(1);
});

test("finds the values again, whatever became of their names", () => {
  const before = story([say("blk_a", "Has {itm_gold}, {stt_luck}, {player}"), say("blk_b", "{itm_gold} left"), say("blk_c", "No \\{braces}")]);
  const to = (text: string, after = before) => back(before, ([id]) => (id === "blk_a" ? text : undefined), after).texts.blk_a!.to;
  expect(to("{player} {luck} {gold}")).toBe("{player} {stt_luck} {itm_gold}");
  // A name that was translated as well can only be one of them, or is left for the author.
  expect(to("{player} {Luck} {Or}")).toBe("{player} {stt_luck} {itm_gold}");
  expect(to("{player} {Chance} {Or}")).toBe("{player} {Chance} {Or}");
  expect(to("{player} {Luck}")).toBe("{player} {stt_luck}");

  const renamed = { ...before, world: { ...before.world, items: [{ id: "itm_gold", name: "Coins", max: 9 }] } };
  const { texts } = back(before, ([id]) => (id === "blk_b" ? "reste {Gold}" : undefined), renamed);
  expect(texts.blk_b).toEqual({ from: "{itm_gold} left", to: "reste {itm_gold}" });
  expect(back(before, ([id]) => (id === "blk_c" ? "Pas d’\\{accolades}" : undefined)).texts.blk_c!.to).toBe("Pas d’\\{accolades}");
});

test("takes a spreadsheet that the translator laid out", () => {
  const project = story([say("blk_a", "Yes"), say("blk_b", "No")]);
  const own = [["The Mill, for Ana"], ["Text", "", "Notes", "Traduction", " id "], ["Yes", "", "", "Oui", "blk_a"], ["Nope", "", "", "Non", "blk_b"]];
  const returned = look([[["Other sheet"]], own], "fr");
  expect(returned.column).toBeUndefined();
  expect(returned.columns.map(({ name }) => name)).toEqual(["Text", "Notes", "Traduction"]);
  expect(load(project, returned, 3).texts).toEqual({ blk_a: { from: "Yes", to: "Oui" }, blk_b: { from: "Nope", to: "Non" } });

  // Typed over the original, where what is left in place is not a translation.
  const over = look([[["ID", "Text"], ["blk_a", "Oui"], ["blk_b", "No"]]], "fr");
  expect(load(project, over, 1).texts).toEqual({ blk_a: { from: "Yes", to: "Oui" } });

  expect(look([spreadsheetRows(project, "de")], "fr").other).toBe("de");
  expect(look([spreadsheetRows(project, "pt-BR")], "pt").other).toBe("pt-BR");
  expect(() => look([[["Name"], ["x"]]], "fr")).toThrow("no column called ID");
});

test("reads text files from anywhere", async () => {
  const read = async (file: Uint8Array) => (await readTables(file))[0];
  const expected = [["ID", "Text"], ["blk_a", 'Say "é", then;\nstop'], ["blk_b", ""]];
  expect(await read(bytes('\ufeffID,Text\r\nblk_a,"Say ""é"", then;\r\nstop"\r\nblk_b,\r\n'))).toEqual(expected);
  expect(await read(bytes('ID;Text\nblk_a;"Say ""é"", then;\nstop"\nblk_b;'))).toEqual(expected);
  expect(await read(Uint8Array.from([..."ID\tText\na\t\xe9"].map((c) => c.charCodeAt(0))))).toEqual([["ID", "Text"], ["a", "é"]]);
  const wide = new Uint16Array([0xfeff, ..."ID\tText\na\té"].map((c) => (typeof c === "string" ? c.charCodeAt(0) : c)));
  expect(await read(new Uint8Array(wide.buffer))).toEqual([["ID", "Text"], ["a", "é"]]);
});

test("reads cells however a program writes them", async () => {
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const file = (sheet: string) =>
    zip([
      { name: "xl/workbook.xml", text: `<x:workbook xmlns:x="${main}" xmlns:r="urn:r"><x:sheets><x:sheet name="S" sheetId="4" r:id="rId9"/></x:sheets></x:workbook>` },
      { name: "xl/_rels/workbook.xml.rels", text: `<Relationships xmlns="urn:p"><Relationship Id="rId9" Target="/xl/worksheets/s.xml"/></Relationships>` },
      { name: "xl/sharedStrings.xml", text: `<sst xmlns="${main}"><si><t>One</t></si><si><r><t>Two </t></r><r><rPr><b/></rPr><t>bold</t></r><rPh sb="0" eb="1"><t>no</t></rPh></si></sst>` },
      { name: "xl/worksheets/s.xml", text: `<worksheet xmlns="${main}"><sheetData>${sheet}</sheetData></worksheet>` },
    ], true);
  const cells = '<row r="1"><c r="B1" t="s"><v>1</v></c><c r="AA1"><v>12</v></c></row><row r="3"><c t="s"><v>0</v></c><c t="str"><f>A1</f><v>a_x000D_</v></c><c t="e"><v>#REF!</v></c><c t="inlineStr"><is><t>_x005F_x0041_</t></is></c></row>';
  const [rows] = await readTables(await file(cells));
  expect(rows![0]!.slice(0, 2)).toEqual(["", "Two bold"]);
  expect(rows![0]![26]).toBe("12");
  expect(rows![1]).toEqual(["One", "a_x000D_", "", "_x0041_"]);
});

test("a cell far to the right does not make a row that long", async () => {
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const cells = '<row r="1"><c r="A1"><v>1</v></c><c r="XFD1" s="3"/></row><row r="2"><c r="A2"><v>2</v></c><c r="ZZZZZ2"><v>3</v></c></row>';
  const file = zip([
    { name: "xl/workbook.xml", text: `<workbook xmlns="${main}" xmlns:r="urn:r"><sheets><sheet name="S" sheetId="1" r:id="a"/></sheets></workbook>` },
    { name: "xl/_rels/workbook.xml.rels", text: `<Relationships xmlns="urn:p"><Relationship Id="a" Target="worksheets/s.xml"/></Relationships>` },
    { name: "xl/worksheets/s.xml", text: `<worksheet xmlns="${main}"><sheetData>${cells}</sheetData></worksheet>` },
  ], true);
  expect(await readTables(await file)).toEqual([[["1"], ["2"]]]);
});

test("says so when a file is something else", async () => {
  for (const file of [bytes("PK\u0003\u0004 nothing"), new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), new Uint8Array([1, 0, 2, 0])]) {
    await expect(readTables(file)).rejects.toThrow("not a spreadsheet that Continuit can read");
  }
  await expect(readTables(await zip([{ name: "word/document.xml", text: "<a/>" }]))).rejects.toThrow("not a spreadsheet");
});

test("every language has a name, and a code that the project can hold", () => {
  for (const [code, name] of languages) {
    expect(name, code).not.toBe(code);
    expect(code).toMatch(/^(?!aux|con|nul|prn)[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?$/);
  }
  expect(new Set(languages.map(([, name]) => name)).size).toBe(languages.length);
});

test("a text that is too long for a cell is not taken for the whole one", () => {
  const long = "Rain. ".repeat(6000);
  // The end would be half of a sign.
  const signs = "😀".repeat(20_000).replace("😀", "a");
  const before = story([say("blk_a", long), say("blk_b", signs), say("blk_c", "Hi")]);
  before.translations = { fr: { texts: { blk_b: { from: signs, to: signs } } } };
  const rows = spreadsheetRows(before, "fr");
  expect(Math.max(...rows.flat().map((cell) => cell.length))).toBe(32_767);
  expect(rows.flat().every((cell) => !/\p{Surrogate}/u.test(cell))).toBe(true);
  expect(countCut(before)).toBe(2);
  expect(countCut(before, "fr")).toBe(2);
  expect(countCut(story([say("blk_c", "Hi")]))).toBe(0);

  // The translation of a long text can be short, and is of the text as it is.
  const { texts, cut } = back(before, (_, text) => (text === "Hi" ? "Salut" : text.startsWith("Rain") ? "Pluie" : undefined));
  expect(texts).toEqual({ blk_a: { from: long, to: "Pluie" }, blk_c: { from: "Hi", to: "Salut" } });
  expect(cut).toBe(1);
});
