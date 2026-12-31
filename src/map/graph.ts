import { Position as Side, type Edge, type Node } from "@xyflow/react";
import { cardHeight, cardWidth, headHeight, rowHeight } from "../story/arrange";
import { exits } from "../story/links";
import type { Project, Scene } from "../story/model";

export interface SceneData extends Record<string, unknown> {
  scene: Scene;
  isStart: boolean;
  /** Why the scene is pointed out, if it is. */
  note: string;
}

export type SceneNode = Node<SceneData, "scene">;
export type LinkEdge = Edge<{ scene: string; exit: string }, "link">;

/** The scenes pointed out, with why. `null` when nothing is. */
export type Lit = ReadonlyMap<string, string> | null;

const portSize = 12;

/**
 * Draws the project's scenes. Whatever has not changed is taken from the last
 * drawing, so that only the rest has to be drawn again.
 */
export function drawScenes(project: Project, lit: Lit, last: SceneNode[]): SceneNode[] {
  const before = new Map(last.map((node) => [node.id, node]));
  return Object.entries(project.scenes).map(([id, scene]) => {
    const old = before.get(id);
    const position = project.layout.scenes[id] ?? { x: 0, y: 0 };
    const isStart = project.settings.start === id;
    const note = lit?.get(id) ?? "";
    const className = lit && !lit.has(id) ? "dim" : "";
    if (
      old &&
      old.data.scene === scene &&
      old.data.isStart === isStart &&
      old.data.note === note &&
      old.className === className &&
      old.position.x === position.x &&
      old.position.y === position.y
    ) {
      return old;
    }
    return {
      id,
      type: "scene",
      position,
      className,
      data: { scene, isStart, note },
      selected: old?.selected ?? false,
      // Scenes are deleted in the inspector, which shows what that breaks.
      deletable: false,
      ariaLabel: scene.name || "Untitled",
      width: cardWidth,
      height: cardHeight(scene),
      // Lets links be drawn to scenes that are off the screen.
      handles: [
        port("target", null, -portSize / 2, headHeight / 2),
        ...exits(scene).map((exit, index) =>
          port("source", exit.id, cardWidth - portSize / 2, headHeight + (index + 0.5) * rowHeight),
        ),
      ],
    };
  });
}

function port(type: "source" | "target", id: string | null, x: number, middle: number) {
  const position = type === "source" ? Side.Right : Side.Left;
  return { type, id, position, x, y: middle - portSize / 2, width: portSize, height: portSize };
}

/** Draws the links between scenes, reusing what it can of the last drawing. */
export function drawLinks(
  scenes: Project["scenes"],
  lit: Lit,
  selected: string | null,
  last: ReadonlyMap<string, LinkEdge>,
): Map<string, LinkEdge> {
  const links = new Map<string, LinkEdge>();
  for (const [source, scene] of Object.entries(scenes)) {
    for (const { id: exit, to } of exits(scene)) {
      if (typeof to !== "object" || !scenes[to.scene]) continue;
      const id = `${source}:${exit}`;
      const isDim = lit && !(lit.has(source) && lit.has(to.scene));
      const className = `${scene.quest ? "quest" : ""} ${isDim ? "dim" : ""}`;
      const ariaLabel = `Link from ${scene.name} to ${scenes[to.scene]!.name}`;
      const old = last.get(id);
      const isSelected = id === selected;
      const same =
        old &&
        old.target === to.scene &&
        old.className === className &&
        old.ariaLabel === ariaLabel &&
        old.selected === isSelected;
      links.set(
        id,
        same
          ? old
          : {
              id,
              type: "link",
              source,
              sourceHandle: exit,
              target: to.scene,
              className,
              ariaLabel,
              selected: isSelected,
              data: { scene: source, exit },
            },
      );
    }
  }
  return links;
}
