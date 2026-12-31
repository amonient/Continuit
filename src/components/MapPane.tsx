import type { Viewport } from "@xyflow/react";
import { useRef, useState } from "react";
import { StoryMap } from "../map/StoryMap";

const views = [
  { id: "map", label: "Story map" },
  { id: "lanes", label: "Quest lanes" },
] as const;

export function MapPane() {
  const [viewId, setViewId] = useState<(typeof views)[number]["id"]>("map");
  const viewport = useRef<Viewport>(null);

  const viewSwitch = (
    <div
      role="group"
      aria-label="Map view"
      className="flex divide-x divide-control rounded-[3px] border border-control bg-white"
    >
      {views.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === viewId}
          onClick={() => setViewId(id)}
          className="h-[34px] px-2.5 font-medium hover:bg-field aria-pressed:bg-navy aria-pressed:text-white"
        >
          {label}
        </button>
      ))}
    </div>
  );

  return (
    <main className="relative min-h-0 min-w-0 bg-linear-to-b from-canvas-top to-canvas-bottom">
      {viewId === "map" ? (
        <StoryMap viewport={viewport}>{viewSwitch}</StoryMap>
      ) : (
        <div className="grid h-full place-items-center p-6">
          <div className="absolute top-[15px] right-[15px]">{viewSwitch}</div>
          <div className="max-w-sm text-center">
            <h2 className="text-xl font-semibold">Quest lanes</h2>
            <p className="mt-1 text-muted">
              Side quests will be drawn here, from unlock to expiry. For now, they are on the story
              map in green.
            </p>
          </div>
        </div>
      )}
    </main>
  );
}
