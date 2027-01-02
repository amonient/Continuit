import { useSyncExternalStore } from "react";
import { replayOf, showWay, startChecks, storyInEngine } from "../alerts/alerts";
import type { Found } from "../alerts/model";
import { editor } from "../editor/editor";
import * as platform from "../platform";
import { movesOf, type PathStep } from "../readers/path";
import { newSeed } from "../story/chance";
import type { Fact, Move, Played, Playthrough } from "./model";

export interface SimulatorState {
  /** What is on screen: the editor, or the simulator. */
  mode: "edit" | "play";
  playthrough: Playthrough | null;
  /** What came of it. A moment behind the playthrough. */
  played: Played | null;
  /** By `keyOf`. */
  facts: ReadonlyMap<string, Fact>;
  /** Set when play was loaded from an alert. */
  loaded: { alert: Found; moves: Move[]; rest: Move[] } | null;
  isUnavailable: boolean;
}

const empty: SimulatorState = {
  mode: "edit",
  playthrough: null,
  played: null,
  facts: new Map(),
  loaded: null,
  isUnavailable: false,
};

let state = empty;
const listeners = new Set<() => void>();

function set(change: Partial<SimulatorState>) {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Reads the simulator. The selector must return part of the state, not a copy. */
export function useSimulator<T>(selector: (state: SimulatorState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

export function keyOf(fact: Fact): string {
  return "id" in fact ? `${fact.type}:${fact.id}` : fact.type;
}

/** The scene that play is in, if it is in one. */
export function sceneNow({ played }: SimulatorState): string | null {
  return played && "scene" in played.now ? played.now.scene : null;
}

// ---- Playing ----

/** Starts at a scene, or a new game, with everything as it is at the start. */
export function playFrom(scene: string | null) {
  start({ scene, setup: [], moves: [], ...seed() });
}

/** Goes back to where play began, keeping what was changed before it. */
export function playAgain() {
  const { playthrough } = state;
  if (playthrough) start({ ...playthrough, moves: [], ...seed() });
}

/** Only a story with words that vary at random needs one. */
function seed(): Pick<Playthrough, "seed"> {
  const isRandom = editor.state.project?.world.wordings.some(({ varies }) => varies === "random");
  return isRandom ? { seed: newSeed() } : {};
}

/** Goes to where a reader of the web page was. */
export function playReader(path: PathStep[]) {
  start({ scene: null, setup: [], moves: movesOf(path) });
}

/** Undoes what was changed by hand before play began. */
export function clearSetup() {
  const { playthrough } = state;
  if (playthrough) start({ ...playthrough, setup: [], moves: [] });
}

function start(playthrough: Playthrough) {
  set({ mode: "play", loaded: null });
  void run(playthrough);
}

/** Opens the moment that an alert is about. */
export async function playAlert(alert: Found) {
  const { path } = editor.state;
  const replay = await replayOf(alert);
  // The story was changed a moment ago, and the alert may be about to go.
  if (!replay || editor.state.path !== path) return;
  showWay(alert);
  const { moves, rest } = replay;
  set({ mode: "play", loaded: { alert, moves, rest } });
  await run({ scene: null, setup: [], moves });
}

/** Goes on from an alert to where the player is stuck. */
export function playToTheEnd() {
  const { loaded, playthrough } = state;
  if (loaded && playthrough) {
    void run({ ...playthrough, moves: [...loaded.moves, ...loaded.rest] });
  }
}

/** Forgets the alert that play was loaded from. Play goes on. */
export function dismissAlert() {
  set({ loaded: null });
}

/** Does something as the player. Ignored until the last thing is done. */
export function act(move: Move) {
  const { playthrough } = state;
  if (!playthrough || running > 0) return;
  void run({ ...playthrough, moves: [...possibleMoves(), move] });
}

/** Changes the story's state by hand. */
export function setFact(fact: Fact) {
  const { playthrough } = state;
  if (!playthrough) return;
  // Before the first move, the scene should start out this way. Otherwise a
  // check at its top would already have been made.
  const moves = possibleMoves();
  if (moves.length === 0) {
    const setup = playthrough.setup.filter((other) => keyOf(other) !== keyOf(fact));
    return void run({ ...playthrough, setup: [...setup, fact], moves });
  }
  // Typing a number takes a few changes, which are one step back.
  const last = moves.at(-1);
  if (last?.type === "set" && keyOf(last.fact) === keyOf(fact)) moves.pop();
  void run({ ...playthrough, moves: [...moves, { type: "set", fact }] });
}

export function stepBack() {
  const { playthrough } = state;
  if (playthrough) void run({ ...playthrough, moves: possibleMoves().slice(0, -1) });
}

/** The moves so far, without those that an edit has made impossible. */
function possibleMoves(): Move[] {
  const { moves } = state.playthrough!;
  // While a run is on its way, what it was asked is all there is to go by.
  return running > 0 || !state.played ? [...moves] : moves.slice(0, state.played.moves);
}

/** Plays the same again, after something went wrong. */
export function tryAgain() {
  const { playthrough } = state;
  if (playthrough) void run(playthrough);
}

export function showSimulator() {
  if (state.playthrough) set({ mode: "play" });
  else playFrom(null);
}

export function showEditor() {
  set({ mode: "edit" });
}

export function stopPlaying() {
  latest += 1;
  set(empty);
}

/** How many runs are on their way, and the number of the last one. */
let running = 0;
let latest = 0;

async function run(playthrough: Playthrough) {
  const number = ++latest;
  running += 1;
  set({ playthrough });
  try {
    const played = (await storyInEngine()) ? await platform.play(playthrough) : null;
    if (number !== latest) return;
    if (!played) return set({ isUnavailable: true });
    const facts = new Map(played.facts.map((fact) => [keyOf(fact), fact]));
    set({ played, facts, isUnavailable: false });
  } catch {
    if (number === latest) set({ isUnavailable: true });
  } finally {
    running -= 1;
  }
}

/** Keeps the simulator in step with the editor. Returns a way to stop. */
export function startSimulator(): () => void {
  let { path, selection } = editor.state;
  const stopEditor = editor.subscribe(() => {
    const now = editor.state;
    if (now.path !== path) stopPlaying();
    // Choosing something is asking to edit it.
    else if (now.selection !== selection && now.selection && state.mode === "play") showEditor();
    ({ path, selection } = now);
  });
  // Play goes on in the story as it is now.
  const stopChecks = startChecks(() => {
    if (state.playthrough) void run(state.playthrough);
  });
  return () => {
    stopEditor();
    stopChecks();
    stopPlaying();
  };
}
