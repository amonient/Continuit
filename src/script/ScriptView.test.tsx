import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { editor } from "../editor/editor";
import type { Project } from "../story/model";
import { blank, show } from "../test/desktop";

const line = (id: string, text: string, rest = {}) => ({
  type: "dialogue" as const, id, speaker: { npc: "npc_mara" }, text, ...rest,
});

const story: Project = {
  ...blank,
  world: {
    ...blank.world,
    chapters: [{ id: "cha_one", name: "Arrival" }],
    npcs: [{ id: "npc_mara", name: "Mara" }],
    items: [{ id: "itm_rope", name: "Rope" }],
  } as unknown as Project["world"],
  scenes: {
    scn_first: {
      name: "Harbour",
      chapter: "cha_one",
      blocks: [
        line("blk_a", "You have {itm_rope} ropes.", { emotion: "tired" }),
        line("blk_b", "Well?"),
        {
          type: "choice",
          id: "blk_c",
          prompt: "What now?",
          options: [{ id: "opt_a", text: "Go in", to: { scene: "scn_inn" } }, { id: "opt_b", text: "Leave", to: "leave" }],
        },
      ],
    },
    scn_inn: { name: "Inn", blocks: [line("blk_d", "Close the door.")] },
  },
};

async function open() {
  show(story);
  const user = userEvent.setup();
  await user.click(within(screen.getByRole("group", { name: "Map view" })).getByRole("button", { name: "Script" }));
  const view = within(screen.getByRole("region", { name: "The whole script" }));
  const scene = (name: string) => within(view.getByRole("region", { name }));
  return { user, view, scene };
}

const texts = (id: string) =>
  editor.state.project!.scenes[id]!.blocks.map((block) => (block.type === "dialogue" ? block.text : block.type));

test("the whole script is on one page, in reading order", async () => {
  const { view, scene } = await open();
  expect(view.getAllByRole("heading").map(({ textContent }) => textContent)).toEqual([
    "Arrival", "Harbour", "Other scenes", "Inn",
  ]);
  const harbour = scene("Harbour");
  expect(harbour.getAllByRole("textbox").map((field) => (field as HTMLInputElement).value)).toEqual([
    "You have {Rope} ropes.", "Well?", "What now?", "Go in", "Leave",
  ]);
  expect(harbour.getAllByRole<HTMLInputElement>("combobox", { name: "Speaker" })[0]!.value).toBe("Mara");
  expect(harbour.getByText("tired")).toBeTruthy();
});

test("what is written there goes in the story", async () => {
  const { user, scene } = await open();
  const harbour = scene("Harbour");
  await user.type(harbour.getAllByRole("textbox", { name: "Line" })[0]!, " And {{rope}");
  await user.type(harbour.getByRole("textbox", { name: "Option 1" }), "side");
  await user.type(harbour.getByRole("textbox", { name: "Prompt" }), "?");
  const [first, , choice] = editor.state.project!.scenes["scn_first"]!.blocks;
  expect(first).toMatchObject({ text: "You have {itm_rope} ropes. And {itm_rope}", emotion: "tired" });
  expect(choice).toMatchObject({ prompt: "What now??", options: [{ text: "Go inside" }, { text: "Leave" }] });
  // All that was typed in one field is one step.
  editor.undo();
  editor.undo();
  expect(editor.state.project!.scenes["scn_first"]!.blocks[2]).toMatchObject({ options: [{ text: "Go in" }, {}] });
});

test("writing in a scene opens it on the right", async () => {
  const { user, scene } = await open();
  await user.click(scene("Inn").getByRole("textbox", { name: "Line" }));
  expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_inn" });
  // Where an option leads can be followed.
  await user.click(scene("Harbour").getByRole("button", { name: "Inn" }));
  expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_inn" });
  await user.click(scene("Harbour").getByRole("button", { name: "Harbour" }));
  expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_first" });
});

test("lines are added and taken away without the mouse", async () => {
  const { user, scene } = await open();
  const harbour = scene("Harbour");
  await user.click(harbour.getAllByRole("textbox", { name: "Line" })[0]!);
  await user.keyboard("{Control>}{Enter}{/Control}");
  await user.keyboard("New");
  expect(texts("scn_first")).toEqual(["You have {itm_rope} ropes.", "New", "Well?", "choice"]);
  expect(editor.state.project!.scenes["scn_first"]!.blocks[1]).toMatchObject({ speaker: { npc: "npc_mara" } });
  await user.keyboard("{Backspace}{Backspace}{Backspace}");
  expect(texts("scn_first")).toHaveLength(4);
  await user.keyboard("{Backspace}");
  expect(texts("scn_first")).toEqual(["You have {itm_rope} ropes.", "Well?", "choice"]);
  expect((document.activeElement as HTMLTextAreaElement).value).toBe("You have {Rope} ropes.");
  await user.click(scene("Inn").getByRole("button", { name: "Add line" }));
  await user.keyboard("Last");
  expect(texts("scn_inn")).toEqual(["Close the door.", "Last"]);
});

test("an empty line that has more to it is not taken away", async () => {
  const { user, scene } = await open();
  const first = scene("Harbour").getAllByRole("textbox", { name: "Line" })[0]!;
  await user.clear(first);
  await user.type(first, "{Backspace}");
  // It has an emotion.
  expect(texts("scn_first")).toEqual(["", "Well?", "choice"]);
  // Nor is it when the key is only held down.
  const second = scene("Harbour").getAllByRole("textbox", { name: "Line" })[1]!;
  await user.clear(second);
  fireEvent.keyDown(second, { key: "Backspace", repeat: true });
  expect(texts("scn_first")).toEqual(["", "", "choice"]);
});

test("searching steps through the lines that have it", async () => {
  const { user, view } = await open();
  await user.keyboard("{Control>}f{/Control}");
  await user.keyboard("o");
  await user.clear(screen.getByRole("searchbox", { name: "Search the script" }));
  await user.type(screen.getByRole("searchbox", { name: "Search the script" }), "rope");
  expect(await view.findByText("1 text")).toBeTruthy();
  await user.keyboard("{Enter}");
  expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_first" });
  await user.clear(screen.getByRole("searchbox", { name: "Search the script" }));
  await user.type(screen.getByRole("searchbox", { name: "Search the script" }), "door");
  await user.keyboard("{Enter}");
  expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_inn" });
});

test("a story without scenes says so, and scenes can come and go", async () => {
  const { view } = await open();
  act(() => editor.edit((p) => void delete p.scenes["scn_inn"]));
  expect(view.queryByRole("region", { name: "Inn" })).toBeNull();
  act(() => editor.edit((p) => void (p.scenes = {})));
  expect(view.getByText(/no scenes yet/)).toBeTruthy();
});
