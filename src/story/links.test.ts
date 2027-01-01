import { expect, it } from "vitest";
import { canReturn, exits, reachesEnd, setExit } from "./links";
import type { Block, Next, Project, Scene } from "./model";

const scene = (next: Next, ...blocks: Block[]): Scene => ({ name: "", blocks, next });
const visit = (scene?: string): Block => ({ type: "visit", id: "blk_v", scene });
const scenes = {
  scn_road: scene("leave", visit("scn_shop")),
  scn_shop: scene({ scene: "scn_till" }),
  scn_till: scene("return"),
  scn_trap: scene("leave", visit("scn_shop")),
  scn_loop: scene({ scene: "scn_loop" }),
};
const project = { scenes } as unknown as Project;

it("knows which scenes come back from a visit", () => {
  expect(canReturn(project, "scn_till")).toBe(true);
  expect(canReturn(project, "scn_shop")).toBe(true);
  // What it visits itself returns to it, and no further.
  expect(canReturn(project, "scn_trap")).toBe(false);
  expect(canReturn(project, "scn_loop")).toBe(false);
  expect(canReturn(project, "scn_gone")).toBe(false);
});

it("goes on after a visit that returns, or that can be passed over", () => {
  expect(reachesEnd([visit("scn_shop")], project)).toBe(true);
  expect(reachesEnd([visit("scn_trap")], project)).toBe(false);
  expect(reachesEnd([visit()], project)).toBe(true);
  const maybe = { ...visit("scn_trap"), when: { type: "flag", flag: "flg_a", is: true } } as Block;
  expect(reachesEnd([maybe], project)).toBe(true);
});

it("links a visit on the map like any way out", () => {
  const draft = structuredClone(project);
  const [first] = exits(draft.scenes["scn_road"]!);
  expect(first).toEqual({ id: "blk_v", from: { type: "visit" }, to: { scene: "scn_shop" } });
  setExit(draft, "scn_road", "blk_v", { scene: "scn_till" });
  expect(draft.scenes["scn_road"]!.blocks[0]).toMatchObject({ scene: "scn_till" });
  setExit(draft, "scn_road", "blk_v", "unset");
  expect(draft.scenes["scn_road"]!.blocks[0]).toMatchObject({ scene: undefined });
});
