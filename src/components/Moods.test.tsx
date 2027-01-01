import { expect, test } from "vitest";
import type { Block, Scene } from "../story/model";
import { emotionsOf } from "./Moods";

const line = (id: string, npc: string, emotion?: string): Block => ({ type: "dialogue", id, speaker: { npc }, emotion, text: "" });
const scene = (...blocks: Block[]): Scene => ({ name: "", blocks });

test("the emotions in someone's lines are offered once each", () => {
  const scenes = {
    scn_a: scene(line("blk_a", "npc_m", "tired"), line("blk_b", "npc_m"), line("blk_c", "npc_x", "glad")),
    scn_b: scene(line("blk_d", "npc_m", " Tired"), line("blk_e", "npc_m", "angry "), line("blk_f", "npc_m", " ")),
  };
  expect(emotionsOf("npc_m", scenes)).toEqual(["angry", "tired"]);
  expect(emotionsOf("npc_none", scenes)).toEqual([]);
});
