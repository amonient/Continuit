import { useState, type FormEvent } from "react";
import { editor, type Failure } from "../editor/editor";
import { createFrom } from "../editor/session";
import { asFailure } from "../platform";
import { importTwine, whyNames, type Imported, type Left } from "../twine/convert";
import { readTwineFiles, type TwineStory } from "../twine/file";
import { Button, Dialog, Field, PrimaryButton, Select, TextInput } from "./fields";
import { FolderField } from "./FolderField";

/** Reads the stories in files, or fails with what to do instead. */
export async function storiesIn(files: File[]): Promise<TwineStory[]> {
  const stories = readTwineFiles(await Promise.all(files.map((file) => file.text())));
  if (stories.length === 0) {
    const name = files.length === 1 ? files[0]!.name : "these files";
    throw new Error(`There is no Twine story in ${name}. In Twine, choose Build, then Publish to File.`);
  }
  return stories;
}

interface ImportDialogProps {
  stories: TwineStory[];
  folder: string;
  onFolder: (folder: string) => void;
  onClose: () => void;
  onImport: (imported: Imported) => void;
}

/** Asks what to call the project and where to keep it. */
export function ImportDialog({ stories, folder, onFolder, onClose, onImport }: ImportDialogProps) {
  const [chosen, setChosen] = useState(0);
  const story = stories[chosen]!;
  const [name, setName] = useState(story.name);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFailure(null);
    try {
      const imported = importTwine(story, name.trim());
      await createFrom(folder, imported.project);
      onImport(imported);
    } catch (error) {
      setFailure(asFailure(error));
      setBusy(false);
    }
  }

  return (
    <Dialog title="Import from Twine" onClose={onClose} isBusy={busy}>
      <form className="mt-3 space-y-4" onSubmit={(event) => void onSubmit(event)}>
        {stories.length > 1 && (
          <Field label="Story">
            <Select
              value={String(chosen)}
              options={stories.map(({ name }, index) => [String(index), name || "Untitled"])}
              onChange={(index) => {
                setChosen(Number(index));
                setName(stories[Number(index)]!.name);
              }}
            />
          </Field>
        )}
        <Field label="Project name">
          <TextInput value={name} placeholder="Name of your story" onChange={setName} />
        </Field>
        <FolderField value={folder} onChange={onFolder} />
        {failure && (
          <p role="alert" className="font-medium text-broken">
            {failure.message}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <PrimaryButton type="submit" disabled={busy || !name.trim() || !folder.trim()}>
            Import
          </PrimaryButton>
        </div>
      </form>
    </Dialog>
  );
}

interface ImportReportProps {
  imported: Imported;
  onClose: () => void;
}

/** Says what is left for the author to do by hand. */
export function ImportReport({ imported: { project, left, counted }, onClose }: ImportReportProps) {
  const scenes = Object.keys(project.scenes).length;
  const groups = new Map<string | undefined, Left[]>();
  for (const one of left) {
    const group = groups.get(one.scene);
    if (group) group.push(one);
    else groups.set(one.scene, [one]);
  }

  return (
    <Dialog title={`${project.settings.name} is imported`} onClose={onClose}>
      <p className="mt-2">
        It has {scenes} {scenes === 1 ? "scene" : "scenes"}.{" "}
        {left.length === 0
          ? "Everything in it carried over."
          : `${left.length} ${left.length === 1 ? "thing" : "things"} did not carry over. Each is also in the notes of its scene, for you to do by hand.`}
      </p>
      {left.length > 0 && (
        <ul aria-label="Did not carry over" className="-mx-1 mt-3 max-h-72 space-y-3 overflow-y-auto border-y border-line px-1 py-3">
          {[...groups].map(([scene, all]) => (
            <li key={scene ?? ""}>
              {scene ? (
                <button
                  type="button"
                  className="font-medium text-story hover:underline"
                  onClick={() => {
                    editor.select({ kind: "scenes", id: scene });
                    onClose();
                  }}
                >
                  {project.scenes[scene]?.name || "Untitled"}
                </button>
              ) : (
                <p className="font-medium">The whole story</p>
              )}
              <ul className="mt-0.5 space-y-0.5">
                {all.map(({ why, code }, index) => (
                  <li key={index} className="wrap-anywhere">
                    <span className="text-muted">{whyNames[why]}:</span> {code}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
      {counted.length > 0 && (
        <p className="mt-3">
          Numbers stop at a lowest and a highest value here. Look over the limits of{" "}
          {counted.length > 6 ? `the ${counted.length} stats in your world` : counted.join(", ")}.
        </p>
      )}
      <div className="mt-4 flex justify-end">
        <PrimaryButton onClick={onClose}>Done</PrimaryButton>
      </div>
    </Dialog>
  );
}
