import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import type { RuleResult } from "../alerts/model";
import { explain } from "../alerts/words";
import { editor } from "../editor/editor";
import type { Project, Rule } from "../story/model";
import { findUses } from "../story/uses";
import { blank, desktop, show } from "../test/desktop";

const dead = { type: "npcStatus", npc: "npc_m", is: "dead" } as const;
const rule: Rule = { id: "rul_a", name: "Mara lives", must: "never", at: "endings", when: dead };

const story = (...rules: Rule[]): Project => ({
  ...blank,
  world: { ...blank.world, npcs: [{ id: "npc_m", name: "Mara" }], rules },
  scenes: {
    scn_first: { name: "Opening", blocks: [], next: { scene: "scn_end" } },
    scn_end: { name: "Dawn", blocks: [], next: "ending" },
  },
});
const result = (verdict: RuleResult["verdict"], route: number | null = null): RuleResult => ({
  rule: "rul_a",
  verdict,
  route,
});

const inspector = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const open = () => act(async () => editor.select({ kind: "rules", id: "rul_a" }));
const made = () => editor.state.project!.world.rules[0]!;

test("a rule is made from the list and says where it counts", async () => {
  show(story());
  await userEvent.click(screen.getByRole("button", { name: /^Rules/ }));
  await userEvent.click(screen.getByRole("button", { name: "New rule" }));
  expect(made()).toMatchObject({ name: "New rule", must: "never", when: { type: "flag" } });
  await userEvent.selectOptions(inspector().getByLabelText("This"), "must be possible");
  await userEvent.selectOptions(inspector().getByLabelText("Where it counts"), "at one ending");
  await userEvent.click(inspector().getByRole("combobox", { name: "Ending" }));
  // Only scenes that end the story can be picked.
  expect(inspector().getAllByRole("option", { name: /Opening|Dawn/ }).map((o) => o.textContent)).toEqual(["Dawn"]);
  await userEvent.click(inspector().getByRole("option", { name: "Dawn" }));
  expect(made()).toMatchObject({ must: "possible", at: { ending: "scn_end" } });
  await userEvent.selectOptions(inspector().getByLabelText("Where it counts"), "at any time");
  expect(made().at).toBeUndefined();
});

test("says what became of it", async () => {
  desktop.tried.rules = [result("holds")];
  show(story(rule));
  await open();
  expect(await inspector().findByText(/^This holds\./)).toBeTruthy();
  expect(inspector().queryByRole("button", { name: "Show the way there" })).toBeNull();
});

test.each([
  ["neverThere", /^Play never gets there/],
  ["notProven", /^Not proven\./],
] as const)("is honest when it has no answer: %s", async (verdict, words) => {
  desktop.tried.rules = [result(verdict)];
  show(story(rule));
  await open();
  expect(await inspector().findByText(words)).toBeTruthy();
});

test("shows how something that must be possible comes about", async () => {
  desktop.tried.rules = [result("holds", 0)];
  desktop.route = {
    steps: [
      { type: "start", scene: "scn_first" },
      { type: "out", scene: "scn_first", exit: "next", to: "scn_end" },
    ],
    after: { type: "goesOn" },
  };
  show(story({ ...rule, must: "possible" }));
  await open();
  expect(await inspector().findByText("This is possible.")).toBeTruthy();
  await userEvent.click(inspector().getByRole("button", { name: "Show the way there" }));
  const steps = await inspector().findByRole("list", { name: "The shortest way there" });
  expect(steps.textContent).toBe("Start in “Opening”On to “Dawn”");
});

test("a broken rule is an alert, and says so once", async () => {
  desktop.tried = {
    ...desktop.tried,
    alerts: [
      {
        place: { kind: "rules", id: "rul_a" },
        severity: "broken",
        problem: { type: "ruleBroken", unfinished: false },
        route: 0,
      },
    ],
    rules: [result("broken", 0)],
  };
  show(story(rule));
  const all = await screen.findByRole("button", { name: /1 broken/ });
  await userEvent.click(all);
  await userEvent.click(inspector().getByRole("button", { name: /Mara lives/ }));
  expect(editor.state.selection).toEqual({ kind: "rules", id: "rul_a" });
  expect(inspector().getAllByText("This can happen: Mara dead, at an ending.")).toHaveLength(1);
});

test("rules that are not settled are listed with the rest", async () => {
  desktop.tried = {
    ...desktop.tried,
    rules: [result("notProven")],
    notProven: { ...desktop.tried.notProven, rules: [{ kind: "rules", id: "rul_a" }] },
  };
  show(story(rule));
  await userEvent.click(await screen.findByRole("button", { name: "Not proven" }));
  await waitFor(() => expect(inspector().getByText(/Rules that may be broken/)).toBeTruthy());
  expect(inspector().getByRole("button", { name: "Mara lives" })).toBeTruthy();
});

test("puts each kind into words", () => {
  const words = (change: Partial<Rule>, unfinished = false) =>
    explain(
      { place: { kind: "rules", id: "rul_a" }, severity: "broken", problem: { type: "ruleBroken", unfinished }, route: null },
      story({ ...rule, ...change }),
    );
  expect(words({ must: "always", at: { ending: "scn_end" } })).toBe(
    "This is not so on every route: Mara dead, at the end of “Dawn”.",
  );
  expect(words({ must: "possible", at: { scene: "scn_end" } }, true)).toBe(
    "No route gets to this yet: Mara dead, when “Dawn” begins.",
  );
  expect(words({ at: undefined })).toBe("This can happen: Mara dead.");
});

test("what a rule is about knows that it is used", () => {
  const project = story({ ...rule, at: { ending: "scn_end" } });
  for (const id of ["npc_m", "scn_end"]) {
    expect(findUses(project, id).map((use) => use.id)).toContain("rul_a");
  }
});
