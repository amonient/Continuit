import { useViewport } from "@xyflow/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useIsDark } from "../appearance";
import { cardHeight, cardWidth, headHeight, rowHeight, tagsHeight, type Position } from "../story/arrange";
import { exits } from "../story/links";
import type { Project, StickyNote } from "../story/model";
import { worst } from "../alerts/alerts";
import type { Severity } from "../alerts/model";
import type { Checked, Lit, Places } from "./graph";
import type { Glow } from "./way";

interface Props {
  project: Project;
  places: Places;
  notes: readonly StickyNote[];
  /** Those that are not faded. */
  litNotes: readonly StickyNote[];
  lit: Lit;
  checked: Checked;
  selected: string | null;
  frame: RefObject<HTMLDivElement | null>;
}

/**
 * The whole story from far away, as one picture. Thousands of separate scenes
 * would be too slow to move, and too small to read or link anyway.
 */
export function Overview({ project, places, notes, litNotes, lit, checked, selected, frame }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useViewport();
  const isDark = useIsDark();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hovered, setHovered] = useState<{ name: string; x: number; y: number } | null>(null);
  const { scenes } = project;

  useEffect(() => {
    const element = canvas.current!;
    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const picture = useMemo(
    () => sketch(scenes, places, lit, checked.byId),
    [scenes, places, lit, checked.byId],
  );
  const { tags } = project.world;
  const marks = useMemo(() => markTags(scenes, places, lit, tags), [scenes, places, lit, tags]);
  const { glow, playing } = checked;
  const wayThere = useMemo(() => glow && sketchWay(scenes, places, glow), [scenes, places, glow]);

  useLayoutEffect(() => {
    const element = canvas.current!;
    const pen = element.getContext("2d");
    if (!pen || size.width === 0) return;
    const { devicePixelRatio: density } = window;
    const [width, height] = [size.width * density, size.height * density].map(Math.round);
    if (element.width !== width) element.width = width!;
    if (element.height !== height) element.height = height!;
    const color = (name: string) => getComputedStyle(element).getPropertyValue(`--color-${name}`);

    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, element.width, element.height);
    const scale = view.zoom * density;
    pen.setTransform(scale, 0, 0, scale, view.x * density, view.y * density);
    for (const note of notes) {
      const { x, y, width, height, color: of } = note;
      pen.globalAlpha = litNotes.includes(note) ? 0.25 : 0.06;
      pen.fillStyle = color(`tag-${of}`);
      pen.fillRect(x, y, width, height);
    }
    pen.lineWidth = 1 / view.zoom;
    for (const { kind, dim, links } of picture) {
      pen.globalAlpha = dim ? 0.08 : 0.4;
      pen.strokeStyle = color(kind);
      pen.stroke(links);
    }
    for (const { kind, dim, cards } of picture) {
      pen.globalAlpha = dim ? 0.2 : 1;
      pen.fillStyle = color(kind);
      pen.fill(cards);
    }
    for (const { color: of, x, y, width, height, dim } of marks) {
      pen.globalAlpha = dim ? 0.2 : 1;
      pen.fillStyle = color(`tag-${of}`);
      pen.fillRect(x, y, width, height);
    }
    if (wayThere && glow) {
      pen.lineCap = "round";
      pen.strokeStyle = pen.fillStyle = color(glow.severity === "fine" ? "story" : glow.severity);
      pen.globalAlpha = 0.25;
      pen.lineWidth = 9 / view.zoom;
      pen.stroke(wayThere.lines);
      pen.stroke(wayThere.cards);
      pen.globalAlpha = 1;
      pen.lineWidth = 2.5 / view.zoom;
      pen.stroke(wayThere.lines);
      pen.fill(wayThere.cards);
    }
    for (const id of new Set([selected, playing])) {
      const place = id && places[id];
      if (!place || !scenes[id]) continue;
      const gap = 3 / view.zoom;
      pen.globalAlpha = 1;
      pen.lineWidth = 2 / view.zoom;
      pen.strokeStyle = color("mark");
      const tall = cardHeight(scenes[id]);
      pen.strokeRect(place.x - gap, place.y - gap, cardWidth + gap * 2, tall + gap * 2);
    }
  }, [picture, marks, notes, litNotes, wayThere, glow, playing, view, size, selected, scenes, places, isDark]);

  // The picture lets the mouse through, so that the map underneath can be moved.
  useEffect(() => {
    const element = frame.current!;
    const onMove = (event: PointerEvent) => {
      const { left, top } = element.getBoundingClientRect();
      const [x, y] = [event.clientX - left, event.clientY - top];
      const overMap = (event.target as Element).classList.contains("react-flow__pane");
      const at = { x: (x - view.x) / view.zoom, y: (y - view.y) / view.zoom };
      const id = overMap && event.buttons === 0 ? sceneAt(scenes, places, at) : undefined;
      setHovered(id ? { name: scenes[id]!.name || "Untitled", x, y } : null);
    };
    element.addEventListener("pointermove", onMove);
    return () => element.removeEventListener("pointermove", onMove);
  }, [frame, scenes, places, view]);

  return (
    <>
      <canvas
        ref={canvas}
        role="img"
        aria-label="The whole story from far away. Zoom in to see the scenes."
        className="pointer-events-none absolute inset-0 z-1 size-full"
      />
      {hovered && (
        <p
          className="pointer-events-none absolute z-2 max-w-60 truncate rounded-[3px] bg-navy px-1.5 text-[15px] font-medium text-white"
          style={{ left: hovered.x + 12, top: hovered.y + 12 }}
        >
          {hovered.name}
        </p>
      )}
    </>
  );
}

