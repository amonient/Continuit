import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Failure } from "../editor/editor";
import { create, forget, open, recentProjects } from "../editor/session";
import { asFailure, chooseFolder, copySample, documentsFolder, showGuide } from "../platform";
import type { Imported } from "../twine/convert";
import type { TwineStory } from "../twine/file";
import { Button, Field, IconButton, PrimaryButton, TextInput } from "./fields";
import { FolderField } from "./FolderField";
import { ImportDialog, storiesIn } from "./TwineImport";

const samples = [
  ["linear", "The Last Train", "Choices that matter later"],
  ["hub", "The Lantern Festival", "Side quests in any order"],
  ["open", "Salt Flats", "Free roam, and people who move"],
  ["days", "Five Days to Midwinter", "Quests that run out of time"],
] as const;

export function StartScreen({ onImport }: { onImport: (imported: Imported) => void }) {
  const [name, setName] = useState("");
  const [folder, setFolder] = useState("");
  const [recent, setRecent] = useState(recentProjects);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  /** The project being opened. Windows can take a while over new files. */
  const [opening, setOpening] = useState<string | null>(null);
  const [found, setFound] = useState<TwineStory[] | null>(null);
  const twineFile = useRef<HTMLInputElement>(null);

  async function openFolder(path: string) {
    setOpening(path);
    try {
      await open(path);
    } finally {
      setOpening(null);
    }
  }

  useEffect(() => {
    documentsFolder().then(
      (documents) => setFolder((chosen) => chosen || documents),
      // The author can still choose one.
      () => {},
    );
  }, []);

  async function attempt(action: () => Promise<void>) {
    setBusy(true);
    setFailure(null);
    try {
      await action();
    } catch (error) {
      setFailure(asFailure(error));
    } finally {
      setBusy(false);
    }
  }

  function onCreate(event: FormEvent) {
    event.preventDefault();
    void attempt(() => create(folder, name));
  }

  return (
    <main className="overflow-y-auto bg-linear-to-b from-canvas-top to-canvas-bottom p-6">
      <div className="mx-auto mt-[5vh] grid max-w-3xl grid-cols-2 gap-10 rounded-[3px] bg-paper p-7">
        <form className="space-y-4" onSubmit={onCreate}>
          <h2 className="text-xl font-semibold">New project</h2>
          <Field label="Name">
            <TextInput value={name} placeholder="Name of your story" onChange={setName} />
          </Field>
          <FolderField value={folder} onChange={setFolder} />
          <PrimaryButton type="submit" disabled={busy || !name.trim() || !folder.trim()}>
            Create project
          </PrimaryButton>
        </form>

        <section aria-label="Open a project">
          <h2 className="text-xl font-semibold">Open a project</h2>
          <ul className="mt-3">
            {recent.map((project) => (
              <li key={project.path} className="group flex items-center">
                <button
                  type="button"
                  disabled={busy}
                  className="-ml-2.5 min-w-0 flex-1 rounded-[3px] px-2.5 py-1.5 text-left hover:bg-field"
                  onClick={() => void attempt(() => openFolder(project.path))}
                >
                  <span className="block truncate font-medium">{project.name || "Untitled"}</span>
                  <span className="block truncate text-[15px] text-muted" title={project.path}>
                    {project.path}
                  </span>
                </button>
                <IconButton
                  icon="remove"
                  label={`Remove ${project.name} from this list`}
                  onClick={() => {
                    forget(project.path);
                    setRecent(recentProjects());
                  }}
                />
              </li>
            ))}
          </ul>
          <Button
            className="mt-3"
            disabled={busy}
            onClick={() =>
              void attempt(async () => {
                const chosen = await chooseFolder("Open a project folder");
                if (chosen) await openFolder(chosen);
              })
            }
          >
            Open folder
          </Button>
          <p role="status" className="mt-3 truncate text-muted">
            {opening && `Opening ${opening}…`}
          </p>
        </section>

        <section aria-label="New to Continuit?" className="col-span-2 border-t border-line pt-5">
          <div className="flex items-center gap-4">
            <h2 className="flex-1 text-xl font-semibold">New to Continuit?</h2>
            <Button onClick={() => void attempt(showGuide)}>Start the tutorial</Button>
          </div>
          <p className="mt-2 text-muted">
            Or look around in a finished story. You get a copy in your Documents folder.
          </p>
          <ul className="mt-2 grid grid-cols-2 gap-x-10">
            {samples.map(([id, name, about]) => (
              <li key={id}>
                <button
                  type="button"
                  disabled={busy}
                  className="-ml-2.5 w-full rounded-[3px] px-2.5 py-1.5 text-left hover:bg-field"
                  onClick={() =>
                    void attempt(async () =>
                      openFolder(await copySample(id, await documentsFolder())),
                    )
                  }
                >
                  <span className="block font-medium">{name}</span>
                  <span className="block text-[15px] text-muted">{about}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Import from Twine" className="col-span-2 border-t border-line pt-5">
          <div className="flex items-center gap-4">
            <h2 className="flex-1 text-xl font-semibold">Import from Twine</h2>
            <input
              ref={twineFile}
              type="file"
              accept=".html,.htm,.twee,.tw,.twee3,.txt,.json"
              multiple
              hidden
              aria-label="Twine file"
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                // The same file can be chosen again later.
                event.target.value = "";
                if (files.length > 0) void attempt(async () => setFound(await storiesIn(files)));
              }}
            />
            <Button disabled={busy} onClick={() => twineFile.current?.click()}>
              Choose a file
            </Button>
          </div>
          <p className="mt-2 text-muted">
            A story published or exported from Twine. It becomes a new project, and your Twine file stays as it is.
          </p>
        </section>

        {found && (
          <ImportDialog
            stories={found}
            folder={folder}
            onFolder={setFolder}
            onClose={() => setFound(null)}
            onImport={onImport}
          />
        )}

        {failure && (
          <div role="alert" className="col-span-2 border-t border-line pt-4">
            <p className="font-medium text-broken">{failure.message}</p>
            <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto">
              {failure.files.map(({ file, message }, index) => (
                <li key={index}>
                  <span className="font-medium">{file}</span> {message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </main>
  );
}
