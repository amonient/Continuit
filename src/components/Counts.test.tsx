import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { editor } from "../editor/editor";
import { readScene } from "../script/script";
import type { Playthrough } from "../simulator/model";
import { allChanges, causesOf } from "../story/causes";
import { describe as say } from "../story/describe";
import type { ChoiceBlock, Condition, Project } from "../story/model";
import { blank, desktop, show } from "../test/desktop";

const inspector = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const scene = () => editor.state.project!.scenes.scn_a!;

const talk = (options: ChoiceBlock["options"], more: Partial<Project["scenes"][string]> = {}): Project => ({
  ...blank,
  scenes: { scn_a: { name: "Talk", blocks: [{ type: "choice", id: "blk_a", options }], ...more } },
  layout: { scenes: { scn_a: { x: 0, y: 0 } } },
});

test("an option can go away once it is picked", async () => {
  const when: Condition = { type: "day", compare: "==", value: 1 };
  show(talk([{ id: "opt_ask", text: "Ask", when }, { id: "opt_go", text: "Go" }]));
  act(() => editor.select({ kind: "scenes", id: "scn_a" }));
  const [ask] = inspector().getAllByRole("switch", { name: "Goes away once picked" });
  await userEvent.click(ask!);
  const options = () => (scene().blocks[0] as ChoiceBlock).options;
  expect(options().map((o) => o.once)).toEqual([true, undefined]);
  // Whoever reads the script has to know it too.
  const rows = readScene(editor.state.project!, "scn_a", scene()).rows;
  expect(rows[0]).toMatchObject({ onlyIf: "Day = 1, and not picked before" });
  expect(rows[1]).toMatchObject({ onlyIf: "" });
  await userEvent.click(ask!);
  expect(options()[0]).toEqual({ id: "opt_ask", text: "Ask", when });
});

test("a condition can ask how often a scene was played", async () => {
  show(talk([], { open: { when: { type: "scenePlayed", scene: "scn_a", is: false } } }));
  act(() => editor.select({ kind: "scenes", id: "scn_a" }));
  await userEvent.selectOptions(inspector().getByLabelText("Condition type"), "Scene, how often");
  // It is still about the same scene.
  expect(scene().open!.when).toEqual({ type: "timesPlayed", scene: "scn_a", compare: ">=", value: 2 });
  expect(say(scene().open!.when!, editor.state.project!)).toBe("Talk played ≥ 2 times");
  await userEvent.selectOptions(inspector().getByLabelText("Condition type"), "Scene");
  expect(scene().open!.when).toEqual({ type: "scenePlayed", scene: "scn_a", is: true });
});

test("the simulator says what went away, and can count", async () => {
  const project = talk([{ id: "opt_ask", text: "Ask", once: true }, { id: "opt_go", text: "Go" }], {
    open: { when: { type: "timesPlayed", scene: "scn_a", compare: "<=", value: 4 } },
  });
  const asked: Playthrough[] = [];
  desktop.play = (playthrough) => {
    asked.push(playthrough);
    return {
      moves: playthrough.moves.length,
      events: [],
      eventsLeftOut: 0,
      now: { type: "choice", scene: "scn_a", block: "blk_a", options: ["opt_go"], gone: ["opt_ask"] },
      facts: [{ type: "scenePlayed", id: "scn_a", value: 2 }],
    };
  };
  show(project);
  await userEvent.click(screen.getByRole("button", { name: "Play" }));
  const pane = () => within(screen.getByRole("complementary", { name: "Simulator" }));
  expect(await pane().findByRole("button", { name: /^Ask.*Went away/ })).toHaveProperty("disabled", true);

  const state = within(screen.getByRole("navigation", { name: "Story state" }));
  await userEvent.click(state.getByRole("button", { name: /Scenes played/ }));
  // Five tells "at most four" from "more", and nothing asks any further.
  expect(state.getByText("0 to 5")).toBeTruthy();
  const times = state.getByLabelText("Talk");
  expect(times).toHaveProperty("value", "2");
  await userEvent.clear(times);
  await userEvent.type(times, "5");
  expect(JSON.stringify(asked.at(-1))).toContain('{"type":"scenePlayed","id":"scn_a","value":5}');
});

test("playing a scene leads to what opens once it was played often enough", () => {
  const project = talk([]);
  const causes = (compare: "<" | ">=") =>
    causesOf({ type: "timesPlayed", scene: "scn_a", compare, value: 2 }, project, allChanges(project));
  expect(causes(">=")).toEqual([{ type: "scene", scene: "scn_a" }]);
  expect(causes("<")).toEqual([]);
});
