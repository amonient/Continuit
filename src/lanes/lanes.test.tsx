import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { produce } from "immer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { editor } from "../editor/editor";
import { allChanges, causesOf } from "../story/causes";
import type { Condition, Project } from "../story/model";
import { desktop, show } from "../test/desktop";
import { readProject, samples } from "../test/samples";
import { arrangeLanes, laneAt, type Lanes } from "./arrange";

const hub = readProject(samples.hub);
const days = readProject(samples.days);

const causes = (condition: Condition, project: Project) =>
  causesOf(condition, project, allChanges(project)).map((cause) =>
    cause.type === "expiry" ? cause.quest : cause.scene,
  );

describe("What opens things", () => {
  it("finds the scenes that help a condition come true", () => {
    const oil = (is: "active" | "completed" | "failed"): Condition => ({
      type: "questStatus",
      quest: "qst_oil",
      is,
    });
    expect(causes(oil("completed"), hub)).toEqual(["scn_oil_deliver"]);
    // Going to a stage starts a quest as well.
    expect(causes(oil("active"), hub)).toContain("scn_oil_ask");
    expect(causes(oil("failed"), hub)).toEqual([]);
    expect(causes({ type: "scenePlayed", scene: "scn_song", is: true }, hub)).toEqual(["scn_song"]);
  });

  it("knows which way a number has to go", () => {
    const day = (compare: "<" | ">=", value: number): Condition => ({ type: "day", compare, value });
    expect(causes(day(">=", 4), days).sort()).toEqual(["scn_mill", "scn_sleep"]);
    // True in a new game, so nothing has to help.
    expect(causes(day("<", 4), days)).toEqual([]);
    expect(causes({ type: "not", of: day("<", 4) }, days).sort()).toEqual(["scn_mill", "scn_sleep"]);
  });

  it("counts a quest that runs out of time as failed", () => {
    expect(causes({ type: "questStatus", quest: "qst_bread", is: "failed" }, days)).toEqual([
      "qst_bread",
    ]);
  });
});

/** Everything with a place, and how much room it takes. */
function places(project: Project, lanes: Lanes) {
  return [
    ...Object.entries(lanes.places).map(([id, at]) => ({
      id,
      at,
      quest: project.scenes[id]!.quest ?? null,
    })),
    ...lanes.parts.map(({ id, at, quest }) => ({ id, at, quest: quest.id as string | null })),
  ];
}

describe("Where things go in the lanes", () => {
  it.each(Object.entries(samples))("puts everything of %s in its own lane", (_, folder) => {
    const project = readProject(folder);
    const lanes = arrangeLanes(project, null);
    expect(lanes.lanes).toHaveLength(project.world.quests.length + 1);
    expect(Object.keys(lanes.places).sort()).toEqual(Object.keys(project.scenes).sort());
    const taken = new Set<string>();
    for (const { at, quest } of places(project, lanes)) {
      expect(laneAt(lanes.lanes, at.y).quest?.id ?? null).toBe(quest);
      expect(taken.has(`${at.x} ${at.y}`)).toBe(false);
      taken.add(`${at.x} ${at.y}`);
    }
  });

  it("puts what opens or closes something before it", () => {
    for (const project of [hub, days]) {
      const lanes = arrangeLanes(project, null);
      const at = new Map(places(project, lanes).map((place) => [place.id, place.at.x]));
      for (const { id, quest } of places(project, lanes)) {
        if (quest && id in project.scenes) {
          expect(at.get(`opens:${quest}`)).toBeLessThan(at.get(id)!);
        }
      }
      expect(lanes.ties.length).toBeGreaterThan(0);
      for (const { from, to } of lanes.ties) expect(at.get(from)).toBeLessThan(at.get(to)!);
    }
    const { ties } = arrangeLanes(hub, null);
    expect(ties).toContainEqual({
      type: "opens",
      from: "scn_oil_deliver",
      exit: "opt_oil_give",
      to: "opens:qst_kite",
    });
  });

  it("copes with a story that goes round in circles", () => {
    const round = produce(hub, (p) => {
      p.world.quests[0]!.availability = {
        when: { type: "questStatus", quest: "qst_kite", is: "completed" },
        until: { type: "questStatus", quest: "qst_oil", is: "completed" },
      };
      for (const scene of Object.values(p.scenes)) scene.next = { scene: "scn_arrival" };
    });
    const lanes = arrangeLanes(round, null);
    expect(Object.keys(lanes.places)).toHaveLength(Object.keys(hub.scenes).length);
  });
});

