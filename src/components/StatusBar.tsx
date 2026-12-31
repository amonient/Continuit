import { useEditor, type SaveState } from "../editor/editor";
import { save } from "../editor/session";
import type { EngineStatus } from "../engine";

export function StatusBar({ engine }: { engine: EngineStatus }) {
  const scenes = useEditor((s) => (s.project ? Object.keys(s.project.scenes).length : null));
  const saving = useEditor((s) => s.save);
  return (
    <footer className="flex items-center gap-6 border-t border-line bg-white px-4 text-[15px] text-muted">
      {scenes !== null && (
        <>
          <span className="shrink-0">
            <b className="font-semibold text-ink">{scenes.toLocaleString()}</b>{" "}
            {scenes === 1 ? "scene" : "scenes"}
          </span>
          <SaveStatus save={saving} />
        </>
      )}
      <span role="status" className="ml-auto shrink-0">
        {describe(engine)}
      </span>
    </footer>
  );
}

function SaveStatus({ save: { state, ...rest } }: { save: SaveState }) {
  if (state !== "failed") {
    return <span>{state === "saved" ? "Saved" : "Saving…"}</span>;
  }
  if (!("failure" in rest)) return null;
  const { message, files } = rest.failure;
  const detail = files.map((f) => `${f.file} ${f.message}`.trim()).join("\n");
  return (
    <span className="flex min-w-0 items-center gap-2 text-broken" role="alert">
      <span className="truncate" title={detail}>Not saved. {message}</span>
      <button
        type="button"
        className="shrink-0 rounded-[3px] px-1.5 font-medium text-story hover:bg-field"
        onClick={() => void save()}
      >
        Try again
      </button>
    </span>
  );
}

function describe(engine: EngineStatus): string {
  switch (engine.state) {
    case "starting":
      return "Starting story engine";
    case "ready":
      return `Story engine ${engine.info.version} ready`;
    case "unavailable":
      return "Story engine unavailable. Restart Continuit.";
  }
}
