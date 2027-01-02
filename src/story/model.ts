/**
 * What a story is made of, as it travels to and from the Rust core.
 *
 * Mirrors crates/continuit-core/src/model.rs, which describes each part. A
 * field that may be missing is at its default.
 */

import type { PathStep } from "../readers/path";

export interface Project {
  settings: Settings;
  world: World;
  scenes: Record<string, Scene>;
  layout: { scenes: Record<string, { x: number; y: number }>; notes?: StickyNote[] };
  /** By language, such as `fr` or `pt-BR`. */
  translations?: Record<string, Translation>;
  readerNotes?: ReaderNote[];
}

/** A note on the map, behind the scenes. */
export interface StickyNote {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: Color;
  text?: string;
}

/** What the author can tell things apart by. None of them looks like an alert. */
export type Color = "purple" | "teal" | "pink" | "olive" | "brown" | "slate";

/** What someone wrote while playing the web page. */
export interface ReaderNote {
  id: string;
  reader?: string;
  scene: string;
  /** The line or choice. Left out when it is about the scene, such as its end. */
  block?: string;
  text: string;
  /** What the author's text was. */
  about?: string;
  /** The translation they were reading. */
  language?: string;
  path?: PathStep[];
  done?: boolean;
}

export interface Translation {
  texts: Record<string, Translated>;
}

export interface Translated {
  /** What the author's text was when this was translated. */
  from: string;
  to: string;
}

export interface Settings {
  format: number;
  name: string;
  start?: string;
  lastDay?: number;
  playerName?: string;
  /** What the story is written in. English when it is left out. */
  language?: string;
  page?: PageLook;
}

export type Theme = "auto" | "light" | "dark" | "parchment" | "forest" | "midnight" | "rose";
export type Lettering = "book" | "plain" | "typewriter";

export interface PageLook {
  theme?: Theme;
  accent?: string;
  lettering?: Lettering;
  cover?: Picture;
  /** Lets readers write notes for the author. */
  notes?: boolean;
  /** Lets readers look up their items, stats and factions. */
  status?: boolean;
  /** Tells readers how many of the endings they have found. */
  endings?: boolean;
}

export interface Picture {
  file: string;
  description?: string;
}

export interface World {
  chapters: Chapter[];
  quests: Quest[];
  npcs: Npc[];
  items: Item[];
  factions: Score[];
  stats: Score[];
  areas: Area[];
  flags: Flag[];
  rules: Rule[];
  wordings: Wording[];
  answers: Answer[];
  tags: Tag[];
}

interface Named {
  id: string;
  name: string;
  notes?: string;
}

/** Something the author keeps track of, which a game can read too. */
export interface Detail {
  name: string;
  text: string;
}

interface Kept extends Named {
  details?: Detail[];
}

export type Chapter = Kept;

export interface Quest extends Kept {
  availability?: Availability;
  stages?: Stage[];
}

export interface Stage {
  id: string;
  name: string;
}

export interface Npc extends Kept {
  area?: string;
  status?: NpcStatus;
  /** Shown on the web page beside what they say. */
  portrait?: Picture;
  /** Shown instead of the portrait, on lines with that emotion. */
  moods?: Mood[];
}

/** What someone looks like when they feel something. */
export interface Mood {
  /** As in their lines. Capitals make no difference. */
  emotion: string;
  file: string;
}

export interface Item extends Kept {
  start?: number;
  max: number;
  /** Whether readers of the web page are kept from seeing it. */
  hidden?: boolean;
}

/** A faction or a stat. */
export interface Score extends Kept {
  min: number;
  start: number;
  max: number;
  /** Whether readers of the web page are kept from seeing it. */
  hidden?: boolean;
}

export interface Area extends Kept {
  unlocked: boolean;
}

/** What the author sorts scenes by. Players never see it. */
export interface Tag extends Named {
  color: Color;
}

/** Words that depend on what happened, for texts to show by its ID in braces. */
/** Something the player types, for texts to show. */
export interface Answer extends Kept {
  /** What texts show until the player has answered. */
  start?: string;
}

export interface Wording extends Named {
  /** Set when it goes through its cases by itself, whatever their conditions. */
  varies?: Varies;
  /** The first whose condition holds says what it is. */
  cases?: WordingCase[];
  /** What it is when none of them does. */
  text?: string;
}

/**
 * How a wording goes on each time it was shown: through its cases until the
 * last, through them over and over, or at random.
 */
export type Varies = "inOrder" | "around" | "random";

export interface WordingCase {
  id: string;
  /** Without one it always holds. */
  when?: Condition;
  text?: string;
}

/** Something the author wants to be true of the story, whichever way it goes. */
export interface Rule extends Named {
  must: Must;
  /** At any time when it is left out. */
  at?: RulePlace;
  when: Condition;
}

export type Must = "never" | "always" | "possible";

export type RulePlace = "anytime" | "endings" | { scene: string } | { ending: string };

