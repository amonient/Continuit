import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { editor } from "../editor/editor";
import type { Project } from "../story/model";
import { blank, show } from "../test/desktop";

const scene = (name: string, rest = {}) => ({ name, blocks: [], ...rest });
const story = {
  ...blank,
  world: {
    ...blank.world,
    chapters: [{ id: "cha_one", name: "Arrival" }, { id: "cha_two", name: "Night" }],
    quests: [{ id: "qst_a", name: "Lanterns" }],
    tags: [{ id: "tag_d", name: "draft", color: "teal" }, { id: "tag_x", name: "art", color: "red" }],
  },
  settings: { ...blank.settings, start: "scn_a" },
  scenes: {
    scn_a: scene("Attic", { chapter: "cha_one", tags: ["tag_d"] }),
    scn_b: scene("Barn", { chapter: "cha_one", tags: ["tag_d", "tag_x"] }),
    scn_c: scene("Cellar", { chapter: "cha_two", tags: ["tag_d"], next: { scene: "scn_b" } }),
    scn_d: scene("Dock"),
  },
} as unknown as Project;

const now = () => editor.state.project!.scenes;
const drawer = () => within(screen.getByRole("navigation", { name: "Project and world" }));
const inspector = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const row = (name: string) => drawer().getByRole("button", { name });
const choose = (...ids: string[]) => act(() => editor.selectScenes(ids));

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(4000);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(2000);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 4000, 2000));
});
afterEach(() => vi.restoreAllMocks());

test("scenes are picked in the list with Ctrl and Shift", async () => {
  show(story);
  const user = userEvent.setup();
  await user.click(row("Attic"));
  await user.keyboard("{Control>}");
  await user.click(row("Dock"));
  await user.keyboard("{/Control}");
  expect(editor.state.selection).toEqual({ kind: "several", ids: ["scn_a", "scn_d"] });
  expect(row("Dock").getAttribute("aria-current")).toBe("true");
  expect(inspector().getByRole("heading", { name: "2 scenes" })).toBeTruthy();
  // The last one left is a scene like any other.
  await user.keyboard("{Control>}");
  await user.click(row("Attic"));
  await user.keyboard("{/Control}");
  expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_d" });
  // From the last one clicked to this one. Chapters in between are no scenes.
  await user.click(row("Barn"));
  await user.keyboard("{Shift>}");
  await user.click(row("Dock"));
  expect(editor.state.selection).toEqual({ kind: "several", ids: ["scn_b", "scn_c", "scn_d"] });
  await user.click(row("Attic"));
  await user.keyboard("{/Shift}");
  expect(editor.state.selection).toEqual({ kind: "several", ids: ["scn_a", "scn_b"] });
});

test("scenes are picked on the map with Ctrl", async () => {
  show(story);
  const user = userEvent.setup();
  const card = (name: string) => within(screen.getByRole("main")).getByRole("group", { name });
  fireEvent.click(card("Attic"));
  await user.keyboard("{Control>}");
  fireEvent.click(card("Dock"), { ctrlKey: true });
  fireEvent.click(card("Barn"), { ctrlKey: true });
  expect(editor.state.selection).toEqual({ kind: "several", ids: ["scn_a", "scn_d", "scn_b"] });
  fireEvent.click(card("Dock"), { ctrlKey: true });
  await user.keyboard("{/Control}");
  expect(editor.state.selection).toEqual({ kind: "several", ids: ["scn_a", "scn_b"] });
  // Without it, only the one that is clicked is left.
  fireEvent.click(card("Barn"));
  expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_b" });
  fireEvent.click(card("Dock"));
  expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_d" });
});

test("everything that a search finds can be picked", async () => {
  show(story);
  const user = userEvent.setup();
  await user.type(screen.getByRole("searchbox", { name: "Search scenes" }), "a");
  await user.click(await screen.findByRole("button", { name: "Pick all" }));
  expect(editor.state.selection).toEqual({ kind: "several", ids: ["scn_a", "scn_b", "scn_c"] });
});

