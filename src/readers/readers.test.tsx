import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { editor } from "../editor/editor";
import type { Move } from "../simulator/model";
import type { Project } from "../story/model";
import { blank, desktop, show } from "../test/desktop";
import { languageName } from "../translate/languages";
import { forPlayers } from "../translate/texts";
import { merge, readSent } from "./load";
import { mostMoves, movesOf, pathOf } from "./path";

const story: Project = {
  ...blank,
  world: { ...blank.world, items: [{ id: "itm_gold", name: "Gold", max: 9 }] },
  scenes: {
    scn_first: {
      name: "Yard",
      blocks: [
        { type: "dialogue", id: "blk_a", speaker: "narrator", text: "You have {itm_gold} gold." },
        { type: "dialogue", id: "blk_b", speaker: "narrator", text: "Night falls." },
      ],
    },
  },
};

const sent = (notes: (object | null)[], more: object = {}) =>
  JSON.stringify({ continuitNotes: 1, story: "Mill", start: "scn_first", reader: "Ann", notes, ...more });
const late = { id: "not_late", scene: "scn_first", block: "blk_b", text: "Too sudden.", about: "Night falls.", path: [1] };
const gold = { id: "not_gold", scene: "scn_first", block: "blk_a", text: "Nice.", about: "You had gold.", language: "fr" };

const panel = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const load = (user: ReturnType<typeof userEvent.setup>, ...files: string[]) =>
  user.upload(
    panel().getByLabelText("Files from readers"),
    files.map((text, index) => new File([text], `${index}.json`)),
  );

test("a path says as much as the moves", () => {
  const moves: Move[] = [
    { type: "continue" },
    { type: "continue" },
    { type: "pick", option: "opt_a" },
    { type: "chance", outcome: "out_b" },
    { type: "enter", scene: "scn_c" },
    { type: "continue" },
  ];
  expect(pathOf(moves)).toEqual([2, "opt_a", "out_b", "scn_c", 1]);
  expect(movesOf(pathOf(moves))).toEqual(moves);
});

test("takes nothing from a file that is not as it should be", () => {
  for (const file of ["", "[]", "{}", "null", '{"continuitNotes":1}', "PK\u0003"]) {
    expect(() => readSent(file)).toThrow(/no notes in it/);
  }
  expect(() => readSent(sent([], { continuitNotes: 2 }))).toThrow(/newer version/);
  const { notes } = readSent(
    sent([
      late,
      null,
      { ...late, id: "../x" },
      { ...late, scene: "scn_A" },
      { ...late, text: "  " },
      { id: "not_odd", scene: "scn_x", block: 3, text: "Hm", path: [1, "opt_x", "../x"], language: "../", done: true, more: 1 },
    ]),
  );
  // Anything that the project could not be saved with is gone.
  expect(notes).toEqual([
    { ...late, reader: "Ann" },
    { id: "not_odd", reader: "Ann", scene: "scn_x", text: "Hm" },
  ]);
});

test("a second file only brings what is new", () => {
  const known = [{ ...late, done: true }, { ...gold, done: true }];
  const changed = { ...gold, text: "Very nice." };
  expect(merge(known, [late, changed])).toEqual({ notes: [known[0], changed], fresh: 1 });
});

