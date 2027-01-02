import { useRef, useState } from "react";
import { useQuestEffects } from "../lanes/effects";
import { StoryMap, type Left } from "../map/StoryMap";
import { ScriptView } from "../script/ScriptView";

const views = [
  { id: "map", label: "Story map" },
  { id: "lanes", label: "Quest lanes" },
  { id: "script", label: "Script" },
] as const;

export type ViewId = (typeof views)[number]["id"];

export function MapPane() {
  const [viewId, setViewId] = useState<ViewId>("map");
  const left = useRef<Partial<Record<ViewId, Left>>>({});
  const leftScript = useRef<string | null>(null);
  // Asked for here, so that the answer is kept while the map is on show.
  const effects = useQuestEffects(viewId === "lanes");
  const change = (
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
  );
  return (
    <main className="relative min-h-0 min-w-0 bg-linear-to-b from-canvas-top to-canvas-bottom">
      {viewId === "script" ? (
        <ScriptView left={leftScript}>{change}</ScriptView>
      ) : (
        <StoryMap key={viewId} view={viewId} effects={effects} left={left}>
          {change}
        </StoryMap>
      )}
    </main>
  );
}