export interface Flag extends Kept {
  start?: boolean;
}

export type NpcStatus = "alive" | "dead" | "missing";
export type QuestStatus = "notStarted" | "active" | "completed" | "failed";
export type Presence = "here" | "remote" | "flashback";

export interface Availability {
  when?: Condition;
  until?: Condition;
}

export interface Scene {
  name: string;
  notes?: string;
  details?: Detail[];
  chapter?: string;
  quest?: string;
  tags?: string[];
  area?: string;
  open?: Availability;
  repeatable?: boolean;
  presence?: Presence;
  picture?: Picture;
  music?: Music;
  blocks: Block[];
  next?: Next;
}

/** What the web page plays. A scene without any goes on with what was playing. */
export type Music = "silence" | { file: string };

/** "return" goes back to the scene that visits this one, or else to free roam. */
export type Next = "unset" | "leave" | "return" | "ending" | { scene: string };
export type Destination = "unset" | "continue" | "leave" | "return" | { scene: string };
export type Speaker = "narrator" | "player" | { npc: string };

export type Block = DialogueBlock | ChoiceBlock | TriggerBlock | CheckBlock | ChanceBlock | VisitBlock;

export interface DialogueBlock {
  type: "dialogue";
  id: string;
  speaker: Speaker;
  emotion?: string;
  text: string;
  when?: Condition;
  presence?: Presence;
  /** A file that the web page plays once. */
  sound?: string;
}

export interface ChoiceBlock {
  type: "choice";
  id: string;
  prompt?: string;
  /** The player types an answer. Each option says in its text which ones pick it. */
  typed?: boolean;
  /** The ID of the answer that what they type is remembered as. */
  keep?: string;
  options: ChoiceOption[];
  timeLimit?: TimeLimit;
}

/** How long the player has, and the option that is picked when time is up. */
export interface TimeLimit {
  seconds: number;
  option: string;
}

export interface ChoiceOption {
  id: string;
  text: string;
  /** Where the player types: picked by whatever no other option accepts. */
  anyOther?: boolean;
  /** Whether it is gone for good once it was picked. */
  once?: boolean;
  when?: Condition;
  effects?: Effect[];
  to?: Destination;
}

export interface TriggerBlock {
  type: "trigger";
  id: string;
  when?: Condition;
  effects: Effect[];
}

export interface CheckBlock {
  type: "check";
  id: string;
  branches: Branch[];
  otherwise?: Destination;
}

export interface Branch {
  id: string;
  when: Condition;
  to?: Destination;
}

/** Something that happens by itself, as likely as it is written. */
export interface ChanceBlock {
  type: "chance";
  id: string;
  when?: Condition;
  outcomes: Outcome[];
}

/** Plays another scene, and goes on here when that returns. */
export interface VisitBlock {
  type: "visit";
  id: string;
  when?: Condition;
  scene?: string;
}

export interface Outcome {
  id: string;
  /** The odds, next to those of the other outcomes. At least 1. */
  weight: number;
  effects?: Effect[];
  to?: Destination;
}

export type Effect =
  | { type: "setFlag"; flag: string; value: boolean }
  | { type: "giveItem"; item: string; count: number }
  | { type: "takeItem"; item: string; count: number }
  | { type: "adjustStat"; stat: string; by: number }
  | { type: "adjustFaction"; faction: string; by: number }
  | { type: "moveNpc"; npc: string; to?: string }
  | { type: "setNpcStatus"; npc: string; status: NpcStatus }
  | { type: "setAreaUnlocked"; area: string; unlocked: boolean }
  | { type: "setQuestStatus"; quest: string; status: QuestStatus }
  | { type: "setQuestStage"; quest: string; stage: string }
  | { type: "advanceDay"; by: number };

export type Compare = "==" | "!=" | "<" | "<=" | ">" | ">=";

export type Condition =
  | { type: "all"; of: Condition[] }
  | { type: "any"; of: Condition[] }
  | { type: "atLeast"; count: number; of: Condition[] }
  | { type: "not"; of: Condition }
  | { type: "flag"; flag: string; is: boolean }
  | { type: "item"; item: string; compare: Compare; value: number }
  | { type: "stat"; stat: string; compare: Compare; value: number }
  | { type: "faction"; faction: string; compare: Compare; value: number }
  | { type: "npcStatus"; npc: string; is: NpcStatus }
  | { type: "npcIn"; npc: string; area: string }
  | { type: "areaUnlocked"; area: string; is: boolean }
  | { type: "questStatus"; quest: string; is: QuestStatus }
  | { type: "questStage"; quest: string; compare: Compare; stage: string }
  | { type: "day"; compare: Compare; value: number }
  | { type: "scenePlayed"; scene: string; is: boolean }
  /** How often the player has left the scene. */
  | { type: "timesPlayed"; scene: string; compare: Compare; value: number };
