import { Position as Side, type Edge, type Node } from "@xyflow/react";
import { cardHeight, cardWidth, headHeight, rowHeight, type Position } from "../story/arrange";
import type { Alert } from "../alerts/model";
import { exits } from "../story/links";
import type { Project, Scene } from "../story/model";
import { isAbout, worst } from "../alerts/alerts";
import type { Glow } from "./way";

export interface SceneData extends Record<string, unknown> {
  scene: Scene;
  isStart: boolean;
  /** Why the scene is pointed out, if it is. */
  note: string;
  alerts: readonly Alert[] | undefined;
  isUnproven: boolean;
  isPlaying: boolean;
}

export type SceneNode = Node<SceneData, "scene">;
export type LinkEdge = Edge<{ scene: string; exit: string; glows: boolean }, "link">;

/** The scenes pointed out, with why. `null` when nothing is. */
export type Lit = ReadonlyMap<string, string> | null;

/** Where each scene is drawn. The map and the lanes each have their own. */
export type Places = Readonly<Record<string, Position>>;

/** What the checks and the simulator say about the scenes on the map. */
export interface Checked {
  byId: ReadonlyMap<string, readonly Alert[]>;
  unproven: ReadonlySet<string>;
  glow: Glow | null;
  /** The scene being played. */
  playing: string | null;
}

const portSize = 12;

/**
 * Draws the project's scenes. Whatever has not changed is taken from the last
 * drawing, so that only the rest has to be drawn again.
 */
export function drawScenes(
  project: Project,
  places: Places,
  lit: Lit,
  { byId, unproven, glow, playing }: Checked,
  last: SceneNode[],
): SceneNode[] {
  const before = new Map(last.map((node) => [node.id, node]));
  return Object.entries(project.scenes).map(([id, scene]) => {
    const old = before.get(id);
    const position = places[id] ?? { x: 0, y: 0 };
    const isStart = project.settings.start === id;
    const note = lit?.get(id) ?? "";
    const alerts = byId.get(id);
    const isUnproven = unproven.has(id);
    const isPlaying = id === playing;
    const className = glow?.scenes.has(id)
      ? `glow ${glow.severity}`
      : lit && !lit.has(id) && !isPlaying
        ? "dim"
        : "";
    if (
      old &&
      old.data.scene === scene &&
      old.data.isStart === isStart &&
      old.data.note === note &&
      old.data.alerts === alerts &&
      old.data.isUnproven === isUnproven &&
      old.data.isPlaying === isPlaying &&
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
      data: { scene, isStart, note, alerts, isUnproven, isPlaying },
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

export function port(type: "source" | "target", id: string | null, x: number, middle: number) {
  const position = type === "source" ? Side.Right : Side.Left;
  return { type, id, position, x, y: middle - portSize / 2, width: portSize, height: portSize };
}

/** Draws the links between scenes, reusing what it can of the last drawing. */
export function drawLinks(
  scenes: Project["scenes"],
  lit: Lit,
  { byId, glow }: Checked,
  selected: string | null,
  last: ReadonlyMap<string, LinkEdge>,
): Map<string, LinkEdge> {
  const links = new Map<string, LinkEdge>();
  for (const [source, scene] of Object.entries(scenes)) {
    const alerts = byId.get(source);
    for (const { id: exit, to } of exits(scene)) {
      if (typeof to !== "object" || !scenes[to.scene]) continue;
      const id = `${source}:${exit}`;
      const isDim = lit && !(lit.has(source) && lit.has(to.scene));
      const mark = worst(alerts?.filter((alert) => isAbout(alert, exit)));
      const className = glow?.links.has(id)
        ? `glow ${glow.severity}`
        : [scene.quest && "quest", mark, isDim && "dim"].filter(Boolean).join(" ");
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
              data: { scene: source, exit, glows: glow?.links.has(id) ?? false },
            },
      );
    }
  }
  return links;
}
