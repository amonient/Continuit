import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Alert } from "../alerts/model";
import { editor } from "../editor/editor";
import { desktop, show } from "../test/desktop";
import { readProject, samples } from "../test/samples";
import type { Now, Played, Playthrough } from "./model";

const linear = readProject(samples.linear);

const pane = () => within(screen.getByRole("complementary", { name: "Simulator" }));
const state = () => within(screen.getByRole("navigation", { name: "Story state" }));
const click = (element: HTMLElement) => userEvent.click(element);

const played = (change: Partial<Played>): Played => ({
  moves: 0,
  events: [],
  eventsLeftOut: 0,
  now: { type: "noStart" },
  facts: [],
  ...change,
});

/** Stays at one moment, whatever is done, and remembers what was asked. */
function stayAt(change: Partial<Played>) {
  const asked: Playthrough[] = [];
  desktop.play = (playthrough) => {
    asked.push(playthrough);
    return played({ moves: playthrough.moves.length, ...change });
  };
  return asked;
}

const choice: Now = {
  type: "choice",
  scene: "scn_carriage",
  block: "blk_carriage_answer",
  options: ["opt_lie"],
};

describe("The simulator", () => {
  it("plays a new game, a move at a time, and steps back", async () => {
    const asked = stayAt({
      events: [
        { type: "scene", scene: "scn_platform" },
        { type: "line", scene: "scn_platform", block: "blk_platform_ines", problem: "dead" },
        { type: "changed", facts: [{ type: "item", id: "itm_letter", value: 1 }] },
      ],
      now: { type: "line", scene: "scn_platform", block: "blk_platform_ines", problem: "dead" },
    });
    show(linear);
    await click(screen.getByRole("button", { name: "Play" }));
    expect(await pane().findByText("You came. Take this, and don't open it.")).toBeTruthy();
    expect(pane().getByText("Ines is dead by now.")).toBeTruthy();
    expect(pane().getByText("Sealed letter: 1")).toBeTruthy();
    expect(pane().getByRole("button", { name: "Step back" })).toHaveProperty("disabled", true);

    await click(pane().getByRole("button", { name: "Continue" }));
    // Ready for the next one from the keyboard.
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Continue"));
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(asked.at(-1)!.moves).toHaveLength(2));
    await click(pane().getByRole("button", { name: "Step back" }));
    await waitFor(() => expect(asked.at(-1)!.moves).toEqual([{ type: "continue" }]));
    expect(asked[0]).toEqual({ scene: null, setup: [], moves: [] });
  });

  it("can be tried again when it could not play", async () => {
    stayAt({ now: choice });
    show(linear);
    for (const command of ["play", "check_story"]) {
      desktop.faults[command] = "fails";
      if (command === "check_story") act(() => editor.edit((p) => void (p.settings.name = "Other")));
      await click(screen.getByRole("button", { name: "Play" }));
      await click(pane().getByRole("button", { name: "Start again" }));
      expect((await pane().findByRole("alert")).textContent).toMatch(/^This could not be played/);
      desktop.faults = {};
      await click(pane().getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(pane().queryByRole("alert")).toBeNull());
    }
  });

  it("says what the limits of a number are, and keeps to them", async () => {
    const asked = stayAt({ now: choice });
    const stat = { id: "stt_x", name: "Nerve", min: 1, start: 2, max: 5 };
    show({ ...linear, world: { ...linear.world, stats: [stat] } });
    await click(screen.getByRole("button", { name: "Play" }));
    const nerve = state().getByRole("textbox", { name: "Nerve" });
    expect(state().getByText("1 to 5")).toBeTruthy();
    await userEvent.clear(nerve);
    await userEvent.type(nerve, "9");
    expect(state().getByRole("alert").textContent).toBe("At most 5.");
    await userEvent.clear(nerve);
    await userEvent.type(nerve, "4");
    await waitFor(() => expect(asked.at(-1)!.setup).toEqual([{ type: "stat", id: "stt_x", value: 4 }]));
    expect(JSON.stringify(asked)).not.toContain(":9");
  });

  it("says what happens when nobody picks in time", async () => {
    const project = structuredClone(linear);
    const answer = project.scenes["scn_carriage"]!.blocks[1]!;
    if (answer.type === "choice") answer.timeLimit = { seconds: 1, option: "opt_lie" };
    stayAt({ now: choice });
    show(project);
    await click(screen.getByRole("button", { name: "Play" }));
    expect(await pane().findByRole("button", { name: /Picked by itself after 1 second$/ })).toBeTruthy();
  });

  it("takes a typed answer, or one of those that there are", async () => {
    const project = structuredClone(linear);
    const answer = project.scenes["scn_carriage"]!.blocks[1]!;
    if (answer.type === "choice") answer.typed = true;
    const asked = stayAt({ now: choice });
    show(project);
    await click(screen.getByRole("button", { name: "Play" }));
    const input = await pane().findByLabelText("Your answer");
    await userEvent.type(input, "No idea{Enter}");
    expect(pane().getByText(/asked again/)).toBeTruthy();
    await userEvent.clear(input);
    await userEvent.type(input, "i had nothing better to do{Enter}");
    await waitFor(() =>
      expect(asked.at(-1)!.moves.at(-1)).toEqual({
        type: "pick",
        option: "opt_lie",
        typed: "i had nothing better to do",
      }),
    );
  });

  it("asks each question anew, also the same one again", async () => {
    const project = structuredClone(linear);
    const answer = project.scenes["scn_carriage"]!.blocks[1]!;
    if (answer.type === "choice") answer.typed = true;
    stayAt({ now: choice });
    show(project);
    await click(screen.getByRole("button", { name: "Play" }));
    const input = () => pane().findByLabelText<HTMLInputElement>("Your answer");
    await userEvent.type(await input(), "i had nothing better to do{Enter}");
    await waitFor(async () => expect((await input()).value).toBe(""));
  });

  it("starts at any scene, and shows which options are ruled out and why", async () => {
    const project = structuredClone(linear);
    const answer = project.scenes["scn_carriage"]!.blocks[1]!;
    if (answer.type === "choice") {
      answer.options[0]!.when = { type: "flag", flag: "flg_honest", is: true };
    }
    const asked = stayAt({ now: choice });
    show(project);
    act(() => editor.select({ kind: "scenes", id: "scn_carriage" }));
    await click(screen.getByRole("button", { name: "Play from here" }));
    const closed = await pane().findByRole("button", { name: /^Because .*Needs: Told Ines the truth on$/ });
    expect(closed).toHaveProperty("disabled", true);
    await click(pane().getByRole("button", { name: "I had nothing better to do." }));
    await waitFor(() =>
      expect(asked.at(-1)).toEqual({
        scene: "scn_carriage",
        setup: [],
        moves: [{ type: "pick", option: "opt_lie" }],
      }),
    );
  });

  it("rolls for what is up to chance, or does what the author wants to see", async () => {
    const project = structuredClone(linear);
    project.scenes["scn_carriage"]!.blocks.push({
      type: "chance",
      id: "blk_dark",
      outcomes: [
        { id: "out_lit", weight: 30, to: { scene: "scn_guard" } },
        { id: "out_dark", weight: 70, effects: [{ type: "setFlag", flag: "flg_honest", value: false }] },
      ],
    });
    const at = { scene: "scn_carriage", block: "blk_dark" };
    const asked = stayAt({
      events: [{ type: "chanced", ...at, outcome: "out_lit" }],
      now: { type: "chance", ...at },
    });
    show(project);
    await click(screen.getByRole("button", { name: "Play" }));
    expect(await pane().findByText("By chance: outcome 1 (30%)")).toBeTruthy();
    const random = vi.spyOn(Math, "random").mockReturnValue(0.9);
    await click(pane().getByRole("button", { name: "Roll" }));
    await waitFor(() => expect(asked.at(-1)!.moves).toEqual([{ type: "chance", outcome: "out_dark" }]));
    random.mockRestore();
    await click(pane().getByRole("button", { name: /^Outcome 1 \(30%\)/ }));
    await waitFor(() => expect(asked.at(-1)!.moves[1]).toEqual({ type: "chance", outcome: "out_lit" }));
  });

  it("says when play is back from a visit", async () => {
    stayAt({ events: [{ type: "scene", scene: "scn_guard" }, { type: "back", scene: "scn_carriage" }], now: choice });
    show(linear);
    await click(screen.getByRole("button", { name: "Play" }));
    const name = linear.scenes["scn_carriage"]!.name;
    expect(await pane().findByText(`Back in ${name}`)).toBeTruthy();
  });

  it("changes the state before the scene begins, and later as a move", async () => {
    const asked = stayAt({ now: choice });
    show(linear);
    await click(screen.getByRole("button", { name: "Play" }));
    const flag = await state().findByRole("switch", { name: "Told Ines the truth" });
    const on = { type: "flag", id: "flg_honest", value: true };
    await click(flag);
    await waitFor(() => expect(asked.at(-1)).toEqual({ scene: null, setup: [on], moves: [] }));

    await click(await pane().findByRole("button", { name: "I had nothing better to do." }));
    await waitFor(() => expect(asked.at(-1)!.moves).toHaveLength(1));
    await userEvent.selectOptions(state().getByRole("combobox", { name: "Ines status" }), "Dead");
    await userEvent.selectOptions(state().getByRole("combobox", { name: "Ines status" }), "Missing");
    // Changing the same thing twice is one step back.
    await waitFor(() =>
      expect(asked.at(-1)!.moves.slice(1)).toEqual([
        { type: "set", fact: { type: "npcStatus", id: "npc_ines", value: "missing" } },
      ]),
    );
    await click(pane().getByRole("button", { name: "Start again" }));
    await waitFor(() => expect(asked.at(-1)).toEqual({ scene: null, setup: [on], moves: [] }));
    await click(state().getByRole("button", { name: "Start without my changes" }));
    await waitFor(() => expect(asked.at(-1)!.setup).toEqual([]));
  });

  it("loads the broken moment from an alert", async () => {
    const alert: Alert = {
      place: { kind: "scenes", id: "scn_carriage", block: "blk_carriage_answer", part: "opt_lie" },
      severity: "broken",
      problem: { type: "softLock" },
      route: 0,
    };
    desktop.tried.alerts = [alert];
    desktop.route = { steps: [], after: { type: "goesOn" } };
    const moves = [{ type: "skip" }, { type: "pick", option: "opt_lie" }] as const;
    desktop.replay = { moves: [...moves], rest: [{ type: "continue" }] };
    const asked = stayAt({ now: { type: "nothingOpen" } });
    show(linear);
    act(() => editor.select({ kind: "scenes", id: "scn_carriage" }));
    await click(await screen.findByRole("button", { name: "Load in the simulator" }));
    expect(await pane().findByText(/^After picking “.+”, no ending can be reached\.$/)).toBeTruthy();
    expect(asked.at(-1)).toEqual({ scene: null, setup: [], moves });
    expect((await pane().findByRole("alert")).textContent).toContain("no scene is open");

    await click(pane().getByRole("button", { name: "Play on to where it gets stuck" }));
    await waitFor(() => expect(asked.at(-1)!.moves).toHaveLength(3));
    expect(pane().queryByRole("button", { name: "Play on to where it gets stuck" })).toBeNull();
  });

  it("goes on in the story as it is edited", async () => {
    const asked = stayAt({ now: choice });
    show(linear);
    await click(screen.getByRole("button", { name: "Play" }));
    await click(await pane().findByRole("button", { name: "Edit scene" }));
    expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_carriage" });
    expect(screen.queryByRole("complementary", { name: "Simulator" })).toBeNull();

    const before = asked.length;
    desktop.play = () => played({ now: { type: "noStart" } });
    act(() => editor.edit((p) => void delete p.settings.start));
    await click(screen.getByRole("button", { name: "Simulator" }));
    expect(await pane().findByText("There is no scene to start in.")).toBeTruthy();
    expect(asked.length).toBe(before);

    await click(screen.getByRole("button", { name: "Stop playing" }));
    expect(screen.getByRole("complementary", { name: "Inspector" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Simulator" })).toBeNull();
  });

  it("copes with something being removed while it is shown", async () => {
    stayAt({ now: choice, facts: [{ type: "flag", id: "flg_honest", value: true }] });
    show(linear);
    await click(screen.getByRole("button", { name: "Play" }));
    expect(await state().findByRole("switch", { name: "Told Ines the truth" })).toBeTruthy();
    act(() =>
      editor.edit((p) => {
        p.world.flags = [];
        p.world.npcs = [];
        delete p.scenes["scn_carriage"];
      }),
    );
    expect(state().queryByRole("switch", { name: "Told Ines the truth" })).toBeNull();
    expect(pane().getByRole("heading", { name: "Untitled" })).toBeTruthy();
  });

  it("says when an edit has cut the playthrough short, and plays on from there", async () => {
    const asked = stayAt({ now: choice });
    show(linear);
    await click(screen.getByRole("button", { name: "Play" }));
    const lie = () => pane().findByRole("button", { name: "I had nothing better to do." });
    await click(await lie());
    await click(await lie());
    await waitFor(() => expect(asked.at(-1)!.moves).toHaveLength(2));
    stayAt({ now: choice, moves: 1 });
    act(() => editor.edit((p) => void (p.settings.lastDay = 3)));
    expect(await pane().findByText(/^The story has changed/)).toBeTruthy();
    const after = stayAt({ now: choice });
    await click(await lie());
    await waitFor(() => expect(after.at(-1)!.moves).toHaveLength(2));
    expect(pane().queryByText(/^The story has changed/)).toBeNull();
  });
});
