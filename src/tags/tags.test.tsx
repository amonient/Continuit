import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { editor } from "../editor/editor";
import { cardHeight, tagsHeight } from "../story/arrange";
import { leastUsed } from "../story/create";
import type { Project } from "../story/model";
import { blank, show } from "../test/desktop";

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(4000);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(2000);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 4000, 2000));
  return () => vi.restoreAllMocks();
});

const story: Project = {
  ...blank,
  world: { ...blank.world, tags: [{ id: "tag_art", name: "Needs art", color: "purple" }] },
  scenes: {
    scn_first: { name: "Opening", blocks: [], next: { scene: "scn_end" } },
    scn_end: { name: "Dawn", tags: ["tag_art", "tag_gone"], blocks: [], next: "ending" },
  },
};
const inspector = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const card = (name: string) => within(screen.getByRole("main")).getByRole("group", { name });
const select = (kind: "scenes" | "tags", id: string) => act(async () => editor.select({ kind, id }));
const project = () => editor.state.project!;

test("a scene gets tags that there are, and new ones in one step", async () => {
  show(story);
  await select("scenes", "scn_first");
  const field = () => inspector().getByRole("combobox", { name: "Add a tag" });
  await userEvent.click(field());
  await userEvent.click(inspector().getByRole("option", { name: "Needs art" }));
  expect(project().scenes.scn_first!.tags).toEqual(["tag_art"]);
  expect(within(card("Opening")).getByText("Needs art")).toBeTruthy();

  // One that it has already is not made again.
  await userEvent.click(field());
  await userEvent.type(field(), "needs art{Enter}");
  expect(project().world.tags).toHaveLength(1);

  await userEvent.click(field());
  await userEvent.type(field(), "Draft{Enter}");
  const made = project().world.tags[1]!;
  expect(made).toMatchObject({ name: "Draft", color: "teal" });
  expect(project().scenes.scn_first!.tags).toEqual(["tag_art", made.id]);
  act(() => editor.undo());
  expect(project().world.tags).toHaveLength(1);
  expect(project().scenes.scn_first!.tags).toEqual(["tag_art"]);

  await userEvent.click(inspector().getByRole("button", { name: "Take off Needs art" }));
  expect(project().scenes.scn_first!.tags).toEqual([]);
});

test("choosing a tag points out its scenes, and deleting it takes it off them", async () => {
  show(story);
  await userEvent.click(screen.getByRole("button", { name: /^Tags/ }));
  await userEvent.click(within(screen.getByRole("navigation", { name: "Project and world" })).getByTitle("Needs art"));
  expect(card("Opening").classList.contains("dim")).toBe(true);
  expect(within(card("Dawn")).getByText("Tagged")).toBeTruthy();
  await userEvent.click(inspector().getByRole("radio", { name: "Brown" }));
  expect(project().world.tags[0]!.color).toBe("brown");
  await userEvent.click(inspector().getByRole("button", { name: "Delete tag" }));
  expect(project().world.tags).toEqual([]);
  expect(project().scenes.scn_end!.tags).toEqual(["tag_gone"]);
});

test("a tag that is gone can be taken off", async () => {
  show(story);
  await select("scenes", "scn_end");
  await userEvent.click(inspector().getByRole("button", { name: "Take off missing tag" }));
  expect(project().scenes.scn_end!.tags).toEqual(["tag_art"]);
  expect(inspector().queryByRole("button", { name: "Take off missing tag" })).toBeNull();
});

test("there is room for them on the map, and new ones look different", () => {
  const { scn_end } = story.scenes;
  expect(cardHeight(scn_end!) - cardHeight({ ...scn_end!, tags: [] })).toBe(tagsHeight);
  expect(leastUsed(["purple", "teal"])).toBe("pink");
  expect(leastUsed(["purple", "teal", "pink", "olive", "brown", "slate", "purple"])).toBe("teal");
});