test("a chapter, quest and way of taking part go to all of them, in one step", async () => {
  show(story);
  const user = userEvent.setup();
  choose("scn_a", "scn_b", "scn_c");
  const chapter = inspector().getByRole<HTMLInputElement>("combobox", { name: "chapter" });
  expect(chapter.value).toBe("Different ones");
  const before = editor.state.project;
  await user.click(chapter);
  await user.click(screen.getByRole("option", { name: "Night" }));
  expect(Object.values(now()).map(({ chapter }) => chapter)).toEqual(["cha_two", "cha_two", "cha_two", undefined]);
  expect(chapter.value).toBe("Night");
  act(() => editor.undo());
  expect(editor.state.project).toBe(before);
  await user.click(inspector().getByRole("combobox", { name: "chapter" }));
  await user.click(screen.getByRole("option", { name: "None" }));
  expect(now()["scn_c"]).not.toHaveProperty("chapter");
  // Something new can be made for them.
  const quest = inspector().getByRole("combobox", { name: /quest/ });
  await user.click(quest);
  await user.type(quest, "Kites{Enter}");
  const made = editor.state.project!.world.quests[1]!;
  expect(made.name).toBe("Kites");
  expect([now()["scn_a"]!.quest, now()["scn_c"]!.quest, now()["scn_d"]!.quest]).toEqual([made.id, made.id, undefined]);
  await user.selectOptions(inspector().getByRole("combobox", { name: "How NPCs take part" }), "flashback");
  expect(now()["scn_b"]!.presence).toBe("flashback");
});

test("tags go on or come off all of them, and leave the others alone", async () => {
  show(story);
  const user = userEvent.setup();
  choose("scn_a", "scn_b");
  expect(inspector().getByText("On 1 of 2")).toBeTruthy();
  await user.click(inspector().getByRole("button", { name: "Put art on all" }));
  expect(now()["scn_a"]!.tags).toEqual(["tag_d", "tag_x"]);
  expect(now()["scn_b"]!.tags).toEqual(["tag_d", "tag_x"]);
  await user.click(inspector().getByRole("button", { name: "Take off draft" }));
  expect([now()["scn_a"]!.tags, now()["scn_b"]!.tags, now()["scn_c"]!.tags]).toEqual([["tag_x"], ["tag_x"], ["tag_d"]]);
  const add = inspector().getByRole("combobox", { name: "Add a tag" });
  await user.click(add);
  await user.type(add, "music{Enter}");
  const { id } = editor.state.project!.world.tags[2]!;
  expect(now()["scn_b"]!.tags).toEqual(["tag_x", id]);
});

test("deleting them says what still leads there from elsewhere", async () => {
  show(story);
  const user = userEvent.setup();
  choose("scn_b", "scn_c");
  // Only one of the two leads to the other.
  await user.click(inspector().getByRole("button", { name: "Delete 2 scenes" }));
  expect(Object.keys(now())).toEqual(["scn_a", "scn_d"]);
  expect(editor.state.selection).toBeNull();
  act(() => editor.undo());
  expect(editor.state.selection).toEqual({ kind: "several", ids: ["scn_b", "scn_c"] });
  choose("scn_a", "scn_b");
  await user.click(inspector().getByRole("button", { name: "Delete 2 scenes" }));
  const dialog = within(screen.getByRole("dialog", { name: "Delete 2 scenes?" }));
  expect(dialog.getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["Cellar", "Project settings"]);
  await user.click(dialog.getByRole("button", { name: "Delete 2 scenes" }));
  expect(Object.keys(now())).toEqual(["scn_c", "scn_d"]);
  expect(editor.state.project!.settings.start).toBeUndefined();
});

test("what is left stays picked when one of them goes", () => {
  show(story);
  choose("scn_a", "scn_b", "scn_d");
  act(() => editor.edit((p) => void delete p.scenes["scn_d"]));
  expect(editor.state.selection).toEqual({ kind: "several", ids: ["scn_a", "scn_b"] });
  act(() => editor.edit((p) => void delete p.scenes["scn_b"]));
  expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_a" });
});
