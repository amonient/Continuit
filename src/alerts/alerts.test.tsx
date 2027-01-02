import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { editor } from "../editor/editor";
import { desktop, show } from "../test/desktop";
import { readProject, samples } from "../test/samples";
import type { Condition } from "../story/model";
import type { Alert, Problem, Route, RouteStep, Spot } from "./model";
import { explain, explainAfter, explainStep } from "./words";

const linear = readProject(samples.linear);

const alert = (place: Spot, problem: Problem, change: Partial<Alert> = {}): Alert => ({
  place,
  problem,
  severity: "broken",
  route: null,
  ...change,
});
const scene = (id: string, block?: string, part?: string): Spot => ({ kind: "scenes", id, block, part });

const lie = alert(
  scene("scn_carriage", "blk_carriage_answer", "opt_lie"),
  { type: "softLock" },
  { route: 0 },
);
const unusedLetter = alert({ kind: "items", id: "itm_letter" }, { type: "unused" }, { severity: "warning" });
const wayToLie: Route = {
  steps: [
    { type: "start", scene: "scn_platform" },
    { type: "pick", scene: "scn_platform", block: "blk_platform_letter", option: "opt_take" },
    { type: "out", scene: "scn_platform", exit: "next", to: "scn_carriage" },
    { type: "pick", scene: "scn_carriage", block: "blk_carriage_answer", option: "opt_lie" },
    { type: "out", scene: "scn_carriage", exit: "opt_lie", to: "scn_guard" },
  ],
  after: { type: "noOption", scene: "scn_search" },
};

const status = () => within(screen.getByRole("contentinfo"));
const inspector = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const card = (name: string) =>
  within(screen.getByRole("main")).getByRole("group", { name });
const open = (id: string) => act(async () => editor.select({ kind: "scenes", id }));

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(4000);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(2000);
  const size = new DOMRect(0, 0, 4000, 2000);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(size);
});
afterEach(() => vi.restoreAllMocks());

