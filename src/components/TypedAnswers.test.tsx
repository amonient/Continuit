import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { editor } from "../editor/editor";
import type { ChoiceBlock } from "../story/model";
import { blank, show } from "../test/desktop";

const inspector = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const choice = () => editor.state.project!.scenes.scn_a!.blocks[0] as ChoiceBlock;
const click = (name: string) => userEvent.click(inspector().getByRole("button", { name }));
const toggle = () => userEvent.click(inspector().getByLabelText("The player types the answer"));

test("a choice can ask the player to type, and back", async () => {
  const options = [
    { id: "opt_lamp", text: "lantern" },
    { id: "opt_empty", text: "" },
  ];
  show({
    ...blank,
    scenes: { scn_a: { name: "A", blocks: [{ type: "choice", id: "blk_a", options }] } },
    layout: { scenes: { scn_a: { x: 0, y: 0 } } },
  });
  act(() => editor.select({ kind: "scenes", id: "scn_a" }));
  await toggle();
  // The empty one that a new choice has is for everything else.
  expect(choice()).toMatchObject({ typed: true, options: [{ id: "opt_lamp" }, { id: "opt_empty", anyOther: true }] });
  expect(inspector().getByLabelText("Answer 1")).toBeTruthy();
  expect(inspector().queryByText(/asked again/)).toBeNull();

  await click("Remove any other answer");
  expect(choice().options).toHaveLength(1);
  expect(inspector().getByText("Until then, the player is asked again.")).toBeTruthy();
  await click("Say what any other answer does");
  expect(choice().options[1]).toMatchObject({ text: "", anyOther: true });
  await click("Add a time limit");
  expect(choice().timeLimit!.option).toBe(choice().options[1]!.id);

  await toggle();
  expect(choice().typed).toBeUndefined();
  expect(choice().options[1]!.anyOther).toBeUndefined();
});
