import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { explain, stillThere } from "../alerts/words";
import { editor } from "../editor/editor";
import { playAgain, playFrom } from "../simulator/simulator";
import type { Playthrough } from "../simulator/model";
import type { Project } from "../story/model";
import { places } from "../story/replace";
import { findUses } from "../story/uses";
import { blank, desktop, show } from "../test/desktop";
import { originals } from "../translate/texts";

const met = { type: "flag", flag: "flg_met", is: true } as const;
const story = (text: string): Project => ({
  ...blank,
  world: { ...blank.world, flags: [{ id: "flg_met", name: "Met Mara" }] },
  scenes: {
    scn_first: {
      name: "Opening",
      blocks: [{ type: "dialogue", id: "blk_1", speaker: "narrator", text }],
      next: "ending",
    },
  },
});
const withMood = (): Project => {
  const project = story("She is {wrd_mood}.");
  const cases = [{ id: "cas_met", when: met, text: "*glad*" }];
  project.world.wordings = [{ id: "wrd_mood", name: "Mood", cases, text: "wary" }];
  return project;
};

const inspector = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const select = (kind: "scenes" | "wordings", id: string) => act(async () => editor.select({ kind, id }));
const project = () => editor.state.project!;
const line = () => project().scenes.scn_first!.blocks[0]!;

test("selected words become ones that can change, in one step", async () => {
  show(story("Hello, old friend . Sit."));
  await select("scenes", "scn_first");
  const field = inspector().getByLabelText<HTMLTextAreaElement>("Line");
  await userEvent.click(field);
  field.setSelectionRange(6, 18);
  await userEvent.click(inspector().getByRole("button", { name: "Vary" }));

  const [made] = project().world.wordings;
  expect(made).toMatchObject({ name: "old friend", text: "old friend", cases: [{ when: { type: "flag" } }] });
  expect(line()).toMatchObject({ text: `Hello, {${made!.id}} . Sit.` });
  // It opens, to say when it is something else.
  expect(inspector().getByText("{old friend}")).toBeTruthy();
  fireEvent.change(inspector().getByLabelText("It says"), { target: { value: "stranger" } });
  expect(project().world.wordings[0]!.cases![0]!.text).toBe("stranger");

  act(() => editor.undo());
  act(() => editor.undo());
  expect(project().world.wordings).toEqual([]);
  expect(line()).toMatchObject({ text: "Hello, old friend . Sit." });
});

test("the same words twice get two names, and no words get one too", async () => {
  show(story("Well, well"));
  await select("scenes", "scn_first");
  for (const [start, end] of [[6, 10], [0, 4], [0, 0]] as const) {
    const field = inspector().getByLabelText<HTMLTextAreaElement>("Line");
    await userEvent.click(field);
    field.setSelectionRange(start, end);
    await userEvent.click(inspector().getByRole("button", { name: "Vary" }));
    await select("scenes", "scn_first");
  }
  expect(project().world.wordings.map((w) => w.name)).toEqual(["well", "Well 2", "New wording"]);
  expect(inspector().getByLabelText<HTMLTextAreaElement>("Line").value).toBe("{New wording}{Well 2}, {well}");
});

test("cases are added, moved and removed, and cannot have other wordings in them", async () => {
  show(withMood());
  await select("wordings", "wrd_mood");
  await userEvent.click(inspector().getByRole("button", { name: "Add another case" }));
  await userEvent.click(inspector().getByRole("button", { name: "Move case 2 up" }));
  expect(project().world.wordings[0]!.cases!.map((c) => c.text)).toEqual([undefined, "*glad*"]);
  await userEvent.click(inspector().getByRole("button", { name: "Remove case 1" }));
  await userEvent.click(inspector().getByRole("button", { name: "Remove case 1" }));
  await userEvent.click(inspector().getByLabelText("It always says"));
  expect(inspector().queryByRole("button", { name: "Vary" })).toBeNull();
  await userEvent.click(inspector().getByRole("combobox", { name: "Insert a value" }));
  expect(inspector().queryByRole("option", { name: "Mood" })).toBeNull();
  expect(inspector().getByRole("option", { name: /player/i })).toBeTruthy();
});