describe("Alerts", () => {
  it("shows them in the status bar, on the map, in the list and in the inspector", async () => {
    desktop.instant = [unusedLetter];
    desktop.tried.alerts = [lie];
    show(linear);
    const all = await status().findByRole("button", { name: /1 broken.*1 worth a look/ });
    expect(within(card("Empty carriage")).getByRole("img", { name: "Broken: 1 alert" })).toBeTruthy();
    expect(within(card("Dawn")).queryByRole("img")).toBeNull();
    // On a closed list, and then on the row in it.
    const items = screen.getByRole("button", { name: /^Items/ });
    expect(within(items).getByRole("img", { name: "Has alerts" })).toBeTruthy();

    await userEvent.click(all);
    const broken = within(inspector().getByRole("region", { name: "Broken" }));
    await userEvent.click(broken.getByRole("button", { name: /Empty carriage/ }));
    expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_carriage" });
    expect(inspector().getByText(/^After picking “.+”, no ending can be reached\.$/)).toBeTruthy();
  });

  it("glows the way there until the fault is fixed", async () => {
    desktop.tried.alerts = [lie];
    desktop.route = wayToLie;
    show(linear);
    await open("scn_carriage");
    await userEvent.click(await inspector().findByRole("button", { name: "Show the way there" }));
    const steps = within(await inspector().findByRole("list", { name: "The shortest way there" }));
    expect(steps.getAllByRole("listitem").map((step) => step.textContent)).toEqual([
      "Start in “Platform nine”",
      expect.stringMatching(/^Pick “/),
      "On to “Empty carriage”",
      expect.stringMatching(/^Pick “/),
      "On to “Tickets, please”",
    ]);
    expect(inspector().getByText("In “The search”, every option can then be ruled out.")).toBeTruthy();
    const glows = (name: string) => card(name).classList.contains("glow");
    expect(["Platform nine", "Empty carriage", "Tickets, please"].every(glows)).toBe(true);
    expect(glows("Dawn")).toBe(false);
    expect(card("Dawn").classList.contains("dim")).toBe(true);

    desktop.tried.alerts = [];
    act(() => editor.edit((p) => void (p.scenes["scn_carriage"]!.repeatable = true)));
    await waitFor(() => expect(glows("Platform nine")).toBe(false));
    expect(await status().findByText("No faults found")).toBeTruthy();
    expect(card("Dawn").classList.contains("dim")).toBe(false);
  });

  it("says when there is no way to show, and tries again after an edit", async () => {
    desktop.tried.alerts = [lie];
    desktop.route = wayToLie;
    desktop.faults = { alert_route: "no answer" };
    show(linear);
    await open("scn_carriage");
    await userEvent.click(await inspector().findByRole("button", { name: "Show the way there" }));
    expect(await inspector().findByText("The way there cannot be shown right now.")).toBeTruthy();

    desktop.faults = {};
    act(() => editor.edit((p) => void (p.scenes["scn_carriage"]!.repeatable = true)));
    expect(await inspector().findByRole("list", { name: "The shortest way there" })).toBeTruthy();
    expect(inspector().queryByText(/cannot be shown/)).toBeNull();
  });

  it.each(["fails", "no answer"] as const)("does not stay busy when trying the routes ends with: %s", async (fault) => {
    desktop.faults = { check_routes: fault };
    show(linear);
    await waitFor(() => expect(status().getByText("Checks have stopped")).toBeTruthy());

    desktop.faults = {};
    act(() => editor.edit((p) => void (p.scenes["scn_carriage"]!.repeatable = true)));
    expect(await status().findByText("No faults found")).toBeTruthy();
  });

  it("says when something is not proven", async () => {
    desktop.tried.notProven = { softLocks: true, unreached: [scene("scn_dawn")], speakers: [], rules: [] };
    show(linear);
    await userEvent.click(await status().findByRole("button", { name: "Not proven" }));
    const section = within(inspector().getByRole("region", { name: "Not proven" }));
    await userEvent.click(section.getByRole("button", { name: "Dawn" }));
    expect(inspector().getByText(/^Not proven\. There are too many routes/)).toBeTruthy();
    expect(within(card("Dawn")).getByRole("img", { name: "Not proven" })).toBeTruthy();
  });

  it("checks again after a change to the story, but not after a move on the map", async () => {
    show(linear);
    await waitFor(() => expect(desktop.checks).toHaveLength(1));
    act(() => editor.edit((p) => void (p.layout.scenes["scn_dawn"]!.x += 10)));
    await new Promise((done) => setTimeout(done, 400));
    expect(desktop.checks).toHaveLength(1);
    for (const day of [1, 2, 3]) {
      act(() => editor.edit((p) => void (p.settings.lastDay = day)));
    }
    await waitFor(() => expect(desktop.checks).toHaveLength(2));
    expect(desktop.checks[1]!.settings.lastDay).toBe(3);
  });

  it("drops alerts about what was just deleted", async () => {
    desktop.tried.alerts = [lie];
    show(linear);
    await status().findByRole("button", { name: /1 broken/ });
    act(() => editor.edit((p) => void delete p.scenes["scn_carriage"]));
    act(() => editor.select({ kind: "alerts" }));
    // Neither the list nor the map may trip over it before the next check.
    expect(inspector().getByRole("heading", { name: "Alerts" })).toBeTruthy();
  });

  it("lists nothing that was just deleted as not proven", async () => {
    desktop.tried.notProven = {
      softLocks: true,
      unreached: [scene("scn_dawn"), scene("scn_carriage")],
      speakers: [],
      rules: [],
    };
    show(linear);
    await userEvent.click(await status().findByRole("button", { name: "Not proven" }));
    const section = () => within(inspector().getByRole("region", { name: "Not proven" }));
    expect(section().getAllByRole("button")).toHaveLength(2);
    act(() => editor.edit((p) => void delete p.scenes["scn_dawn"]));
    expect(section().getAllByRole("button")).toHaveLength(1);
  });

  it("copes with a condition that was just taken away", async () => {
    const project = structuredClone(linear);
    const when = { type: "day", compare: "<", value: 0 } as unknown as Condition;
    project.world.wordings = [{ id: "wrd_sky", name: "Sky", cases: [{ id: "cas_a", when, text: "red" }] }];
    desktop.instant = [alert({ kind: "wordings", id: "wrd_sky", part: "cas_a" }, { type: "contradiction" })];
    show(project);
    act(() => editor.select({ kind: "wordings", id: "wrd_sky" }));
    expect(await inspector().findByText(/those words are never shown/)).toBeTruthy();
    await userEvent.selectOptions(inspector().getByLabelText("It changes"), "random");
    expect(inspector().getByText("This had a condition that can never be true.")).toBeTruthy();
    expect(editor.state.project!.world.wordings[0]!.varies).toBe("random");
  });

  it("puts every kind of problem into words", () => {
    const say = (place: Spot, problem: Problem) => explain(alert(place, problem), linear);
    const guard = scene("scn_guard");
    const choice = scene("scn_carriage", "blk_carriage_answer");
    const lied = { ...choice, part: "opt_lie" };
    expect(say(lied, { type: "missing", id: "scn_guard" })).toMatch(
      /^“.+” leads to a scene that is not in the project any more\.$/,
    );
    expect(say(guard, { type: "missing", id: "flg_gone" })).toContain("a flag that is not in");
    expect(say(guard, { type: "missing", id: "are_gone" })).toContain("an area that is not in");
    expect(say(choice, { type: "unfinished" })).toBe("This choice has no options yet.");
    expect(say({ kind: "project", id: "settings" }, { type: "unfinished" })).toContain("start scene");
    const dawn = scene("scn_dawn", "blk_dawn_ines");
    expect(say(dawn, { type: "ghostSpeaker", because: "elsewhere" })).toMatch(
      /^Ines speaks here, but can be somewhere other than /,
    );
    expect(say(guard, { type: "unreachable", unfinished: true })).toBe(
      "No route gets to this scene yet.",
    );
    const every = readProject(samples["every feature"]);
    const dark = scene("scn_vault", "blk_8", "out_b");
    const sayOf = (place: Spot, problem: Problem) => explain(alert(place, problem), every);
    expect(sayOf(dark, { type: "unfinished" })).toBe("Outcome 2 (70%) does not lead anywhere yet.");
    expect(sayOf(dark, { type: "softLock" })).toBe("When outcome 2 (70%) comes up, no ending can be reached.");
    expect(sayOf({ ...dark, part: undefined }, { type: "unreachable", unfinished: false })).toBe("No route gets to this chance.");
    const pick: RouteStep = { type: "pick", scene: "scn_vault", block: "blk_8", option: "out_a" };
    expect(explainStep([pick], 0, every)).toBe("By chance: outcome 1 (30%)");
    const echo = scene("scn_vault", "blk_9");
    expect(sayOf(echo, { type: "unfinished" })).toBe("This visit has no scene yet.");
    expect(sayOf(echo, { type: "missing", id: "scn_echo" })).toBe("Visits a scene that is not in the project any more.");
    expect(sayOf(echo, { type: "unreachable", unfinished: false })).toBe("No route gets to this visit.");
    const around: RouteStep[] = [
      { type: "out", scene: "scn_vault", exit: "blk_9", to: "scn_echo" },
      { type: "out", scene: "scn_echo", exit: "next", to: null },
      { type: "back", scene: "scn_vault" },
    ];
    expect(around.map((_, index) => explainStep(around, index, every))).toEqual([
      "Visit “An echo”",
      null,
      "Back in “The vault”",
    ]);
    expect(explainAfter({ type: "goesOn" }, linear)).toContain("never to an ending");
    // Something deleted a moment ago must not break the list.
    expect(say(scene("scn_x", "blk_x", "opt_x"), { type: "softLock" })).toBeTruthy();
  });
});
