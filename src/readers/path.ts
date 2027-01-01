import type { Move } from "../simulator/model";

/** So many lines read, or the ID of what was picked, came up or was walked into. */
export type PathStep = number | string;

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
  return path.flatMap((step): Move[] => {
    if (typeof step === "number") return Array.from({ length: step }, () => ({ type: "continue" }));
    if (step.startsWith("opt_")) return [{ type: "pick", option: step }];
    if (step.startsWith("out_")) return [{ type: "chance", outcome: step }];
    return [{ type: "enter", scene: step }];
  });
}
