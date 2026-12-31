import { useEffect, useState } from "react";
import { editor, useEditor, type Failure } from "../editor/editor";
import { reload, save } from "../editor/session";
import { asFailure, beforeClosing, closeWindow } from "../platform";
import { Button, Dialog, PrimaryButton } from "./fields";

/** Steps in when changes cannot simply be saved. */
export function SaveDialogs() {
  const failure = useEditor((s) => (s.save.state === "failed" ? s.save.failure : null));
  const saved = useEditor((s) => s.save.state === "saved");
  const [dismissed, setDismissed] = useState<Failure | null>(null);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const listening = beforeClosing(async () => {
      if (await save()) return true;
      setClosing(true);
      return false;
    });
    // Outside the desktop app there is no window to listen to.
    listening.catch(() => {});
    return () => void listening.then((stop) => stop()).catch(() => {});
  }, []);

  if (closing && saved) setClosing(false);

  if (failure?.kind === "changedOnDisk" && failure !== dismissed) {
    return <Conflict failure={failure} onClose={() => setDismissed(failure)} />;
  }
  if (closing && failure) {
    return (
      <Dialog title="Your last changes are not saved" onClose={() => setClosing(false)}>
        <p className="mt-2">{failure.message}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => void closeWindow()}>Close without saving</Button>
          <PrimaryButton onClick={() => setClosing(false)}>Go back</PrimaryButton>
        </div>
      </Dialog>
    );
  }
  return null;
}

function Conflict({ failure, onClose }: { failure: Failure; onClose: () => void }) {
  return (
    <Dialog title="These files were changed outside Continuit" onClose={onClose}>
      <ul className="mt-2 max-h-48 list-disc overflow-y-auto pl-5">
        {failure.files.map(({ file }) => (
          <li key={file}>{file}</li>
        ))}
      </ul>
      <p className="mt-3">
        Nothing has been overwritten. Keeping your version replaces these files. Using the version
        on disk loses the changes you made since the last save.
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <Button
          onClick={() =>
            void reload().catch((error: unknown) => editor.saveFailed(asFailure(error)))
          }
        >
          Use version on disk
        </Button>
        <PrimaryButton onClick={() => void save({ overwrite: true })}>Keep mine</PrimaryButton>
      </div>
    </Dialog>
  );
}
