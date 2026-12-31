import { useEffect, useState } from "react";
import { useAlerts } from "../alerts/alerts";
import { editor, useEditor, type Failure } from "../editor/editor";
import { addPlayer, asFailure, chooseExport, exportStory, gameWithoutPlayer } from "../platform";
import { Button, Dialog, PrimaryButton, Titled } from "./fields";

const exportsKey = "continuit.exports";

/** Where each project was last exported to, by its folder. */
function lastExports(): Record<string, string> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(exportsKey) ?? "{}");
    return typeof kept === "object" && kept !== null ? (kept as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const path = useEditor((s) => s.path);
  const [to, setTo] = useState<string | null>(() => lastExports()[path] ?? null);
  const [state, setState] = useState<"ready" | "busy" | "done" | Failure>("ready");

  async function choose(): Promise<string | null> {
    const name = editor.state.project?.settings.name.replace(/[<>:"/\\|?*]/g, "").trim();
    const chosen = await chooseExport(to ?? `${name || "Story"}.json`);
    if (!chosen) return null;
    setTo(chosen);
    setState("ready");
    return chosen;
  }

  async function run() {
    const { project } = editor.state;
    const file = to ?? (await choose());
    if (!project || !file) return;
    setState("busy");
    try {
      await exportStory(path, file, project);
      localStorage.setItem(exportsKey, JSON.stringify({ ...lastExports(), [path]: file }));
      setState("done");
    } catch (error) {
      setState(asFailure(error));
    }
  }

  return (
    <Dialog title="Export for Unity" onClose={onClose}>
      <p className="mt-2">
        Puts the whole story in one file for your game to play. Your notes and the map are left out.
      </p>
      <div className="mt-4">
        <Titled title="Export to">
          <div className="flex items-center gap-3">
            <p className={`min-w-0 flex-1 wrap-anywhere ${to ? "" : "text-muted"}`}>
              {to ?? "Anywhere in your game's Assets folder"}
            </p>
            <Button onClick={() => void choose()}>{to ? "Change" : "Choose"}</Button>
          </div>
        </Titled>
      </div>
      {to && <Player key={to} file={to} />}
      <Faults onShow={onClose} />
      <div className="mt-5 flex items-center justify-end gap-2">
        <p role="status" className="mr-auto text-muted">
          {state === "busy" && "Exporting…"}
          {state === "done" && "Exported"}
        </p>
        <Button onClick={onClose}>Close</Button>
        <PrimaryButton disabled={state === "busy"} onClick={() => void run()}>
          Export
        </PrimaryButton>
      </div>
      {typeof state === "object" && (
        <p role="alert" className="mt-3 text-broken">
          {state.message}
        </p>
      )}
    </Dialog>
  );
}

/** Offers to add the player to a game that cannot play stories yet. */
function Player({ file }: { file: string }) {
  const [game, setGame] = useState<string | null>(null);
  const [state, setState] = useState<"ready" | "busy" | "done" | Failure>("ready");
  useEffect(() => {
    let isStale = false;
    gameWithoutPlayer(file).then(
      (found) => isStale || setGame(found),
      // Only an offer, and exporting works without it.
      () => {},
    );
    return () => {
      isStale = true;
    };
  }, [file]);
  if (!game) return null;

  async function add(game: string) {
    setState("busy");
    try {
      await addPlayer(game);
      setState("done");
    } catch (error) {
      setState(asFailure(error));
    }
  }

  return (
    <div className="mt-4 flex items-center gap-3 border-t border-line pt-4">
      <p className="flex-1" role="status">
        {state === "done"
          ? "The Continuit Player was added. Unity sets it up when you go back to it."
          : typeof state === "object"
            ? state.message
            : "This game needs the Continuit Player package to play stories."}
      </p>
      {state !== "done" && (
        <Button disabled={state === "busy"} onClick={() => void add(game)}>
          Add it
        </Button>
      )}
    </div>
  );
}

/** Says what the checks found, since a player could run into it. */
function Faults({ onShow }: { onShow: () => void }) {
  const broken = useAlerts((s) => s.alerts.filter((a) => a.severity === "broken").length);
  const isChecking = useAlerts((s) => s.status === "checking");
  if (broken === 0) {
    return isChecking ? <p className="mt-4 text-muted">The checks are still running.</p> : null;
  }
  return (
    <div className="mt-4 flex items-center gap-3 border-l-3 border-broken pl-3">
      <p className="flex-1">
        {broken === 1 ? "One thing is" : `${broken.toLocaleString()} things are`} broken. You can
        still export, but players may get stuck.
      </p>
      <Button
        onClick={() => {
          editor.select({ kind: "alerts" });
          onShow();
        }}
      >
        Show
      </Button>
    </div>
  );
}
