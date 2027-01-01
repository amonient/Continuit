import { useState } from "react";
import { editor, useEditor } from "../editor/editor";
import { close } from "../editor/session";
import { showGuide } from "../platform";
import { showSimulator } from "../simulator/simulator";
import { ExportDialog } from "./ExportDialog";
import { Button, IconButton, PrimaryButton } from "./fields";
import { showReplace } from "./Replace";

export function TopBar() {
  const name = useEditor((s) => s.project?.settings.name);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const [exporting, setExporting] = useState(false);
  return (
    <header className="flex items-center gap-4 border-b border-line bg-paper px-4">
      <div className="flex shrink-0 items-center gap-2.5 text-mark">
        <Logo />
        <h1 className="text-2xl font-semibold">Continuit</h1>
      </div>
      {name !== undefined && (
        <>
          <button
            type="button"
            title="Project settings"
            className="h-9 min-w-0 truncate rounded-[3px] px-2.5 font-medium hover:bg-field"
            onClick={() => editor.select({ kind: "project" })}
          >
            {name || "Untitled project"}
          </button>
          <div className="flex">
            <IconButton icon="undo" label="Undo" disabled={!canUndo} onClick={() => editor.undo()} />
            <IconButton icon="redo" label="Redo" disabled={!canRedo} onClick={() => editor.redo()} />
            <IconButton icon="search" label="Find and replace" title="Find and replace (Ctrl+H)" onClick={showReplace} />
          </div>
          <Button className="ml-auto" title="Play the story here" onClick={showSimulator}>
            Play
          </Button>
          <Button title="How everything works, with a tutorial" onClick={() => void showGuide()}>
            Guide
          </Button>
          <Button onClick={() => void close()}>
            Close project
          </Button>
          <PrimaryButton onClick={() => setExporting(true)}>Export</PrimaryButton>
          {exporting && <ExportDialog onClose={() => setExporting(false)} />}
        </>
      )}
    </header>
  );
}

/** One path splitting into two: the same mark as the app icon. */
function Logo() {
  return (
    <svg viewBox="0 0 24 24" className="size-7" aria-hidden="true">
      <path
        d="M5 12h4c4 0 4-6 8-6h2M9 12c4 0 4 6 8 6h2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      />
      <circle cx="4.5" cy="12" r="3.5" fill="currentColor" />
      <circle cx="19.5" cy="6" r="3" fill="currentColor" />
      <circle cx="19.5" cy="18" r="3" fill="currentColor" />
    </svg>
  );
}
