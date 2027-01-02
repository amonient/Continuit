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

test("what the player types can be remembered, and shown elsewhere", async () => {
  show({
    ...blank,
    scenes: {
      scn_a: {
        name: "A",
        blocks: [
          { type: "choice", id: "blk_a", options: [{ id: "opt_a", text: "" }, { id: "opt_b", text: "" }] },
          { type: "dialogue", id: "blk_b", speaker: "narrator", text: "" },
        ],
      },
    },
    layout: { scenes: { scn_a: { x: 0, y: 0 } } },
  });
  act(() => editor.select({ kind: "scenes", id: "scn_a" }));
  await toggle();
  const remember = () => inspector().getByRole("combobox", { name: "Remember what they type as" });
  await userEvent.click(remember());
  await userEvent.type(document.activeElement!, "Ship");
  await userEvent.click(screen.getByRole("option", { name: /Ship/ }));
  const [answer] = editor.state.project!.world.answers;
  expect(answer!.name).toBe("Ship");
  // There is nothing to get wrong about a name.
  expect(choice()).toMatchObject({ keep: answer!.id, options: [{ anyOther: true, to: "continue" }] });
  expect(inspector().getByText("Any answer")).toBeTruthy();

  await userEvent.click(inspector().getByPlaceholderText(/says|said/i));
  await userEvent.paste("The {Ship} sails.");
  expect(editor.state.project!.scenes.scn_a!.blocks[1]).toMatchObject({ text: `The {${answer!.id}} sails.` });

  // As a choice between options there is nothing to remember.
  await toggle();
  expect(choice().keep).toBeUndefined();
});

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

test.each([
  ["the only way on", [{ to: { scene: "scn_b" } }, {}], [{ anyOther: true, to: { scene: "scn_b" } }]],
  [
    "more than one",
    [{ to: { scene: "scn_b" } }, { to: { scene: "scn_a" } }],
    [{ to: { scene: "scn_b" } }, { anyOther: true, to: { scene: "scn_a" } }],
  ],
] as const)("remembering what is typed does not lose where answers lead: %s", async (_, before, after) => {
  const options = before.map((option, index) => ({ id: `opt_${index}`, text: "", ...option }));
  show({
    ...blank,
    world: { ...blank.world, answers: [{ id: "ans_ship", name: "Ship" }] },
    scenes: {
      scn_a: { name: "A", blocks: [{ type: "choice", id: "blk_a", options }] },
      scn_b: { name: "B", blocks: [] },
    },
  });
  act(() => editor.select({ kind: "scenes", id: "scn_a" }));
  await toggle();
  await userEvent.click(inspector().getByRole("combobox", { name: "Remember what they type as" }));
  await userEvent.click(screen.getByRole("option", { name: "Ship" }));
  expect(choice().keep).toBe("ans_ship");
  expect(choice().options).toHaveLength(after.length);
  expect(choice().options).toMatchObject(after);
});
