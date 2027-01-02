import { useState } from "react";
import { asFailure, showReleases, stopUpdate, update } from "../platform";
import { newerThan } from "../updates";
import { Button, Dialog, PrimaryButton } from "./fields";

type State = "ready" | "checking" | "newest" | "failed" | { newer: string };

const button =
  "h-7 shrink-0 rounded-[3px] px-1.5 font-medium text-story hover:bg-field disabled:text-muted disabled:hover:bg-paper";

/** Looks for a newer version when it is pressed, and never by itself. */
export function UpdateCheck({ version }: { version: string }) {
  const [state, setState] = useState<State>("ready");
  const [isUpdating, setIsUpdating] = useState(false);

  async function check() {
    setState("checking");
    try {
      const newer = await newerThan(version);
      setState(newer ? { newer } : "newest");
    } catch {
      setState("failed");
    }
  }

  const isNewer = typeof state === "object";
  return (
    <div className="-ml-1.5 flex items-center gap-2">
      {isNewer ? (
        <button type="button" className={`${button} order-last`} onClick={() => setIsUpdating(true)}>
          Update now
        </button>
      ) : (
        <button
          type="button"
          title="Asks GitHub for the newest version"
          className={button}
          disabled={state === "checking"}
          onClick={() => void check()}
        >
          Check for updates
        </button>
      )}
      <span role="status" className={isNewer ? "ml-1.5 text-ink" : ""}>
        {state === "checking" && "Checking…"}
        {state === "newest" && "This is the newest version."}
        {state === "failed" && "Could not find out. Check your internet connection, or try again later."}
        {isNewer && `Version ${state.newer} is out.`}
      </span>
      {isNewer && isUpdating && <Update version={state.newer} onClose={() => setIsUpdating(false)} />}
    </div>
  );
}

/** Nothing else can be opened meanwhile, as Continuit closes when the update is there. */
function Update({ version, onClose }: { version: string; onClose: () => void }) {
  const [percent, setPercent] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [cannotOpen, setCannotOpen] = useState(false);

  async function start() {
    setProblem(null);
    setPercent(0);
    try {
      // What was sent before a failure can come in after it.
      const show = (percent: number) => setPercent((now) => (now === null ? null : percent));
      if (!(await update(show))) onClose();
    } catch (error) {
      setProblem(asFailure(error).message);
      setPercent(null);
    }
  }

  /** How often it could not be stopped. Each time, what was just closed opens again. */
  const [refusals, setRefusals] = useState(0);
  const refuse = () => setRefusals((count) => count + 1);

  const isRunning = percent !== null;
  return (
    <Dialog
      key={refusals}
      title={`Update to ${version}`}
      onClose={() => {
        if (isRunning) stopUpdate().then((isStopped) => (isStopped ? onClose() : refuse()), refuse);
        else onClose();
      }}
    >
      {problem ? (
        <div role="alert" className="mt-2 space-y-2">
          <p>{problem}</p>
          <p className="text-muted">
            {cannotOpen
              ? "The download page is github.com/amonient/Continuit/releases"
              : "Nothing was changed. You can also get the new version from the download page."}
          </p>
        </div>
      ) : (
        <p className="mt-2">
          Continuit downloads the new version from GitHub and closes to install it. Then it opens again. Your projects
          stay as they are.
        </p>
      )}
      {isRunning && (
        <div className="mt-4">
          <div
            role="progressbar"
            aria-label="Download"
            aria-valuenow={percent}
            className="h-2 overflow-hidden rounded-[3px] bg-field"
          >
            <div className="h-full bg-story" style={{ width: `${percent}%` }} />
          </div>
          {refusals > 0 && (
            <p role="alert" className="mt-3">
              The update could not be stopped. Continuit closes when it is ready.
            </p>
          )}
          <p className="mt-1 text-muted">{percent < 100 ? `Downloading… ${percent}%` : "Installing…"}</p>
        </div>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={(event) => event.currentTarget.closest("dialog")?.close()}>
          {isRunning || !problem ? "Cancel" : "Close"}
        </Button>
        {problem && (
          <Button onClick={() => void showReleases().catch(() => setCannotOpen(true))}>Open the download page</Button>
        )}
        {!isRunning && (
          <PrimaryButton onClick={() => void start()}>{problem ? "Try again" : "Update and restart"}</PrimaryButton>
        )}
      </div>
    </Dialog>
  );
}
