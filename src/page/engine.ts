/** The story engine in an exported page: crates/continuit-page. */

import type { Move, Played } from "../simulator/model";

interface Exports {
  memory: WebAssembly.Memory;
  room(length: number): number;
  open(): number;
  play(): number;
  answer(): number;
}

/** Plays the moves from the start of the story. */
export type Play = (moves: Move[], seed?: number) => Played;

/** `engine` is WebAssembly in base64, and `story` is a story bundle. */
export async function load(engine: string, story: string): Promise<Play> {
  const bytes = Uint8Array.from(atob(engine.trim()), (c) => c.charCodeAt(0));
  const { instance } = await WebAssembly.instantiate(bytes);
  const { memory, room, open, play, answer } = instance.exports as unknown as Exports;
  const ask = (text: string) => {
    const asked = new TextEncoder().encode(text);
    // Asking for room can move the memory, so it is looked up afterwards.
    const at = room(asked.length);
    new Uint8Array(memory.buffer, at, asked.length).set(asked);
  };

  ask(story);
  if (!open()) throw Error("The story cannot be read.");
  return (moves, seed) => {
    ask(JSON.stringify({ scene: null, setup: [], moves, seed }));
    const length = play();
    if (!length) throw Error("The moves cannot be read.");
    return JSON.parse(new TextDecoder().decode(new Uint8Array(memory.buffer, answer(), length)));
  };
}
