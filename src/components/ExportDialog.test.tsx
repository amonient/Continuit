import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { editor } from "../editor/editor";
import { blank, desktop, show } from "../test/desktop";
import { readProject, samples } from "../test/samples";

const file = "C:\\Game\\Assets\\New.json";

async function openDialog(kind = "Unity") {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Export" }));
  const dialog = within(screen.getByRole("dialog"));
  await user.click(dialog.getByRole("radio", { name: kind }));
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
  desktop.game = { engine: "unity", folder: "C:\\Game" };
  const { user, dialog, run } = await openDialog();
  expect(dialog.queryByRole("button", { name: "Add it" })).toBeNull();
  await run();
  await user.click(await dialog.findByRole("button", { name: "Add it" }));
  expect(await dialog.findByText(/Player was added/)).toBeTruthy();
  expect(desktop.asked).toEqual(["unity C:\\Game"]);
});

test("exports to Godot, and offers its own player", async () => {
  show(blank);
  desktop.chosen = "C:\\Other\\story.json";
  desktop.game = { engine: "godot", folder: "C:\\Other" };
  const { user, dialog, run } = await openDialog("Godot");
  await run();
  expect(desktop.exports).toMatchObject([{ to: desktop.chosen, project: editor.state.project }]);
  await user.click(await dialog.findByRole("button", { name: "Add it" }));
  expect(await dialog.findByText(/added, in addons/)).toBeTruthy();
  expect(desktop.asked).toEqual(["godot C:\\Other"]);
  // Each engine has a game of its own.
  await user.click(dialog.getByRole("radio", { name: "Unity" }));
  expect(dialog.queryByText(desktop.chosen)).toBeNull();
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

test("says which sounds a game cannot play", async () => {
  const story = structuredClone(blank);
  story.scenes = {
    scn_a: {
      name: "",
      music: { file: "rain.m4a" },
      blocks: [
        { type: "dialogue", id: "blk_a", speaker: "narrator", text: "", sound: "bell.m4a" },
        { type: "dialogue", id: "blk_b", speaker: "narrator", text: "", sound: "door.mp3" },
      ],
    },
  };
  show(story);
  const { user, dialog } = await openDialog("Godot");
  const said = /^bell.m4a and rain.m4a cannot be played in Godot/;
  expect(dialog.getByText(said)).toBeTruthy();
  await user.click(dialog.getByRole("radio", { name: "Web page" }));
  expect(dialog.queryByText(/cannot be played/)).toBeNull();
});

test("exports a web page, and keeps its place apart from Unity's", async () => {
  show(blank);
  desktop.chosen = "C:\\Shared\\New.html";
  desktop.game = { engine: "unity", folder: "C:\\Game" };
  const { user, dialog, run } = await openDialog("Web page");
  await run();
  // The page is made with a real build of the engine.
  expect(await dialog.findByText("Exported", {}, { timeout: 60_000 })).toBeTruthy();
  expect(desktop.pages).toMatchObject([
    { to: "C:\\Shared\\New.html", project: editor.state.project },
  ]);
  expect(desktop.pages[0].page).toContain("<!-- story -->");
  expect(dialog.queryByRole("button", { name: "Add it" })).toBeNull();
  expect(desktop.exports).toEqual([]);

  await user.click(dialog.getByRole("radio", { name: "Unity" }));
  expect(dialog.queryByText("C:\\Shared\\New.html")).toBeNull();
  await user.click(dialog.getByRole("radio", { name: "Web page" }));
  expect(dialog.getByText("C:\\Shared\\New.html")).toBeTruthy();
}, 90_000);

test("exports the script for people to read", async () => {
  show(readProject(samples.hub));
  for (const [name, extension, inside] of [
    ["Document", "docx", "word/document.xml"],
    ["Spreadsheet", "xlsx", "xl/worksheets/sheet1.xml"],
  ] as const) {
    desktop.chosen = `C:\\Shared\\Festival.${extension}`;
    const { user, dialog, run } = await openDialog(name);
    await run();
    expect(await dialog.findByText("Exported")).toBeTruthy();
    const { to, kind, parts } = desktop.scripts.at(-1)!;
    expect([to, kind]).toEqual([desktop.chosen, extension]);
    expect(parts.find((part) => part.name === inside)).toBeTruthy();
    await user.click(dialog.getByRole("button", { name: "Close" }));
  }
});

test("opens on what was exported to last", async () => {
  show(blank);
  const first = await openDialog("Unity");
  await first.user.click(first.dialog.getByRole("button", { name: "Close" }));
  await first.user.click(screen.getByRole("button", { name: "Export" }));
  expect(screen.getByRole<HTMLInputElement>("radio", { name: "Unity" }).checked).toBe(true);
});
