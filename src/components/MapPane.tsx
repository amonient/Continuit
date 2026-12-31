import { useState } from "react";

const views = [
  {
    id: "map",
    label: "Story map",
    empty: "Scenes and the choices that link them will appear here.",
  },
  {
    id: "lanes",
    label: "Quest lanes",
    empty: "Side quests will appear here, from unlock to expiry.",
  },
] as const;

export function MapPane() {
  const [viewId, setViewId] = useState<(typeof views)[number]["id"]>("map");
  const view = views.find((v) => v.id === viewId)!;

  return (
    <main className="relative flex items-center justify-center bg-linear-to-b from-canvas-top to-canvas-bottom p-6">
      <div
        role="group"
        aria-label="Map view"
        className="absolute top-3.5 right-3.5 flex divide-x divide-control rounded-[3px] border border-control bg-white"
      >
        {views.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === viewId}
            onClick={() => setViewId(id)}
            className="h-9 px-2.5 font-medium hover:bg-field aria-pressed:bg-navy aria-pressed:text-white"
          >
            {label}
          </button>
        ))}
      </div>
      <div className="max-w-sm text-center">
        <h2 className="text-xl font-semibold">{view.label}</h2>
        <p className="mt-1 text-muted">{view.empty}</p>
      </div>
    </main>
  );
}
