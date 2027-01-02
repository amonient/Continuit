import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { editor } from "../editor/editor";
import type { Project } from "../story/model";
import { blank, desktop, show } from "../test/desktop";
import { between, percent, playingTime, type Numbers } from "./model";

const story: Project = {
  ...blank,
  world: { ...blank.world, npcs: [{ id: "npc_m", name: "Mara" }] },
  scenes: {
    scn_a: { name: "Yard", blocks: [] },
    scn_b: { name: "Mill", blocks: [], next: "ending" },
    scn_c: { name: "Cellar", blocks: [] },
  },
};

const numbers: Numbers = {
  words: 4200,
  speakers: [
    { speaker: { npc: "npc_m" }, lines: 20, words: 300 },
    { speaker: "narrator", lines: 1, words: 100 },
  ],
  players: 1000,
  read: { few: 1000, middle: 2000, many: 3000 },
  choices: { few: 0, middle: 1, many: 20 },
  scenes: { few: 1, middle: 2, many: 3 },
  endings: [{ scene: "scn_b", players: 700 }],
  stuck: [{ scene: null, players: 4 }],
  wandering: 296,
  seen: [
    { scene: "scn_c", players: 0 },
    { scene: "scn_b", players: 700 },
    { scene: "scn_a", players: 1000 },
  ],
};

const panel = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const section = (name: string) => within(panel().getByRole("region", { name }));
const rows = (name: string) => section(name).getAllByRole("listitem").map((row) => row.textContent);

test("says times and shares as people do", () => {
  const times = [[50, 0], [200, 0], [2400, 10], [11_890, 0], [12_000, 0], [20_000, 0], [500_000, 0]] as const;
  expect(times.map(([words, choices]) => playingTime(words, choices))).toEqual([
    "under a minute",
    "1 minute",
    "13 minutes",
    "59 minutes",
    "1 hour",
    "1½ hours",
    "41½ hours",
  ]);
  expect(between("under a minute", "1 minute")).toBe("under a minute to 1 minute");
  expect(between("under a minute", "2 minutes")).toBe("under a minute to 2 minutes");
  expect(playingTime(2400, 0, "ja")).toBe("6 minutes");
  expect([0, 3, 15, 500, 999, 1000].map((n) => percent(n, 1000))).toEqual(["0%", "under 1%", "2%", "50%", "over 99%", "100%"]);
});

test("shows how long the story is and where players end up", async () => {
  desktop.numbers = numbers;
  show(story);
  await userEvent.click(screen.getByTitle("Show the story in numbers"));
  expect(await panel().findByText("10 minutes")).toBeTruthy();
  expect(panel().getByText("Mostly 5 to 17 minutes")).toBeTruthy();
  expect(panel().getByText("1 time")).toBeTruthy();
  expect(panel().getByText("Comes through 2 of 3 scenes")).toBeTruthy();
  expect(rows("Where players end up")).toEqual(["Mill70%", "Stuck in free roamunder 1%", "No ending, and nothing new to do30%"]);
  expect(rows("Scenes few players see")).toEqual(["CellarNobody"]);
  expect(rows("Who says how much")).toEqual(["Mara300 words, 20 lines", "Narrator100 words, 1 line"]);

  // Other numbers come with every change of the story.
  desktop.numbers = { ...numbers, words: 1 };
  act(() => editor.edit((p) => void (p.scenes["scn_a"]!.name = "Farm")));
  expect(await panel().findByText("1 word")).toBeTruthy();
  expect(desktop.counted.at(-1)!.scenes["scn_a"]!.name).toBe("Farm");

  await userEvent.click(section("Scenes few players see").getByRole("button", { name: "Cellar" }));
  expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_c" });
});

test("asks for a start scene when there is none", async () => {
  desktop.numbers = { ...numbers, players: 0, endings: [], stuck: [], wandering: 0 };
  show(story);
  act(() => editor.select({ kind: "numbers" }));
  await waitFor(() => expect(panel().getByText(/^Choose a start scene/)).toBeTruthy());
  expect(panel().queryByText("Playing time")).toBeNull();
  expect(panel().getByText("4,200 words")).toBeTruthy();
});

test("counts again when something else stopped it", async () => {
  desktop.numbers = numbers;
  desktop.faults["story_numbers"] = "no answer";
  show(story);
  act(() => editor.select({ kind: "numbers" }));
  await act(() => new Promise((done) => setTimeout(done, 50)));
  expect(panel().getByText("Counting…")).toBeTruthy();
  desktop.faults = {};
  expect(await panel().findByText("10 minutes")).toBeTruthy();
});