/** The scene at a point on the map. */
export function sceneAt(
  scenes: Project["scenes"],
  places: Places,
  { x, y }: Position,
): string | undefined {
  return Object.keys(scenes).findLast((id) => {
    const place = places[id];
    return (
      place &&
      x >= place.x &&
      x <= place.x + cardWidth &&
      y >= place.y &&
      y <= place.y + cardHeight(scenes[id]!)
    );
  });
}

/** A stripe along the bottom of each scene for its tags, as on the cards. */
function markTags(scenes: Project["scenes"], places: Places, lit: Lit, tags: Project["world"]["tags"]) {
  const colors = new Map(tags.map(({ id, color }) => [id, color]));
  return Object.entries(scenes).flatMap(([id, scene]) => {
    const place = places[id];
    const own = (scene.tags ?? []).flatMap((tag) => colors.get(tag) ?? []);
    if (!place || own.length === 0) return [];
    const width = cardWidth / own.length;
    const y = place.y + cardHeight(scene) - tagsHeight;
    const dim = lit !== null && !lit.has(id);
    return own.map((color, i) => ({ color, dim, x: place.x + i * width, y, width, height: tagsHeight }));
  });
}

interface Layer {
  kind: "story" | "quest" | Severity;
  dim: boolean;
  links: Path2D;
  cards: Path2D;
}

const kinds: Layer["kind"][] = ["story", "quest", "warning", "broken"];

/** A line from one of the ways out of a scene to another scene. */
function drawLine(path: Path2D, from: Position, exit: number, to: Position | undefined) {
  if (!to) return;
  const x = from.x + cardWidth;
  const y = from.y + headHeight + (exit + 0.5) * rowHeight;
  const endY = to.y + headHeight / 2;
  const bend = Math.max(60, Math.abs(to.x - x) / 2);
  path.moveTo(x, y);
  path.bezierCurveTo(x + bend, y, to.x - bend, endY, to.x, endY);
}

function sketchWay(scenes: Project["scenes"], places: Places, glow: Glow) {
  const cards = new Path2D();
  const lines = new Path2D();
  for (const id of glow.scenes) {
    const [scene, place] = [scenes[id], places[id]];
    if (!scene || !place) continue;
    cards.rect(place.x, place.y, cardWidth, cardHeight(scene));
    exits(scene).forEach((exit, index) => {
      const { to } = exit;
      if (glow.links.has(`${id}:${exit.id}`) && typeof to === "object") {
        drawLine(lines, place, index, places[to.scene]);
      }
      for (const walk of glow.walks) {
        if (walk.from === id && walk.exit === exit.id) {
          drawLine(lines, place, index, places[walk.to]);
        }
      }
    });
  }
  return { cards, lines };
}

/** Shapes of the same colour are drawn together, which is much faster. */
function sketch(
  scenes: Project["scenes"],
  places: Places,
  lit: Lit,
  byId: Checked["byId"],
): Layer[] {
  const layers: Layer[] = [true, false].flatMap((dim) =>
    kinds.map((kind) => ({
      kind,
      dim,
      links: new Path2D(),
      cards: new Path2D(),
    })),
  );
  const layer = (kind: Layer["kind"], isDim: boolean) =>
    layers[(isDim ? 0 : kinds.length) + kinds.indexOf(kind)]!;
  for (const [id, scene] of Object.entries(scenes)) {
    const from = places[id];
    if (!from) continue;
    const kind = scene.quest === undefined ? "story" : "quest";
    const isDim = lit !== null && !lit.has(id);
    layer(worst(byId.get(id)) ?? kind, isDim).cards.rect(from.x, from.y, cardWidth, cardHeight(scene));
    exits(scene).forEach(({ to }, index) => {
      if (typeof to !== "object" || !scenes[to.scene]) return;
      const { links } = layer(kind, isDim || (lit !== null && !lit.has(to.scene)));
      drawLine(links, from, index, places[to.scene]);
    });
  }
  return layers;
}
