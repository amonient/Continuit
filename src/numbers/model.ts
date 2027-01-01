/** Mirrors crates/continuit-core/src/numbers.rs, which describes each part. */

import type { Speaker } from "../story/model";

export interface Numbers {
  words: number;
  speakers: { speaker: Speaker; lines: number; words: number }[];
  players: number;
  read: Spread;
  choices: Spread;
  scenes: Spread;
  endings: Reached[];
  stuck: { scene: string | null; players: number }[];
  wandering: number;
  seen: Reached[];
}

export interface Reached {
  scene: string;
  players: number;
}

/** One in ten players had less than `few`, and one in ten more than `many`. */
export interface Spread {
  few: number;
  middle: number;
  many: number;
}

/** Words, or characters in Chinese and Japanese, that people read in a minute of play. */
const paceOf = (language: string | undefined) => (/^(zh|ja)\b/.test(language ?? "") ? 400 : 200);
/** In minutes, to think about a choice. */
const perChoice = 0.1;

/** How long it takes to read this much and decide this often, such as "12 minutes". */
export function playingTime(words: number, choices: number, language?: string): string {
  const minutes = words / paceOf(language) + choices * perChoice;
  if (minutes < 1) return "under a minute";
  if (minutes < 59.5) return Math.round(minutes) === 1 ? "1 minute" : `${Math.round(minutes)} minutes`;
  const hours = Math.round(minutes / 30) / 2;
  return hours === 1 ? "1 hour" : `${Math.floor(hours)}${hours % 1 ? "½" : ""} hours`;
}

/** From one time to another, such as "5 to 17 minutes". */
export function between(from: string, to: string): string {
  const unit = / \w+$/.exec(to)![0];
  return `${/^\d/.test(from) && from.endsWith(unit) ? from.slice(0, -unit.length) : from} to ${to}`;
}

/** Some of the players, such as "30%". */
export function percent(some: number, all: number): string {
  const share = (some / all) * 100;
  if (share === 0 || share === 100) return `${share}%`;
  if (share < 1) return "under 1%";
  if (share > 99) return "over 99%";
  return `${Math.round(share)}%`;
}
