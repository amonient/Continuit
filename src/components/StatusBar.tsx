import { AlertIcon } from "../alerts/AlertIcon";
import { hasStartScene } from "../alerts/AlertList";
import { useAlerts, type AlertState } from "../alerts/alerts";
import { setAppearance, useAppearance, type Appearance } from "../appearance";
import { editor, useEditor, type SaveState } from "../editor/editor";
import { save } from "../editor/session";
import type { EngineStatus } from "../engine";
import { NotesStatus } from "../readers/ReaderNotes";
import { UpdateCheck } from "./UpdateCheck";

export function StatusBar({ engine }: { engine: EngineStatus }) {
  const scenes = useEditor((s) => (s.project ? Object.keys(s.project.scenes).length : null));
  const saving = useEditor((s) => s.save);
  const appearance = useAppearance();
  return (
    <footer className="flex items-center gap-6 border-t border-line bg-paper px-4 text-[15px] text-muted">
      {scenes !== null && (
        <>
          <button
            type="button"
            title="Show the story in numbers"
            className="-mx-2 h-7 shrink-0 rounded-[3px] px-2 hover:bg-field"
            onClick={() => editor.select({ kind: "numbers" })}
          >
            <b className="font-semibold text-ink">{scenes.toLocaleString()}</b>{" "}
            {scenes === 1 ? "scene" : "scenes"}
          </button>
          <SaveStatus save={saving} />
          <AlertStatus />
          <NotesStatus />
        </>
      )}
      {scenes === null && engine.state === "ready" && <UpdateCheck version={engine.info.version} />}
      <select
        aria-label="Colours of the app"
        title="Colours of the app"
        className="select -mr-3 ml-auto field-sizing-content h-7 shrink-0 rounded-[3px] bg-paper pr-6 pl-2 hover:bg-field"
        value={appearance}
        onChange={(event) => setAppearance(event.target.value as Appearance)}
      >
        <option value="light">Light</option>
        <option value="dark">Dark</option>
        <option value="system">Same as computer</option>
      </select>
      <span role="status" className="shrink-0">
        {describe(engine)}
      </span>
    </footer>
  );
}

/** What the checks found, in short. Opens the whole list. */
function AlertStatus() {
  const alerts = useAlerts((s) => s.alerts);
  const status = useAlerts((s) => s.status);
  const isProven = useAlerts(
    ({ notProven: { softLocks, unreached, speakers, rules } }) =>
      !softLocks && [unreached, speakers, rules].every((spots) => spots.length === 0),
  );
  const hasStart = useEditor(hasStartScene);
  const isOpen = useEditor((s) => s.selection?.kind === "alerts");
  const broken = alerts.filter((a) => a.severity === "broken").length;
  const warnings = alerts.length - broken;
  const summary = summarise(status, { hasStart, isProven, isClean: alerts.length === 0 });
  if (status === "waiting" && alerts.length === 0) return null;
  return (
    <button
      type="button"
      aria-pressed={isOpen}
      title="Show everything the checks found"
      className="-mx-2 flex h-7 shrink-0 items-center gap-3 rounded-[3px] px-2 hover:bg-field aria-pressed:bg-field"
      onClick={() => editor.select({ kind: "alerts" })}
    >
      {broken > 0 && (
        <span className="flex items-center gap-1.5">
          <AlertIcon kind="broken" />
          <span>
            <b className="font-semibold text-ink">{broken.toLocaleString()}</b> broken
          </span>
        </span>
      )}
      {warnings > 0 && (
        <span className="flex items-center gap-1.5">
          <AlertIcon kind="warning" />
          <span>
            <b className="font-semibold text-ink">{warnings.toLocaleString()}</b> worth a look
          </span>
        </span>
      )}
      {summary && (
        <span className="flex items-center gap-1.5">
          {summary === "Not proven" && <AlertIcon kind="unproven" />}
          {summary}
        </span>
      )}
    </button>
  );
}

function summarise(
  status: AlertState["status"],
  story: { hasStart: boolean; isProven: boolean; isClean: boolean },
): string {
  if (status === "unavailable") return "Checks have stopped";
  if (!story.hasStart) return "No start scene";
  if (status === "checking") return "Checking…";
  if (!story.isProven) return "Not proven";
  return story.isClean ? "No faults found" : "";
}

function SaveStatus({ save: { state, ...rest } }: { save: SaveState }) {
  if (state !== "failed") {
    return (
      <button
        type="button"
        title="Show earlier versions"
        className="-mx-2 h-7 shrink-0 rounded-[3px] px-2 hover:bg-field"
        onClick={() => editor.select({ kind: "versions" })}
      >
        {state === "saved" ? "Saved" : "Saving…"}
      </button>
    );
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
