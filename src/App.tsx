import { useEffect, useState, type KeyboardEvent } from "react";
import { startChecks } from "./alerts/alerts";
import { Inspector } from "./components/Inspector";
import { MapPane } from "./components/MapPane";
import { SaveDialogs } from "./components/SaveDialogs";
import { StartScreen } from "./components/StartScreen";
import { StatusBar } from "./components/StatusBar";
import { TopBar } from "./components/TopBar";
import { WorldDrawer } from "./components/WorldDrawer";
import { editor, useEditor } from "./editor/editor";
import { save, startAutosave } from "./editor/session";
import { useEngineStatus } from "./engine";

export function App() {
  const engine = useEngineStatus();
  const path = useEditor((s) => (s.project ? s.path : null));
  useEffect(startAutosave, []);
  useEffect(startChecks, []);
  useEffect(() => {
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  return (
    <div className="grid h-full grid-rows-[60px_minmax(0,1fr)_34px]">
      <TopBar />
      {path === null ? <StartScreen /> : <Workspace key={path} />}
      <StatusBar engine={engine} />
      <SaveDialogs />
    </div>
  );
}

function onShortcut(event: globalThis.KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || !editor.state.project) return;
  const key = event.key.toLowerCase();
  // The app keeps its own history, so the browser's must not run as well.
  if (key === "z") {
    event.preventDefault();
    if (event.shiftKey) editor.redo();
    else editor.undo();
  } else if (key === "y") {
    event.preventDefault();
    editor.redo();
  } else if (key === "s") {
    event.preventDefault();
    void save();
  }
}

const widthKey = "continuit.inspectorWidth";
const narrowest = 340;
const widest = 720;

function Workspace() {
  const [width, setWidth] = useState(() => {
    const kept = Number(localStorage.getItem(widthKey));
    return kept >= narrowest && kept <= widest ? kept : 440;
  });

  function resize(next: number) {
    const clamped = Math.round(Math.min(widest, Math.max(narrowest, next)));
    setWidth(clamped);
    localStorage.setItem(widthKey, String(clamped));
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowLeft") resize(width + 20);
    if (event.key === "ArrowRight") resize(width - 20);
  }

  return (
    <div
      className="relative grid min-h-0"
      style={{ gridTemplateColumns: `240px minmax(200px, 1fr) minmax(${narrowest}px, ${width}px)` }}
    >
      <WorldDrawer />
      <MapPane />
      <div className="relative grid min-h-0">
        <Inspector />
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Inspector width"
          aria-valuenow={width}
          aria-valuemin={narrowest}
          aria-valuemax={widest}
          tabIndex={0}
          className="absolute inset-y-0 -left-1 w-2 cursor-col-resize hover:bg-story/30 focus-visible:bg-story/30"
          onKeyDown={onKeyDown}
          onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              resize(window.innerWidth - event.clientX);
            }
          }}
        />
      </div>
    </div>
  );
}
