import { useRef, useState } from "react";
import { useQuestEffects } from "../lanes/effects";
import { StoryMap, type Left } from "../map/StoryMap";

const views = [
  { id: "map", label: "Story map" },
  { id: "lanes", label: "Quest lanes" },
] as const;

export type ViewId = (typeof views)[number]["id"];

export function MapPane() {
  const [viewId, setViewId] = useState<ViewId>("map");
  const left = useRef<Partial<Record<ViewId, Left>>>({});
  // Asked for here, so that the answer is kept while the map is on show.
  const effects = useQuestEffects(viewId === "lanes");
  return (
    <main className="relative min-h-0 min-w-0 bg-linear-to-b from-canvas-top to-canvas-bottom">
      <StoryMap key={viewId} view={viewId} effects={effects} left={left}>
        <div
          role="group"
          aria-label="Map view"
          className="flex divide-x divide-control rounded-[3px] border border-control bg-paper"
        >
          {views.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === viewId}
              onClick={() => setViewId(id)}
              className="h-[34px] px-2.5 whitespace-nowrap font-medium hover:bg-field aria-pressed:bg-navy aria-pressed:text-white"
            >
              {label}
            </button>
          ))}
        </div>
      </StoryMap>
    </main>
  );
}