const main = () => within(screen.getByRole("main"));
const card = (name: string) => main().getByRole("group", { name });
const part = (name: string) => within(main().getByRole("region", { name }));
const lane = (name: string) => main().getByRole("group", { name: `Lane: ${name}` });
const isDim = (name: string) => card(name).classList.contains("dim");
const openLanes = () =>
  userEvent.click(main().getByRole("button", { name: "Quest lanes" }));

const selected = () => {
  const { selection } = editor.state;
  return selection && "id" in selection ? selection.id : "";
};

// Dragging needs a real browser, and is checked there.
describe("Quest lanes", () => {
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(9000);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(4000);
    const size = new DOMRect(0, 0, 9000, 4000);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(size);
    vi.stubGlobal("innerHeight", 4000);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("says how each quest opens, closes and matters", async () => {
    desktop.effects = [
      { quest: "qst_bread", ending: "scn_plain", effect: "affects" },
      { quest: "qst_bread", ending: "scn_full", effect: "needed" },
    ];
    show(days);
    await openLanes();
    expect(part("Opens: Midwinter bread").getByText("From the start")).toBeTruthy();
    expect(part("Opens: A letter south").getByText("When Day ≥ 2")).toBeTruthy();
    expect(part("Closes for good: Midwinter bread").getByText("When Day ≥ 4")).toBeTruthy();

    await vi.waitFor(() =>
      expect(part("Effect on endings: A letter south").getByText("None depends on it")).toBeTruthy(),
    );
    const rows = part("Effect on endings: Midwinter bread").getAllByRole("button");
    // What matters most comes first.
    expect(rows.slice(1).map((row) => row.textContent)).toEqual([
      "Needed forA full table",
      "Can affectA quiet table",
    ]);
    fireEvent.click(rows[1]!);
    expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_full" });
  });

  it("says when the effect on endings cannot be told", async () => {
    desktop.faults = { quest_effects: "fails" };
    show(days);
    await openLanes();
    const effects = () => part("Effect on endings: A letter south");
    await vi.waitFor(() => expect(effects().getByText("Could not be checked")).toBeTruthy());

    desktop.faults = {};
    act(() => editor.edit((p) => void (p.scenes["scn_full"]!.repeatable = true)));
    await vi.waitFor(() => expect(effects().getByText("None depends on it")).toBeTruthy());
  });

  it("points out a quest with the endings it matters to", async () => {
    desktop.effects = [{ quest: "qst_letter", ending: "scn_full", effect: "needed" }];
    show(days);
    await openLanes();
    await userEvent.click(within(lane("A letter south")).getByRole("button", { name: "A letter south" }));
    expect(editor.state.selection).toEqual({ kind: "quests", id: "qst_letter" });
    await vi.waitFor(() =>
      expect(within(card("A full table")).getByText("Needs it completed")).toBeTruthy(),
    );
    expect(isDim("Wren's cart")).toBe(false);
    expect(isDim("Baking")).toBe(true);
  });

  it("edits the same story as the map", async () => {
    show(days);
    await openLanes();
    await userEvent.click(main().getByRole("button", { name: "New scene in A letter south" }));
    const id = selected();
    expect(editor.state.project!.scenes[id]).toMatchObject({ quest: "qst_letter", open: {} });
    expect(card("New scene")).toBeTruthy();

    await userEvent.click(main().getByRole("button", { name: "Story map" }));
    expect(main().queryByRole("group", { name: /^Lane:/ })).toBeNull();
    expect(card("New scene")).toBeTruthy();
    act(() => editor.undo());
    expect(editor.state.project).toBe(days);

    // And back: what is changed while the map is on show moves in the lanes.
    act(() => editor.edit((p) => void (p.world.quests[0]!.name = "Winter bread")));
    await openLanes();
    expect(lane("Winter bread")).toBeTruthy();
    expect(main().queryByRole("group", { name: "New scene" })).toBeNull();
  });

  it("adds a scene to the lane that is double-clicked", async () => {
    show(days);
    await openLanes();
    // Far below the last lane still counts as the last lane.
    fireEvent.doubleClick(document.querySelector(".react-flow__pane")!, { clientX: 500, clientY: 3900 });
    const id = selected();
    expect(editor.state.project!.scenes[id]!.quest).toBe("qst_letter");
  });

  it("adds a quest, which gets a lane", async () => {
    show(readProject(samples.linear));
    await openLanes();
    expect(main().getByText("Every side quest gets a lane of its own.")).toBeTruthy();
    await userEvent.click(main().getByRole("button", { name: "New quest" }));
    expect(lane("New quest")).toBeTruthy();
    expect(part("Opens: New quest").getByText("From the start")).toBeTruthy();
  });
});
