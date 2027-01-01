import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { editor } from "../editor/editor";
import { save } from "../editor/session";
import { blank, desktop, show } from "../test/desktop";
import { readProject, samples } from "../test/samples";
import { arrange, carryNotes } from "../story/arrange";
import { sceneAt } from "./Overview";

const sample = readProject(samples.linear);
/** All of it to the right of and below where the map starts out. */
const linear = {
  ...sample,
  layout: {
    scenes: Object.fromEntries(
      Object.entries(sample.layout.scenes).map(([id, { x, y }]) => [id, { x, y: y + 500 }]),
    ),
  },
};
const map = () => within(screen.getByRole("main"));
const card = (name: string) => map().getByRole("group", { name });
const isDim = (name: string) => card(name).classList.contains("dim");
const found = () => map().getByRole("status").textContent;

// Only scenes on the screen are drawn, and nothing has a size in jsdom.
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(4000);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(2000);
  const size = new DOMRect(0, 0, 4000, 2000);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(size);
});
afterEach(() => vi.restoreAllMocks());

// Dragging, panning and zooming need a real browser, and are checked there.
describe("Story map", () => {
  it("shows every scene with its ways out", () => {
    show(linear);
    expect(map().getAllByRole("group", { name: /./ }).length).toBeGreaterThanOrEqual(8);
    const guard = within(card("Tickets, please"));
    expect(guard.getByText("If Sealed letter ≥ 1")).toBeTruthy();
    expect(guard.getByText("Otherwise")).toBeTruthy();
  });

  it("points out the scenes that use something", async () => {
    show(linear);
    const drawer = within(screen.getByRole("navigation", { name: "Project and world" }));
    await userEvent.click(drawer.getByRole("button", { name: /^Items/ }));
    await userEvent.click(drawer.getByRole("button", { name: "Sealed letter" }));
    expect(found()).toMatch(/^Sealed letter: \d scenes$/);
    expect(within(card("Platform nine")).getByText("Changes")).toBeTruthy();
    expect(within(card("Tickets, please")).getByText("Checks")).toBeTruthy();
    expect(isDim("Dawn")).toBe(true);

    // Looking at one of them keeps the rest pointed out.
    await userEvent.click(map().getByRole("button", { name: "Next scene" }));
    expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_platform" });
    expect(isDim("Dawn")).toBe(true);
    await userEvent.click(map().getByRole("button", { name: "Stop pointing out" }));
    expect(isDim("Dawn")).toBe(false);
  });

  it("searches the script and steps through what it finds", async () => {
    show(linear);
    await userEvent.keyboard("{Control>}f{/Control}");
    await userEvent.keyboard("you waited");
    expect(found()).toBe("1 scene");
    expect(isDim("Dawn")).toBe(false);
    expect(isDim("Platform nine")).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_dawn" });
    await userEvent.keyboard("{Escape}");
    expect(isDim("Platform nine")).toBe(false);
  });

  it("follows edits as they are made", () => {
    show(linear);
    fireEvent.change(
      within(screen.getByRole("complementary")).getByLabelText("Name"),
      { target: { value: "Platform ten" } },
    );
    expect(card("Platform ten")).toBeTruthy();
    act(() => editor.undo());
    expect(card("Platform nine")).toBeTruthy();
  });

  it("adds a scene where it is double-clicked, and tidies in one step", async () => {
    show(linear);
    fireEvent.doubleClick(document.querySelector(".react-flow__pane")!);
    expect(Object.keys(editor.state.project!.scenes)).toHaveLength(9);
    expect(card("New scene")).toBeTruthy();
    const before = editor.state.project!;
    await userEvent.click(map().getByRole("button", { name: "Tidy" }));
    expect(editor.state.project!.layout).not.toEqual(before.layout);
    act(() => editor.undo());
    expect(editor.state.project).toBe(before);
  });

  it("has notes to write, recolour and delete", async () => {
    show(linear);
    await userEvent.click(map().getByRole("button", { name: "Add note" }));
    const notes = () => editor.state.project!.layout.notes!;
    expect(document.activeElement).toBe(map().getByLabelText("Note"));
    await userEvent.type(map().getByLabelText("Note"), "Act one");
    expect(notes()).toMatchObject([{ text: "Act one", width: 240, color: "purple" }]);
    // A note is about no scene.
    expect(editor.state.selection).toBeNull();
    await userEvent.click(map().getByRole("radio", { name: "Teal" }));
    expect(notes()[0]!.color).toBe("teal");
    await userEvent.click(map().getByRole("button", { name: "Delete note" }));
    expect(notes()).toEqual([]);
    act(() => editor.undo());
    expect(map().getByLabelText<HTMLTextAreaElement>("Note").value).toBe("Act one");
  });

  it("finds words in notes as well as in scenes", async () => {
    const at = { y: 900, width: 200, height: 100, color: "teal" } as const;
    const notes = [{ id: "stk_a", x: -4000, ...at, text: "You WAITED: redo" }, { id: "stk_b", x: 400, ...at, text: "Act two" }];
    show({ ...linear, layout: { ...linear.layout, notes } });
    const isFaded = (text: string) => map().getByDisplayValue(text).closest(".react-flow__node")!.classList.contains("dim");
    await userEvent.type(map().getByLabelText("Search scenes"), "you waited");
    expect(found()).toBe("1 scene, 1 note");
    expect(isFaded("Act two")).toBe(true);
    // From left to right, and around again. The note is off the screen until then.
    await userEvent.keyboard("{Enter}");
    expect(editor.state.selection).toBeNull();
    await waitFor(() => expect(map().getByRole("button", { name: "Delete note" })).toBeTruthy());
    expect(isFaded("You WAITED: redo")).toBe(false);
    await userEvent.keyboard("{Enter}");
    expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_dawn" });
    await userEvent.keyboard("{Enter}");
    expect(editor.state.selection).toBeNull();
    await userEvent.clear(map().getByLabelText("Search scenes"));
    await userEvent.type(map().getByLabelText("Search scenes"), "act two");
    expect(found()).toBe("1 note");
    await userEvent.keyboard("{Escape}");
    expect(isFaded("Act two")).toBe(false);
  });

  it("tidies notes along with the scenes they are about", () => {
    const { x, y } = linear.layout.scenes["scn_dawn"]!;
    const note = { id: "stk_a", x: x + 10, y: y - 150, width: 200, height: 100, color: "teal" } as const;
    const project = { ...linear, layout: { ...linear.layout, notes: [note] } };
    const to = arrange(project);
    const at = to.get("scn_dawn")!;
    expect(carryNotes(project, to)).toEqual([{ ...note, x: at.x + 10, y: at.y - 150 }]);
    expect(carryNotes({ ...project, scenes: {} }, new Map())).toEqual([note]);
    expect(carryNotes(linear, to)).toBeUndefined();
  });

  it("knows which scene is under the mouse from far away", () => {
    const { x, y } = linear.layout.scenes["scn_dawn"]!;
    expect(sceneAt(linear.scenes, linear.layout.scenes, { x: x + 5, y: y + 5 })).toBe("scn_dawn");
    expect(sceneAt(linear.scenes, linear.layout.scenes, { x: x - 5, y: y + 5 })).toBeUndefined();
  });

  it("does not save places it made up until something is edited", async () => {
    show(blank);
    expect(editor.state.save.state).toBe("saved");
    await act(async () => void (await save()));
    expect(desktop.saves).toHaveLength(0);
    act(() => editor.edit((p) => void (p.settings.name = "Edited")));
    await act(async () => void (await save()));
    expect(desktop.saves[0]!.project.layout.scenes).toHaveProperty("scn_first");
  });
});
