import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { editor } from "../editor/editor";
import { blank, desktop, show } from "../test/desktop";

const file = "C:\\Game\\Assets\\New.json";

async function openDialog() {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Export" }));
  const dialog = within(screen.getByRole("dialog"));
  return { user, dialog, run: () => user.click(dialog.getByRole("button", { name: "Export" })) };
}

test("exports what is on screen, and remembers where to", async () => {
  show(blank);
  desktop.chosen = file;
  const first = await openDialog();
  await first.run();
  expect(await first.dialog.findByText("Exported")).toBeTruthy();
  expect(desktop.exports).toMatchObject([{ to: file, project: editor.state.project }]);
  await first.user.click(first.dialog.getByRole("button", { name: "Close" }));

  // Next time there is nothing to choose.
  desktop.chosen = null;
  const second = await openDialog();
  expect(second.dialog.getByText(file)).toBeTruthy();
  await second.run();
  await waitFor(() => expect(desktop.exports).toHaveLength(2));
});

test("does nothing when the author changes their mind about where", async () => {
  show(blank);
  const { dialog, run } = await openDialog();
  await run();
  expect(desktop.exports).toEqual([]);
  expect(dialog.queryByText("Exported")).toBeNull();
});

test("says why an export failed", async () => {
  show(blank);
  desktop.chosen = file;
  desktop.failure = { kind: "other", message: "The folder it was in is gone.", files: [] };
  const { dialog, run } = await openDialog();
  await run();
  expect((await dialog.findByRole("alert")).textContent).toBe("The folder it was in is gone.");
  expect(dialog.queryByText("Exported")).toBeNull();
});

test("offers the player to a game that has none", async () => {
  show(blank);
  desktop.chosen = file;
  desktop.game = "C:\\Game";
  const { user, dialog, run } = await openDialog();
  expect(dialog.queryByRole("button", { name: "Add it" })).toBeNull();
  await run();
  await user.click(await dialog.findByRole("button", { name: "Add it" }));
  expect(await dialog.findByText(/Player was added/)).toBeTruthy();
  expect(desktop.asked).toEqual(["C:\\Game"]);
});

test("warns about broken things without standing in the way", async () => {
  desktop.instant = [
    {
      place: { kind: "scenes", id: "scn_first" },
      severity: "broken",
      problem: { type: "unfinished" },
      route: null,
    },
  ];
  show(blank);
  const { user, dialog } = await openDialog();
  expect(await dialog.findByText(/One thing is broken/)).toBeTruthy();
  await user.click(dialog.getByRole("button", { name: "Show" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(editor.state.selection).toEqual({ kind: "alerts" });
});