test("loads notes, shows them with their scene, and plays to where they were written", async () => {
  const asked: unknown[] = [];
  desktop.play = (playthrough) => {
    asked.push(playthrough);
    return null;
  };
  show(story);
  const user = userEvent.setup({ applyAccept: false });
  await user.click(screen.getByTitle("Project settings"));
  await user.click(panel().getByRole("button", { name: /^Notes from readers/ }));
  await user.click(panel().getByRole("switch", { name: "Let readers leave notes" }));
  expect(editor.state.project!.settings.page).toEqual({ notes: true });

  const gone = { id: "not_gone", scene: "scn_gone", text: "Loved this." };
  await load(user, sent([late, gold, gone]), "nonsense");
  expect(await panel().findByText("3 notes loaded.")).toBeTruthy();
  expect(panel().getByRole("alert").textContent).toMatch(/^1\.json: This file has no notes/);
  const yard = within(panel().getByRole("region", { name: "Yard" }));
  // In the order of the scene, whatever order they were written in.
  expect(yard.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
    expect.stringMatching(/^You had gold\.Nice\.Ann, reading FrenchThe text has changed since\./),
    expect.stringMatching(/^Night falls\.Too sudden\.Ann/),
  ]);
  expect(panel().getByRole("region", { name: "Not in the story any more" }).textContent).toContain("Loved this.");
  await load(user, sent([late]));
  expect(await panel().findByText("There is nothing new in this.")).toBeTruthy();

  await user.click(yard.getAllByRole("button", { name: "Done" })[0]!);
  expect(panel().queryByText("Nice.")).toBeNull();
  expect(screen.getByTitle("Show what readers said").textContent).toBe("2reader notes");
  await user.click(panel().getByRole("button", { name: "Remove 1 done" }));
  expect(editor.state.project!.readerNotes!.map((n) => n.id)).toEqual(["not_late", "not_gone"]);
  act(() => editor.undo());
  expect(editor.state.project!.readerNotes).toHaveLength(3);

  // Beside the scene there are only those that are left.
  await user.click(panel().getByRole("button", { name: "Yard" }));
  const here = within(panel().getByRole("region", { name: "Notes from readers" }));
  expect(here.getAllByRole("listitem")).toHaveLength(1);
  await user.click(here.getByRole("button", { name: "Play to here" }));
  await waitFor(() => expect(asked.at(-1)).toEqual({ scene: null, setup: [], moves: [{ type: "continue" }] }));
});

test("keeps what is marked as done while a file is read", async () => {
  show({ ...story, readerNotes: [{ ...late, reader: "Ann" }] });
  const user = userEvent.setup({ applyAccept: false });
  act(() => editor.select({ kind: "readers" }));
  const file = new File([], "ann.json");
  let finish = (_: string) => {};
  file.text = () => new Promise((resolve) => (finish = resolve));
  await user.upload(panel().getByLabelText("Files from readers"), file);
  await user.click(panel().getByRole("button", { name: "Done" }));
  await act(async () => finish(sent([late, gold])));
  expect(await panel().findByText("1 note loaded.")).toBeTruthy();
  expect(editor.state.project!.readerNotes).toMatchObject([{ id: "not_late", done: true }, { id: "not_gold" }]);
});

test("a path cannot be endless", () => {
  const pathIn = (path: unknown[]) => readSent(sent([{ ...late, path }])).notes[0]!.path;
  expect(pathIn([mostMoves - 1, "opt_a"])).toEqual([mostMoves - 1, "opt_a"]);
  expect(pathIn([mostMoves, "opt_a"])).toBeUndefined();
  expect(pathIn([mostMoves, mostMoves])).toBeUndefined();
  // One that is in the project already.
  expect(movesOf([mostMoves - 1, mostMoves, "opt_a"])).toHaveLength(mostMoves);
});

test("says when notes are about another story", async () => {
  show(story);
  const user = userEvent.setup({ applyAccept: false });
  act(() => editor.select({ kind: "readers" }));
  await load(user, sent([{ ...late, scene: "scn_x" }], { start: "scn_x" }));
  expect((await panel().findByRole("alert")).textContent).toBe("These notes are about another story, “Mill”.");
  expect(editor.state.project).not.toHaveProperty("readerNotes");
});

test("nobody is sent what readers said", () => {
  expect(forPlayers({ ...story, readerNotes: [late] })).not.toHaveProperty("readerNotes");
});

test.each(["fr", "pt-BR", "zh-Hans", "zh-Hant-TW", "es-419"])("keeps the language %s", (language) => {
  expect(readSent(sent([{ ...gold, language }])).notes[0]!.language).toBe(language);
});

test.each(["en-ab-cd", "en-gb", "FR", "con", "fr-", "zh-hans", "en-US-x"])(
  "leaves out %s, which a project cannot have as a language",
  (language) => {
    const [note] = readSent(sent([{ ...gold, language }])).notes;
    expect(note).toMatchObject({ id: gold.id, text: gold.text });
    expect(note).not.toHaveProperty("language");
  },
);

test("shows the code of a language that has no name", () => {
  expect(languageName("en-ab-cd")).toBe("en-ab-cd");
});
