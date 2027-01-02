import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { editor } from "../editor/editor";
import { save } from "../editor/session";
import type { Project, Scene } from "../story/model";
import { blank, desktop, show } from "../test/desktop";
import { bringBackAll, bringBackScene, when } from "./model";

const say = (id: string, text: string) => ({ type: "dialogue" as const, id, speaker: "narrator" as const, text });
const scene = (name: string, ...blocks: Scene["blocks"]): Scene => ({ name, blocks });

const then: Project = {
  ...blank,
  scenes: {
    scn_first: scene("Yard", say("blk_a", "It is dusk."), say("blk_b", "A bell rings.")),
    scn_mill: scene("Mill", say("blk_c", "The wheel turns.")),
  },
  layout: { scenes: { scn_first: { x: 0, y: 0 }, scn_mill: { x: 300, y: 40 } } },
};
const now: Project = {
  ...then,
  scenes: {
    scn_first: scene("Yard", say("blk_a", "It is dusk."), say("blk_b", "Silence.")),
    scn_new: scene("Well", say("blk_d", "Deep.")),
  },
  layout: { scenes: { scn_first: { x: 0, y: 0 }, scn_new: { x: 300, y: 0 } } },
};

const panel = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const project = () => editor.state.project!;

function start() {
  desktop.versions = [{ id: Math.floor(new Date().setHours(0, 0, 1) / 1000), label: "", scenes: 2, words: 9, project: then }];
  show(now);
  return userEvent.setup();
}

test("says when it was", () => {
  const at = (...date: [number, number, number, number, number]) => new Date(...date).getTime() / 1000;
  const today = new Date(2027, 2, 1, 0, 5);
  expect(when(at(2027, 2, 1, 0, 1), today)).toEqual({ day: "Today", time: "00:01" });
  expect(when(at(2027, 1, 28, 23, 59), today)).toEqual({ day: "Yesterday", time: "23:59" });
  expect(when(at(2027, 1, 20, 9, 5), today).day).toMatch(/20 February$/);
  expect(when(at(2026, 11, 31, 9, 5), today).day).toMatch(/31 December 2026$/);
});

test("one scene comes back, and the rest stays", async () => {
  const user = start();
  await user.click(screen.getByTitle("Show earlier versions"));
  await user.click(await panel().findByRole("button", { name: /2 scenes, 9 words/ }));
  const changed = within(await panel().findByRole("region", { name: "Changed since" }));
  await user.click(changed.getByRole("button", { name: "Yard" }));
  expect(changed.getAllByRole("listitem").slice(1).map((li) => li.textContent)).toEqual([
    "It is dusk.",
    "Changed: A bell rings.",
  ]);
  expect(panel().getByRole("region", { name: "New since" }).textContent).toContain("Well");

  const gone = within(panel().getByRole("region", { name: "Deleted since" }));
  await user.click(gone.getByRole("button", { name: "Mill" }));
  await user.click(gone.getByRole("button", { name: "Bring back this scene" }));
  expect(project().scenes.scn_mill).toEqual(then.scenes.scn_mill);
  expect(project().layout.scenes.scn_mill).toEqual({ x: 300, y: 40 });
  expect(project().scenes.scn_first).toEqual(now.scenes.scn_first);
  // It is compared again with the story as it is by then.
  await waitFor(() => expect(panel().queryByRole("region", { name: "Deleted since" })).toBeNull());
  act(() => editor.undo());
  expect(project().scenes).not.toHaveProperty("scn_mill");
});

test("everything comes back, and what there was is kept", async () => {
  const user = start();
  act(() => {
    editor.edit((p) => void (p.readerNotes = [{ id: "not_a", scene: "scn_first", text: "Nice" }]));
    editor.select({ kind: "versions" });
  });
  await user.click(await panel().findByRole("button", { name: /2 scenes/ }));
  await user.click(await panel().findByRole("button", { name: "Go back to this version" }));
  expect(await panel().findByText(/^The story is as it was then/)).toBeTruthy();
  expect(project().scenes).toEqual(then.scenes);
  expect(project().readerNotes).toHaveLength(1);
  expect(desktop.versions[0]).toMatchObject({ label: "Before going back" });
  expect(desktop.versions[0]!.project.scenes).toEqual(now.scenes);
  act(() => editor.undo());
  expect(project().scenes).toEqual(now.scenes);
});

test("nothing changes when what there is cannot be kept", async () => {
  const user = start();
  act(() => editor.select({ kind: "versions" }));
  await user.click(await panel().findByRole("button", { name: /2 scenes/ }));
  await panel().findByRole("button", { name: "Go back to this version" });
  desktop.failure = { kind: "other", message: "The disk is full.", files: [] };
  await user.click(panel().getByRole("button", { name: "Go back to this version" }));
  expect((await panel().findByRole("alert")).textContent).toBe("The disk is full.");
  expect(project().scenes).toEqual(now.scenes);
});

test("a version can be given a name", async () => {
  const user = start();
  act(() => editor.select({ kind: "versions" }));
  const keep = panel().getByRole("button", { name: "Keep" }) as HTMLButtonElement;
  expect(keep.disabled).toBe(true);
  await user.type(panel().getByLabelText("Keep it as it is now"), "First draft");
  await user.click(keep);
  expect(await panel().findByText("Kept as “First draft”.")).toBeTruthy();
  expect(panel().getByRole("button", { name: /First draft/ })).toBeTruthy();
});

test("a block that is in another scene by now gets an ID of its own", () => {
  const moved = structuredClone(now);
  moved.scenes.scn_new!.blocks.push(say("blk_c", "The wheel turns."));
  bringBackScene(moved, then, "scn_mill");
  const [block] = moved.scenes.scn_mill!.blocks;
  expect(block).toMatchObject({ text: "The wheel turns." });
  expect(block!.id).not.toBe("blk_c");
});

test("a translation that was not there then is gone again", () => {
  const translated = { ...structuredClone(now), translations: { fr: { texts: {} } } };
  bringBackAll(translated, structuredClone(then));
  expect(translated).toEqual(then);
});

test("typing is compared once it stops, and a problem goes when it is over", async () => {
  const user = start();
  act(() => editor.select({ kind: "versions" }));
  await user.click(await panel().findByRole("button", { name: /2 scenes/ }));
  await panel().findByRole("button", { name: "Go back to this version" });
  const rename = (name: string) => act(() => editor.edit((p) => void (p.scenes.scn_first!.name = name)));
  const before = desktop.saves.length;
  for (const name of ["A", "Ab", "Abb", "Abbe", "Abbey"]) {
    rename(name);
    await act(() => new Promise((done) => setTimeout(done, 20)));
  }
  await waitFor(() => expect(desktop.saves.at(-1)?.project.scenes.scn_first!.name).toBe("Abbey"));
  expect(desktop.saves).toHaveLength(before + 1);

  desktop.failure = { kind: "other", message: "The disk is full.", files: [] };
  rename("Priory");
  expect((await panel().findByRole("alert")).textContent).toMatch(/^The story could not be saved/);
  desktop.failure = null;
  // Nothing else changes in the story.
  await act(() => save());
  await waitFor(() => expect(panel().queryByRole("alert")).toBeNull());
  expect(panel().getByRole("button", { name: "Go back to this version" })).toBeTruthy();

  desktop.faults["read_version"] = "fails";
  rename("Chapel");
  expect((await panel().findByRole("alert", {}, { timeout: 3000 })).textContent).toBe("It failed.");
  desktop.faults = {};
  rename("Tower");
  await waitFor(() => expect(panel().queryByRole("alert")).toBeNull(), { timeout: 3000 });
});
