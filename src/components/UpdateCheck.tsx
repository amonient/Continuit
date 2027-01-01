import { useState } from "react";
import { showReleases } from "../platform";
import { newerThan } from "../updates";

type State = "ready" | "checking" | "newest" | "failed" | { newer: string };

const button =
  "h-7 shrink-0 rounded-[3px] px-1.5 font-medium text-story hover:bg-field disabled:text-muted disabled:hover:bg-white";

/** Looks for a newer version when it is pressed, and never by itself. */
export function UpdateCheck({ version }: { version: string }) {
  const [state, setState] = useState<State>("ready");
  const [cannotOpen, setCannotOpen] = useState(false);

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
        <button
          type="button"
          className={`${button} order-last`}
          onClick={() => void showReleases().catch(() => setCannotOpen(true))}
        >
          Open the download page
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
        {isNewer &&
          (cannotOpen
            ? `Version ${state.newer} is at github.com/amonient/Continuit/releases`
            : `Version ${state.newer} is out.`)}
      </span>
    </div>
  );
}
