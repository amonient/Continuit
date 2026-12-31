import { useEffect, useState, type FormEvent } from "react";
import type { Failure } from "../editor/editor";
import { create, forget, open, recentProjects } from "../editor/session";
import { asFailure, chooseFolder, copySample, documentsFolder, showGuide } from "../platform";
import { Button, Field, IconButton, PrimaryButton, TextInput, Titled } from "./fields";

const samples = [
  ["linear", "The Last Train", "Choices that matter later"],
  ["hub", "The Lantern Festival", "Side quests in any order"],
  ["open", "Salt Flats", "Free roam, and people who move"],
  ["days", "Five Days to Midwinter", "Quests that run out of time"],
] as const;

export function StartScreen() {
  const [name, setName] = useState("");
  const [folder, setFolder] = useState("");
  const [recent, setRecent] = useState(recentProjects);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  /** The project being opened. Windows can take a while over new files. */
  const [opening, setOpening] = useState<string | null>(null);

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
      <div className="mx-auto mt-[5vh] grid max-w-3xl grid-cols-2 gap-10 rounded-[3px] bg-white p-7">
        <form className="space-y-4" onSubmit={onCreate}>
          <h2 className="text-xl font-semibold">New project</h2>
          <Field label="Name">
            <TextInput value={name} placeholder="Name of your story" onChange={setName} />
          </Field>
          <Titled title="Keep it in">
            <div className="flex gap-2">
              <TextInput label="Keep it in" value={folder} onChange={setFolder} />
              <Button
                onClick={() =>
                  void attempt(async () => {
                    const chosen = await chooseFolder("Where to keep the project", folder);
                    if (chosen) setFolder(chosen);
                  })
                }
              >
                Browse
              </Button>
            </div>
            <p className="mt-1 text-muted">A folder with the project's name is made here.</p>
          </Titled>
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
