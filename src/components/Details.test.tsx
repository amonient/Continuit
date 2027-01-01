import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { editor } from "../editor/editor";
import { blank, show } from "../test/desktop";
import { findUses } from "../story/uses";

const inspector = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const project = () => editor.state.project!;

test("details can be added, and are offered for others of the same kind", async () => {
  const npcs = [{ id: "npc_a", name: "Ana" }, { id: "npc_b", name: "Ben" }];
  show({ ...blank, world: { ...blank.world, npcs, items: [{ id: "itm_a", name: "Axe", max: 1 }] } });
  act(() => editor.select({ kind: "npcs", id: "npc_a" }));
  await userEvent.click(inspector().getByRole("button", { name: "Add a detail" }));
  // The name has the focus first.
  await userEvent.keyboard("Voice{Tab}npc_b");
  expect(project().world.npcs[0]).toEqual({ id: "npc_a", name: "Ana", details: [{ name: "Voice", text: "npc_b" }] });
  // It is only text, whatever it looks like.
  expect(findUses(project(), "npc_b")).toEqual([]);
  expect(inspector().queryByRole("button", { name: "Voice" })).toBeNull();

  act(() => editor.select({ kind: "npcs", id: "npc_b" }));
  await userEvent.click(inspector().getByRole("button", { name: "Voice" }));
  await userEvent.keyboard("Soft");
  expect(project().world.npcs[1]!.details).toEqual([{ name: "Voice", text: "Soft" }]);
  await userEvent.click(inspector().getByRole("button", { name: "Remove Voice" }));
  expect(project().world.npcs[1]!.details).toBeUndefined();

  // Items are described by other things than people.
  act(() => editor.select({ kind: "items", id: "itm_a" }));
  expect(inspector().queryByRole("button", { name: "Voice" })).toBeNull();
  act(() => editor.select({ kind: "project" }));
  expect(inspector().queryByRole("button", { name: "Add a detail" })).toBeNull();
});
