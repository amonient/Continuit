import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { editor } from "../editor/editor";
import { show } from "../test/desktop";
import { readProject, samples } from "../test/samples";

const panel = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const text = () => JSON.stringify(editor.state.project);

test("replaces all in one step, and one at a time", async () => {
  show(readProject(samples.hub));
  const before = editor.state.project;
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Find and replace" }));
  expect(document.activeElement).toBe(panel().getByLabelText("Find"));
  expect(panel().getByRole<HTMLButtonElement>("button", { name: "Replace all" }).disabled).toBe(true);
  await user.keyboard("odile");
  await user.type(panel().getByLabelText("Replace with"), "Bettina");
  const places = (await panel().findAllByRole("listitem")).length;
  expect(places).toBeGreaterThan(3);
  expect(panel().getByRole("status").textContent).toMatch(new RegExp(`^Found \\d+ times, in ${places} places\\.$`));

  // The next one is ready for the keyboard.
  const buttons = () => panel().getAllByRole("button", { name: /^Replace in/ });
  await user.click(buttons()[1]!);
  expect(buttons()).toHaveLength(places - 1);
  expect(document.activeElement).toBe(buttons()[1]);
  expect(panel().getByRole("status").textContent).toMatch(/^\d+ replaced/);
  await user.click(panel().getByRole("button", { name: "Replace all" }));
  expect(text()).not.toMatch(/Odile/);
  expect(text()).toContain("Bettina");

  fireEvent.keyDown(window, { key: "z", ctrlKey: true });
  fireEvent.keyDown(window, { key: "z", ctrlKey: true });
  expect(editor.state.project).toBe(before);
  await waitFor(() => expect(buttons()).toHaveLength(places));
});

test("starts with what is selected, and waits while the author looks at a scene", async () => {
  show(readProject(samples.hub));
  const user = userEvent.setup();
  const name = panel().getAllByRole<HTMLInputElement>("textbox")[0]!;
  const word = name.value.split(" ")[0]!;
  name.focus();
  name.setSelectionRange(0, word.length);
  await user.keyboard("{Control>}h{/Control}");
  expect(panel().getByLabelText<HTMLInputElement>("Find").value).toBe(word);
  await user.click((await panel().findAllByRole("button", { name: "Festival eve" }))[0]!);
  expect(editor.state.selection).toMatchObject({ kind: "scenes" });
  await user.keyboard("{Control>}h{/Control}");
  expect(panel().getByLabelText<HTMLInputElement>("Find").value).toBe(word);
  await user.clear(panel().getByLabelText("Find"));
  await user.type(panel().getByLabelText("Find"), "zzz");
  expect(await panel().findByText("It is not in the story.")).toBeTruthy();
});
