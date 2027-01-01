import type { Found, Route } from "../alerts/model";
import type { LinkEdge } from "./graph";

/** The parts of the map that glow, to show how play gets to a fault. */
export interface Glow {
  severity: Found["severity"];
  /** In the order that play first gets to them. */
  scenes: ReadonlySet<string>;
  /** The links followed, by the ID of their edge. */
  links: ReadonlySet<string>;
  /** Walks through free roam, which have no link to glow. */
  walks: { from: string; exit: string; to: string }[];
}

export function glowOf({ steps }: Route, severity: Found["severity"]): Glow {
  const scenes = new Set<string>();
  const links = new Set<string>();
  const walks = new Map<string, Glow["walks"][number]>();
  let left: { from: string; exit: string } | null = null;
  for (const step of steps) {
    if (step.type === "start" || step.type === "enter") {
      if (step.type === "enter" && left) {
        walks.set(`${left.from}:${left.exit}:${step.scene}`, { ...left, to: step.scene });
      }
      scenes.add(step.scene);
    } else if (step.type === "out") {
      if (step.to) {
        links.add(`${step.scene}:${step.exit}`);
        scenes.add(step.to);
      } else {
        left = { from: step.scene, exit: step.exit };
      }
    }
  }
  return { severity, scenes, links, walks: [...walks.values()] };
}

/** Lines for the walks through free roam, which are only drawn while glowing. */
export function drawWalks({ walks, severity }: Glow): LinkEdge[] {
  return walks.map(({ from, exit, to }) => ({
    id: `walk:${from}:${exit}:${to}`,
    type: "link",
    source: from,
    sourceHandle: exit,
    target: to,
    className: `glow walk ${severity}`,
    ariaLabel: "Walk through free roam",
    data: { scene: from, exit, glows: true },
    selectable: false,
    deletable: false,
  }));
}
