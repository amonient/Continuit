import { useViewport } from "@xyflow/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { cardHeight, cardWidth, headHeight, rowHeight, type Position } from "../story/arrange";
import { exits } from "../story/links";
import type { Project } from "../story/model";
import type { Lit } from "./graph";

interface Props {
  project: Project;
  lit: Lit;
  selected: string | null;
  frame: RefObject<HTMLDivElement | null>;
}

/**
 * The whole story from far away, as one picture. Thousands of separate scenes
 * would be too slow to move, and too small to read or link anyway.
 */
export function Overview({ project, lit, selected, frame }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useViewport();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hovered, setHovered] = useState<{ name: string; x: number; y: number } | null>(null);
  const { scenes, layout } = project;

  useEffect(() => {
    const element = canvas.current!;
    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const picture = useMemo(() => sketch(scenes, layout, lit), [scenes, layout, lit]);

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
    const place = selected && layout.scenes[selected];
    if (place && scenes[selected]) {
      const gap = 3 / view.zoom;
      pen.globalAlpha = 1;
      pen.lineWidth = 2 / view.zoom;
      pen.strokeStyle = color("navy");
      const tall = cardHeight(scenes[selected]);
      pen.strokeRect(place.x - gap, place.y - gap, cardWidth + gap * 2, tall + gap * 2);
    }
  }, [picture, view, size, selected, scenes, layout]);

  // The picture lets the mouse through, so that the map underneath can be moved.
  useEffect(() => {
    const element = frame.current!;
    const onMove = (event: PointerEvent) => {
      const { left, top } = element.getBoundingClientRect();
      const [x, y] = [event.clientX - left, event.clientY - top];
      const overMap = (event.target as Element).classList.contains("react-flow__pane");
      const at = { x: (x - view.x) / view.zoom, y: (y - view.y) / view.zoom };
      const id = overMap && event.buttons === 0 ? sceneAt(project, at) : undefined;
      setHovered(id ? { name: scenes[id]!.name || "Untitled", x, y } : null);
    };
    element.addEventListener("pointermove", onMove);
    return () => element.removeEventListener("pointermove", onMove);
  }, [frame, project, scenes, view]);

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
export function sceneAt({ scenes, layout }: Project, { x, y }: Position): string | undefined {
  return Object.keys(scenes).findLast((id) => {
    const place = layout.scenes[id];
    return (
      place &&
      x >= place.x &&
      x <= place.x + cardWidth &&
      y >= place.y &&
      y <= place.y + cardHeight(scenes[id]!)
    );
  });
}

interface Layer {
  kind: "story" | "quest";
  dim: boolean;
  links: Path2D;
  cards: Path2D;
}

/** Shapes of the same colour are drawn together, which is much faster. */
function sketch(scenes: Project["scenes"], layout: Project["layout"], lit: Lit): Layer[] {
  const layers: Layer[] = [true, false].flatMap((dim) =>
    (["story", "quest"] as const).map((kind) => ({
      kind,
      dim,
      links: new Path2D(),
      cards: new Path2D(),
    })),
  );
  const layer = (isQuest: boolean, isDim: boolean) => layers[(isDim ? 0 : 2) + (isQuest ? 1 : 0)]!;
  for (const [id, scene] of Object.entries(scenes)) {
    const from = layout.scenes[id];
    if (!from) continue;
    const isQuest = scene.quest !== undefined;
    const isDim = lit !== null && !lit.has(id);
    layer(isQuest, isDim).cards.rect(from.x, from.y, cardWidth, cardHeight(scene));
    exits(scene).forEach(({ to }, index) => {
      const target = typeof to === "object" && scenes[to.scene] ? layout.scenes[to.scene] : null;
      if (typeof to !== "object" || !target) return;
      const { links } = layer(isQuest, isDim || (lit !== null && !lit.has(to.scene)));
      const x = from.x + cardWidth;
      const y = from.y + headHeight + (index + 0.5) * rowHeight;
      const endY = target.y + headHeight / 2;
      const bend = Math.max(60, Math.abs(target.x - x) / 2);
      links.moveTo(x, y);
      links.bezierCurveTo(x + bend, y, target.x - bend, endY, target.x, endY);
    });
  }
  return layers;
}
