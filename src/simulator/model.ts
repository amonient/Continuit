/** Mirrors crates/continuit-core/src/simulator.rs, which describes each part. */

import type { NpcStatus, QuestStatus } from "../story/model";

export interface Playthrough {
  /** Where to begin. `null` is the start of a new game. */
  scene: string | null;
  /** What the author changed before play began. */
  setup: Fact[];
  moves: Move[];
  /** What the words that vary at random depend on. */
  seed?: number;
}

export type Move =
  | { type: "continue" }
  | { type: "skip" }
  | { type: "pick"; option: string; typed?: string }
  | { type: "chance"; outcome: string }
  | { type: "enter"; scene: string }
  | { type: "jump"; scene: string }
  | { type: "set"; fact: Fact };

/** The values that a text shows, by what it has in braces. For a wording it is which of its cases holds, and for an answer what the player typed. */
export type Values = Record<string, number | string>;

/** One thing a story remembers, and what it is now. */
export type Fact =
  | { type: "flag"; id: string; value: boolean }
  | { type: "item"; id: string; value: number }
  | { type: "stat"; id: string; value: number }
  | { type: "faction"; id: string; value: number }
  | { type: "npcStatus"; id: string; value: NpcStatus }
  | { type: "npcArea"; id: string; value: string | null }
  | { type: "areaUnlocked"; id: string; value: boolean }
  | { type: "questStatus"; id: string; value: QuestStatus }
  | { type: "questStage"; id: string; value: string }
  | { type: "questExpired"; id: string; value: boolean }
  | { type: "day"; value: number }
  | { type: "scenePlayed"; id: string; value: number }
  | { type: "sceneExpired"; id: string; value: boolean };

export interface Played {
  /** How many of the moves could be made. */
  moves: number;
  events: PlayEvent[];
  eventsLeftOut: number;
  now: Now;
  /** Everything that is not as in a new game. */
  facts: Fact[];
}

export type SpeakerProblem = "dead" | "missing" | "elsewhere";

export type PlayEvent =
  | { type: "scene"; scene: string }
  /** Play is back in a scene that visited another. */
  | { type: "back"; scene: string }
  | { type: "roaming" }
  | { type: "line"; scene: string; block: string; problem: SpeakerProblem | null; values?: Values }
  | { type: "picked"; scene: string; block: string; option: string; typed?: string; values?: Values }
  | { type: "checked"; scene: string; block: string; branch: string | null }
  | { type: "chanced"; scene: string; block: string; outcome: string }
  | { type: "changed"; facts: Fact[] }
  | { type: "set"; facts: Fact[] }
  | { type: "jumped" };

/** `gone` has the options that were picked before, and went away for good. */
export type Now =
  | { type: "line"; scene: string; block: string; problem: SpeakerProblem | null }
  | { type: "choice"; scene: string; block: string; options: string[]; gone?: string[]; values?: Values }
  | { type: "chance"; scene: string; block: string }
  | { type: "roaming"; scenes: string[] }
  | { type: "ended"; scene: string }
  | { type: "noStart" }
  | { type: "undecided"; scene: string }
  | { type: "noDestination"; scene: string }
  | { type: "noOption"; scene: string; block: string; gone?: string[]; values?: Values }
  | { type: "nothingOpen" }
  | { type: "loop"; scene: string };

export interface Replay {
  moves: Move[];
  /** From there to where play gets stuck, when it is not stuck already. */
  rest: Move[];
}
