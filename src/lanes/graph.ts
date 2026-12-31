import type { Node } from "@xyflow/react";
import { port, type LinkEdge, type Lit } from "../map/graph";
import type { Project } from "../story/model";
import { partHead, partPort, partRow, partWidth, type Lanes, type Part, type Tie } from "./arrange";
import { effectWords } from "./effects";

export type PartNode = Node<{ part: Part }, "part">;

/** The cards at the ends of the lanes. */
export function drawParts({ parts }: Lanes, lit: Lit, highlight: string | null): PartNode[] {
  return parts.map((part) => ({
    id: part.id,
    type: "part",
    position: part.at,
    className: lit && part.quest.id !== highlight ? "dim" : "",
    data: { part },
    draggable: false,
    selectable: false,
    focusable: false,
    deletable: false,
    width: partWidth,
    height: part.height,
    handles: [
      port("target", null, -6, partPort),
      ...(part.type === "closes" ? [port("source", null, partWidth - 6, partPort)] : []),
      ...(part.type === "endings"
        ? (part.effects ?? []).map(({ ending }, index) =>
            port("source", ending, partWidth - 6, partHead + (index + 0.5) * partRow),
          )
        : []),
    ],
  }));
}

/** The lines from whatever opens or closes something, and to the endings. */
export function drawTies({ ties }: Lanes, project: Project, lit: Lit, highlight: string | null): LinkEdge[] {
  const isLit = (id: string) =>
    !lit || (id in project.scenes ? lit.has(id) : id.slice(id.indexOf(":") + 1) === highlight);
  const nameOf = (id: string) => {
    const quest = id.slice(id.indexOf(":") + 1);
    return project.scenes[id]?.name ?? project.world.quests.find((q) => q.id === quest)?.name ?? "";
  };
  return ties.map((tie) => ({
    id: `${tie.type}:${tie.from}:${tie.exit}:${tie.to}`,
    type: "link",
    source: tie.from,
    sourceHandle: tie.exit,
    target: tie.to,
    className: `tie ${tie.type} ${isLit(tie.from) && isLit(tie.to) ? "" : "dim"}`,
    ariaLabel: `${nameOf(tie.from)} ${says[tie.type]} ${nameOf(tie.to)}`,
    selectable: false,
    focusable: false,
    deletable: false,
  }));
}

const says: Record<Tie["type"], string> = {
  opens: "helps open",
  closes: "helps close",
  effect: "matters to",
};

/** Adds the endings that a quest matters to, when that quest is pointed out. */
export function withEndings(lit: Lit, { parts }: Lanes, highlight: string | null): Lit {
  const part = parts.find((p) => p.type === "endings" && p.quest.id === highlight);
  if (!lit || part?.type !== "endings" || !part.effects) return lit;
  const all = new Map(lit);
  for (const { ending, effect } of part.effects) all.set(ending, notes[effect]);
  return all;
}

const notes: Record<keyof typeof effectWords, string> = {
  needed: "Needs it completed",
  rulesOut: "Ruled out by completing it",
  affects: "Can depend on it",
  notProven: "May depend on it",
};
