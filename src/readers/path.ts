import type { Move } from "../simulator/model";

/** So many lines read, or the ID of what was picked, came up or was walked into. */
export type PathStep = number | string;

/** More than anyone reads in one go. Each one is played again to get to a note. */
export const mostMoves = 100_000;

export function isTooLong(path: PathStep[]): boolean {
  let moves = 0;
  return path.some((step) => (moves += typeof step === "number" ? step : 1) > mostMoves);
}

/** What a reader did, short enough to keep with a note. */
export function pathOf(moves: Move[]): PathStep[] {
  const path: PathStep[] = [];
  for (const move of moves) {
    if (move.type === "continue") {
      const last = path.at(-1);
      if (typeof last === "number") path[path.length - 1] = last + 1;
      else path.push(1);
    } else if (move.type === "pick") path.push(move.option);
    else if (move.type === "chance") path.push(move.outcome);
    else if (move.type === "enter") path.push(move.scene);
  }
  return path;
}

export function movesOf(path: PathStep[]): Move[] {
  const moves: Move[] = [];
  for (const step of path) {
    const left = mostMoves - moves.length;
    if (left === 0) break;
    if (typeof step === "number") {
      for (let i = Math.min(step, left); i > 0; i--) moves.push({ type: "continue" });
    } else if (step.startsWith("opt_")) moves.push({ type: "pick", option: step });
    else if (step.startsWith("out_")) moves.push({ type: "chance", outcome: step });
    else moves.push({ type: "enter", scene: step });
  }
  return moves;
}
