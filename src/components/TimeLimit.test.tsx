import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { editor } from "../editor/editor";
import { copyBlocks } from "../story/copy";
import type { ChoiceBlock } from "../story/model";
import { blank, show } from "../test/desktop";

const inspector = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const choice = () => editor.state.project!.scenes.scn_a!.blocks[0] as ChoiceBlock;
const click = (name: string) => userEvent.click(inspector().getByRole("button", { name }));

test("a choice can have a time limit, and keeps it when its options change", async () => {
  const options = [
    { id: "opt_go", text: "*Go*" },
    { id: "opt_stay", text: "Say nothing", when: { type: "day" as const, compare: "==" as const, value: 1 } },
  ];
  show({
    ...blank,
    scenes: { scn_a: { name: "A", blocks: [{ type: "choice", id: "blk_a", options }] } },
    layout: { scenes: { scn_a: { x: 0, y: 0 } } },
  });
  act(() => editor.select({ kind: "scenes", id: "scn_a" }));
  await click("Add a time limit");
  expect(choice().timeLimit).toEqual({ seconds: 10, option: "opt_stay" });
  expect(inspector().getByText(/all the time they want/)).toBeTruthy();

  const seconds = inspector().getByLabelText("Seconds");
  await userEvent.clear(seconds);
  // Half-typed, and never nothing.
  expect(choice().timeLimit!.seconds).toBe(10);
  await userEvent.type(seconds, "8");
  await userEvent.selectOptions(inspector().getByLabelText("When time is up, pick"), "1. Go");
  expect(choice().timeLimit).toEqual({ seconds: 8, option: "opt_go" });
  expect(inspector().queryByText(/all the time they want/)).toBeNull();

  // A copy picks its own option.
  const [copy] = copyBlocks([choice()]) as [ChoiceBlock];
  expect(copy.timeLimit).toEqual({ seconds: 8, option: copy.options[0]!.id });
  expect(copy.options[0]!.id).not.toBe("opt_go");

  await click("Remove option 1");
  expect(choice().timeLimit).toEqual({ seconds: 8, option: "opt_unset" });
  expect(inspector().getByLabelText<HTMLSelectElement>("When time is up, pick").selectedOptions[0]!.text).toBe(
    "Choose an option",
  );
  await click("Remove time limit");
  expect(choice().timeLimit).toBeUndefined();
});
