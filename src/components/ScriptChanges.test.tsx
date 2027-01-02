import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { editor } from "../editor/editor";
import { spreadsheetRows } from "../script/spreadsheet";
import type { Project } from "../story/model";
import { blank, show } from "../test/desktop";

const line = (id: string, text: string) => ({ type: "dialogue" as const, id, speaker: "narrator" as const, text });
const story: Project = {
  ...blank,
  scenes: { scn_first: { name: "Yard", blocks: [line("blk_a", "Nite falls."), line("blk_b", "A owl."), line("blk_c", "Rain.")] } },
};

const said = () =>
  Object.values(editor.state.project!.scenes["scn_first"]!.blocks).map((block) => (block.type === "dialogue" ? block.text : ""));

/** The file as it comes back, as CSV. */
const back = (edit: (text: string) => string) =>
  new File([edit(spreadsheetRows(story).map((row) => row.map((cell) => `"${cell}"`).join(",")).join("\n"))], "back.csv");

async function open() {
  show(story);
  const user = userEvent.setup({ applyAccept: false });
  await user.click(screen.getByRole("button", { name: "Export" }));
  await user.click(screen.getByRole("radio", { name: "Spreadsheet" }));
  return user;
}

test("the author picks which changes to take from a file", async () => {
  const user = await open();
  editor.edit((p) => void (p.scenes["scn_first"]!.blocks[2] = line("blk_c", "Snow.")));
  const file = back((text) => text.replace("Nite falls", "Night falls").replace("A owl", "An owl").replace("Rain.", "Hail."));
  await user.upload(screen.getByLabelText("Changed spreadsheet"), file);
  const dialog = within(await screen.findByRole("dialog", { name: "Changes to the script" }));
  const boxes = dialog.getAllByRole<HTMLInputElement>("checkbox");
  // What both changed is for the author to decide.
  expect(boxes.map(({ checked }) => checked)).toEqual([true, true, false]);
  expect(dialog.getByText(/You changed this one too/)).toBeTruthy();
  await user.click(boxes[1]!);
  await user.click(dialog.getByRole("button", { name: "Change 1 text" }));
  expect(said()).toEqual(["Night falls.", "A owl.", "Snow."]);
  expect(screen.getByRole("status", { name: "Loaded" }).textContent).toContain("1 text changed");
  editor.undo();
  expect(said()).toEqual(["Nite falls.", "A owl.", "Snow."]);
});

test("says when there is nothing to load, and why", async () => {
  const user = await open();
  const input = () => screen.getByLabelText("Changed spreadsheet");
  await user.upload(input(), back((text) => text));
  expect(await screen.findByText("There is nothing new in this file.")).toBeTruthy();
  await user.upload(input(), back((text) => text.replace("A owl.", "")));
  expect(await screen.findByText(/1 text is empty in the file, and stays as it is/)).toBeTruthy();
  await user.upload(input(), new File(["Name\nx"], "back.csv"));
  expect((await screen.findByRole("alert")).textContent).toContain("no column called ID");
});