test("the simulator says what the engine picked", async () => {
  desktop.play = () => ({
    moves: 0,
    events: [
      { type: "line", scene: "scn_first", block: "blk_1", problem: null, values: { wrd_mood: 0 } },
      { type: "line", scene: "scn_first", block: "blk_1", problem: null, values: { wrd_mood: 1 } },
    ],
    eventsLeftOut: 0,
    now: { type: "ended", scene: "scn_first" },
    facts: [],
  });
  show(withMood());
  await userEvent.click(screen.getByRole("button", { name: "Play" }));
  const pane = within(screen.getByRole("complementary", { name: "Simulator" }));
  expect((await pane.findByText("glad")).tagName).toBe("EM");
  expect(pane.getByText("She is wary.")).toBeTruthy();
});

test("its words can be others each time instead", async () => {
  show(withMood());
  await select("wordings", "wrd_mood");
  const way = () => inspector().getByLabelText("It changes");
  await userEvent.selectOptions(way(), "Each time, at random");
  const mood = () => project().world.wordings[0]!;
  expect(mood()).toMatchObject({ varies: "random", cases: [{ id: "cas_met", text: "*glad*" }, { text: "wary" }] });
  expect(JSON.stringify(mood())).not.toContain("when");
  expect(mood().text).toBeUndefined();
  expect(inspector().queryByText(/twice in a row/)).toBeNull();
  await userEvent.click(inspector().getByRole("button", { name: "Add another text" }));
  await userEvent.type(inspector().getByLabelText("Text 3"), "tired");
  expect(inspector().getByText(/twice in a row/)).toBeTruthy();
  await userEvent.selectOptions(way(), "Each time, in order, then stay on the last");
  expect(originals(project()).filter((t) => t.type === "Wording")).toMatchObject([
    { text: "*glad*", onlyIf: "time 1", isTurn: true },
    { text: "wary", onlyIf: "time 2" },
    { text: "tired", onlyIf: "time 3 and after" },
  ]);
  await userEvent.selectOptions(way(), "Depending on what happened");
  expect(mood()).toMatchObject({ cases: [{ text: "*glad*", when: { type: "flag" } }, { text: "wary" }], text: "tired" });
  expect(mood().varies).toBeUndefined();
});

test("only random words need a seed, and a new game gets a new one", async () => {
  const asked: Playthrough[] = [];
  desktop.play = (playthrough) => {
    asked.push(playthrough);
    return { moves: playthrough.moves.length, events: [], eventsLeftOut: 0, now: { type: "ended", scene: "scn_first" }, facts: [] };
  };
  const random = withMood();
  random.world.wordings[0]!.varies = "random";
  show(random);
  await act(async () => playFrom(null));
  await act(async () => playAgain());
  // The engine can be asked more than once for the same game.
  const seeds = new Set(asked.map(({ seed }) => seed));
  expect([...seeds].every(Number.isInteger)).toBe(true);
  expect(seeds.size).toBe(2);
});

test("they count as used, and are found, translated and explained", () => {
  const found = withMood();
  expect(findUses(found, "wrd_mood").map((use) => use.id)).toEqual(["scn_first"]);
  expect(findUses(found, "flg_met").map((use) => use.id)).toEqual(["wrd_mood"]);
  expect(originals(found).filter((t) => t.type === "Wording")).toMatchObject([
    { key: "cas_met", text: "*glad*", onlyIf: "Met Mara on" },
    { key: "wrd_mood", text: "wary", onlyIf: "" },
  ]);
  const at = { place: { kind: "wordings", id: "wrd_mood", part: "cas_met" }, problem: { type: "contradiction" } } as const;
  expect(explain(at as never, found)).toBe("“If Met Mara on” can never be true, so those words are never shown.");
  expect(stillThere(at.place, found)).toBe(true);
  expect(stillThere({ ...at.place, part: "cas_gone" }, found)).toBe(false);
  expect(places(found).filter((place) => place.type === "Wording").map((place) => place.text)).toEqual(["Mood", "*glad*", "wary"]);
});
