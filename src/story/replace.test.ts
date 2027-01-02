import { expect, test } from "vitest";
import { readProject, samples } from "../test/samples";
import type { Project } from "./model";
import { places, replace, search, type Wanted } from "./replace";

const plain: Wanted = { find: "", with: "", matchCase: false, wholeWords: false, part: "all" };

function story(...lines: string[]): Project {
  return {
    settings: { format: 7, name: "The harbour", start: "scn_a", playerName: "Harbour" },
    world: {
      chapters: [], factions: [], stats: [], flags: [], rules: [], wordings: [], answers: [], tags: [], npcs: [{ id: "npc_m", name: "Mara", notes: "Harbour master", details: [{ name: "Home", text: "By the harbour" }] }],
      quests: [{ id: "qst_a", name: "Q", stages: [{ id: "stg_a", name: "To the harbour" }] }],
      items: [{ id: "itm_coins", name: "Coins", max: 9 }, { id: "itm_gold", name: "Gold", max: 9 }],
      areas: [{ id: "are_a", name: "Harbour", unlocked: true }],
    },
    scenes: {
      scn_a: {
        name: "Harbour", notes: "the harbour",
        blocks: [
          ...lines.map((text, i) => ({ type: "dialogue" as const, id: `blk_${i}`, speaker: "narrator" as const, text })),
          { type: "choice", id: "blk_c", prompt: "Harbour?", options: [{ id: "opt_a", text: "harbour" }] },
        ],
      },
    },
    layout: { scenes: { scn_a: { x: 0, y: 0 } } },
  };
}

/** What the lines become. */
function lines(wanted: Partial<Wanted>, ...texts: string[]): string[] {
  const project = story(...texts);
  replace(project, search(places(project), { ...plain, part: "script", ...wanted }, project.world));
  return project.scenes.scn_a!.blocks.flatMap((block) => (block.type === "dialogue" ? [block.text] : []));
}

test("replaces everywhere, and keeps to one part when asked", () => {
  const project = story("At the harbour.");
  const found = search(places(project), { ...plain, find: "harbour", with: "quay" }, project.world);
  expect(found.map(({ place: { title, type } }) => `${title}: ${type}`)).toEqual([
    "Harbour: Scene", "Harbour: Narrator", "Harbour: Question", "Harbour: Option", "Harbour: Notes",
    "Q: Stage", "Mara: Notes", "Mara: Home", "Harbour: Area", "Project settings: Name", "Project settings: Player’s name",
  ]);
  const count = (part: Wanted["part"]) => search(places(project), { ...plain, find: "harbour", part }, project.world).length;
  expect([count("script"), count("names"), count("notes")]).toEqual([3, 5, 3]);
  replace(project, found);
  expect(JSON.stringify(project)).not.toMatch(/harbour/i);
  expect([project.scenes.scn_a!.name, project.settings.name]).toEqual(["Quay", "The quay"]);
});

test("finds the names of details", () => {
  const project = story();
  project.scenes.scn_a!.details = [{ name: "Home", text: "" }];
  const found = search(places(project), { ...plain, find: "home", with: "house" }, project.world);
  expect(found.map(({ place: { title, type, part } }) => [title, type, part])).toEqual([
    ["Harbour", "Name of a detail", "notes"],
    ["Mara", "Name of a detail", "notes"],
  ]);
  replace(project, found);
  expect(project.scenes.scn_a!.details).toEqual([{ name: "House", text: "" }]);
  expect(project.world.npcs[0]!.details).toEqual([{ name: "House", text: "By the harbour" }]);
});

test("follows capitals unless the author chose them", () => {
  const texts = ["Harbour, harbour, HARBOUR"];
  expect(lines({ find: "harbour", with: "quay" }, ...texts)).toEqual(["Quay, quay, QUAY"]);
  expect(lines({ find: "harbour", with: "Port Ash" }, ...texts)).toEqual(["Port Ash, Port Ash, Port Ash"]);
  expect(lines({ find: "harbour", with: "quay", matchCase: true }, ...texts)).toEqual(["Harbour, quay, HARBOUR"]);
  expect(lines({ find: "a", with: "the" }, "A dog")).toEqual(["The dog"]);
});

test("finds whole words in any script, and signs as they are", () => {
  expect(lines({ find: "art", with: "x", wholeWords: true }, "art party, art. arté art_")).toEqual(["x party, x. arté art_"]);
  expect(lines({ find: "...", with: "…", wholeWords: true }, "Well... no")).toEqual(["Well… no"]);
  expect(lines({ find: "мир", with: "дом", wholeWords: true }, "Мир и мирный мир")).toEqual(["Дом и мирный дом"]);
  expect(lines({ find: "a.c", with: "$&$1" }, "abc a.c")).toEqual(["abc $&$1"]);
  expect(lines({ find: "  ", with: " " }, "One.  Two.   Three")).toEqual(["One. Two.  Three"]);
  for (const sign of "\\^$.*+?()[]|/-#&'’🔔") expect(lines({ find: sign, with: "!" }, `a${sign}b`), sign).toEqual(["a!b"]);
  expect(lines({ find: "", with: "x" }, "abc")).toEqual(["abc"]);
});

test("leaves values alone, unless they are what is looked for", () => {
  const text = "Coins: {itm_coins} coins, {player}, \\{coins}";
  expect(lines({ find: "coins", with: "shells" }, text)).toEqual(["Shells: {itm_coins} shells, {player}, \\{shells}"]);
  expect(lines({ find: "itm", with: "x" }, text)).toEqual([text]);
  // As the author sees them.
  expect(lines({ find: "{Coins} coins", with: "{gold} Gold" }, text)).toEqual(["Coins: {itm_gold} Gold, {player}, \\{coins}"]);
  expect(lines({ find: "a", with: "{gold}" }, "a")).toEqual(["{itm_gold}"]);
});

test("leaves out what has nothing left in it", () => {
  const project = story();
  Object.assign(project.scenes.scn_a!.blocks[0]!, { prompt: "Harbour" });
  replace(project, search(places(project), { ...plain, find: "harbour" }, project.world));
  expect(project.settings).toEqual({ format: 7, name: "The ", start: "scn_a" });
  expect(project.scenes.scn_a!.blocks[0]).toEqual({ type: "choice", id: "blk_c", options: [{ id: "opt_a", text: "" }] });
});

test("knows every text in a story that has everything", () => {
  const project = readProject(samples.hub);
  const all = places(project);
  expect(new Set(all.map(({ path }) => path.join("/"))).size).toBe(all.length);
  for (const { path, text } of all) {
    expect(path.reduce<unknown>((on, field) => (on as Record<string, unknown>)[field], project)).toBe(text);
  }
  // Whatever an author can type is under one of these names.
  let typed = 0;
  JSON.stringify({ ...project, translations: {}, layout: {} }, (key, value: unknown) => {
    if (["name", "text", "prompt", "emotion", "notes", "playerName", "description"].includes(key) && value) typed++;
    return value;
  });
  expect(all.length).toBe(typed);
});
