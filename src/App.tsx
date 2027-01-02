import { useEffect, useState, type KeyboardEvent } from "react";
import { AppBoundary, PaneBoundary } from "./components/ErrorBoundary";
import { IconButton } from "./components/fields";
import { Inspector } from "./components/Inspector";
import { MapPane } from "./components/MapPane";
import { showReplace } from "./components/Replace";
import { SaveDialogs } from "./components/SaveDialogs";
import { StartScreen } from "./components/StartScreen";
import { StatusBar } from "./components/StatusBar";
import { TopBar } from "./components/TopBar";
import { ImportReport } from "./components/TwineImport";
import { WorldDrawer } from "./components/WorldDrawer";
import { editor, useEditor } from "./editor/editor";
import { save, startAutosave } from "./editor/session";
import { useEngineStatus } from "./engine";
import { showEditor, showSimulator, startSimulator, stopPlaying, useSimulator } from "./simulator/simulator";
import type { Imported } from "./twine/convert";
import { SimulatorPane } from "./simulator/SimulatorPane";
import { StatePanel } from "./simulator/StatePanel";

/** What has to go on, such as saving, is outside what can fail to draw. */
export function App() {
  useEffect(startAutosave, []);
  useEffect(startSimulator, []);
  useEffect(() => {
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  return (
    <>
      <AppBoundary>
        <Window />
      </AppBoundary>
      <AppBoundary>
        <SaveDialogs />
      </AppBoundary>
    </>
  );
}

function Window() {
  const engine = useEngineStatus();
  const path = useEditor((s) => (s.project ? s.path : null));
  const [imported, setImported] = useState<Imported | null>(null);
  return (
    <div className="grid h-full grid-rows-[60px_minmax(0,1fr)_34px]">
      <TopBar />
      {path === null ? <StartScreen onImport={setImported} /> : <Workspace key={path} />}
      <StatusBar engine={engine} />
      {imported && <ImportReport imported={imported} onClose={() => setImported(null)} />}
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
  } else if (key === "h") {
    event.preventDefault();
    showReplace();
  } else if (key === "s") {
    event.preventDefault();
    void save();
  }
}

const widthKey = "continuit.inspectorWidth";
const narrowest = 340;
const widest = 720;

function Workspace() {
  const isPlaying = useSimulator((s) => s.mode === "play");
  const hasPlay = useSimulator((s) => s.playthrough !== null);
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
      {/* Hidden rather than gone, so that it keeps its place. */}
      <div className={isPlaying ? "hidden" : "grid min-h-0"}>
        <PaneBoundary>
          <WorldDrawer />
        </PaneBoundary>
      </div>
      {isPlaying && (
        <PaneBoundary>
          <StatePanel />
        </PaneBoundary>
      )}
      <PaneBoundary>
        <MapPane />
      </PaneBoundary>
      <div className={`relative grid min-h-0 ${hasPlay ? "grid-rows-[auto_minmax(0,1fr)]" : ""}`}>
        {hasPlay && <ModeSwitch isPlaying={isPlaying} />}
        <div className={isPlaying ? "hidden" : "grid min-h-0"}>
          <PaneBoundary>
            <Inspector />
          </PaneBoundary>
        </div>
        {isPlaying && (
          <PaneBoundary>
            <SimulatorPane />
          </PaneBoundary>
        )}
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

/** Goes between the editor and a playthrough, which waits meanwhile. */
function ModeSwitch({ isPlaying }: { isPlaying: boolean }) {
  const button =
    "h-8 px-2.5 font-medium hover:bg-field aria-pressed:bg-navy aria-pressed:text-white";
  return (
    <div className="flex items-center justify-between border-b border-l border-line bg-paper py-2 pr-2.5 pl-[18px]">
      <div
        role="group"
        aria-label="Right pane"
        className="flex divide-x divide-control rounded-[3px] border border-control bg-paper"
      >
        <button type="button" aria-pressed={!isPlaying} className={button} onClick={showEditor}>
          Edit
        </button>
        <button type="button" aria-pressed={isPlaying} className={button} onClick={showSimulator}>
          Simulator
        </button>
      </div>
      <IconButton icon="remove" label="Stop playing" onClick={stopPlaying} />
    </div>
  );
}
