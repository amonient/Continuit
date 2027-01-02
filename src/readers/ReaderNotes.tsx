import { useRef, useState } from "react";
import { scrollToBlock } from "../alerts/AlertList";
import { AddButton, Button, Select, Toggle } from "../components/fields";
import { editor, useEditor, useProject } from "../editor/editor";
import { asFailure } from "../platform";
import { script } from "../script/script";
import { playReader } from "../simulator/simulator";
import type { Project, ReaderNote, Scene } from "../story/model";
import { withNames } from "../story/text";
import { languageName } from "../translate/languages";
import { isAbout, merge, readSent } from "./load";

const none: ReaderNote[] = [];
const notesOf = (project: Project) => project.readerNotes ?? none;

/** Whether readers of the web page can write notes. */
export function NotesToggle() {
  const isOn = useProject((p) => p.settings.page?.notes ?? false);
  return (
    <div>
      <Toggle
        checked={isOn}
        onChange={(on) =>
          editor.edit((p) => {
            p.settings.page = { ...p.settings.page, notes: on || undefined };
          })
        }
      >
        Let readers leave notes
      </Toggle>
      <p className="text-muted">
        They write them while they play, and send you a file. You load it under Notes from readers.
      </p>
    </div>
  );
}

/** The way to the notes, in the project settings. */
export function NotesSection() {
  const notes = useProject(notesOf);
  const left = notes.filter((note) => !note.done).length;
  return (
    <section aria-label="Notes from readers" className="border-t border-line pt-4">
      <button
        type="button"
        className="flex min-h-10 w-full items-center justify-between gap-3 border-y border-line px-1 text-left font-medium text-story hover:bg-field"
        onClick={() => editor.select({ kind: "readers" })}
      >
        Notes from readers
        <span className="font-normal text-muted">
          {notes.length === 0 ? "None yet" : left === 0 ? "All done" : `${left.toLocaleString("en")} to look at`}
        </span>
      </button>
    </section>
  );
}

/** How many notes are left, for the status bar. */
export function NotesStatus() {
  const left = useEditor((s) => (s.project ? notesOf(s.project).filter((note) => !note.done).length : 0));
  const isOpen = useEditor((s) => s.selection?.kind === "readers");
  if (left === 0) return null;
  return (
    <button
      type="button"
      aria-pressed={isOpen}
      title="Show what readers said"
      className="-mx-2 flex h-7 shrink-0 items-center gap-1.5 rounded-[3px] px-2 hover:bg-field aria-pressed:bg-field"
      onClick={() => editor.select({ kind: "readers" })}
    >
      <b className="font-semibold text-ink">{left.toLocaleString("en")}</b>
      {left === 1 ? "reader note" : "reader notes"}
    </button>
  );
}

/** What readers said about one scene and is still to do. */
export function NotesHere({ id }: { id: string }) {
  const all = useProject(notesOf);
  const notes = all.filter((note) => note.scene === id && !note.done);
  if (notes.length === 0) return null;
  return (
    <section aria-label="Notes from readers">
      <h3 className="mb-2 text-lg font-semibold">Notes from readers</h3>
      <ul className="space-y-2">
        {notes.map((note) => (
          <NoteCard key={note.id} note={note} />
        ))}
      </ul>
    </section>
  );
}

/** Everything readers said, and where it is loaded. */
export function ReaderNotes() {
  const project = useProject((p) => p);
  const notes = notesOf(project);
  const [filter, setFilter] = useState<"left" | "all">("left");
  const shown = notes.filter((note) => filter === "all" || !note.done);
  const done = notes.filter((note) => note.done).length;
  const groups = inOrder(project, shown);
  return (
    <div className="space-y-4">
      <div>
        <AddButton icon="left" onClick={() => editor.select({ kind: "project" })}>
          Project settings
        </AddButton>
        <h2 className="mt-1 text-xl font-semibold">Notes from readers</h2>
      </div>
      {notes.length === 0 && (
        <p>
          {project.settings.page?.notes ? "Export" : "Switch this on, export"} the story as a web page and send it to someone. They can write a note on any line.
          Load the file they send back here.
        </p>
      )}
      {(notes.length === 0 || !project.settings.page?.notes) && <NotesToggle />}
      <Load />
      {notes.length > 0 && (
        <div className="flex items-center gap-2 border-t border-line pt-4">
          <Select
            label="Show"
            className="w-44 shrink-0"
            value={filter}
            options={[
              ["left", "Still to do"],
              ["all", "All notes"],
            ]}
            onChange={setFilter}
          />
          {done > 0 && (
            <Button
              onClick={() =>
                editor.edit((p) => {
                  const left = notesOf(p).filter((note) => !note.done);
                  if (left.length > 0) p.readerNotes = left;
                  else delete p.readerNotes;
                })
              }
            >
              Remove {done.toLocaleString("en")} done
            </Button>
          )}
        </div>
      )}
      {notes.length > 0 && shown.length === 0 && <p className="text-muted">Nothing is left to do.</p>}
      {groups.map(({ id, scene, notes }) => (
        <section key={id} aria-label={scene ? scene.name || "Untitled" : "Not in the story any more"}>
          <h3 className="mb-2 font-semibold">
            {scene ? (
              <button
                type="button"
                className="text-left text-story hover:underline"
                onClick={() => editor.select({ kind: "scenes", id })}
              >
                {scene.name || "Untitled"}
              </button>
            ) : (
              "Not in the story any more"
            )}
          </h3>
          <ul className="space-y-2">
            {notes.map((note) => (
              <NoteCard key={note.id} note={note} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Notes by scene, in the order of the story. Those without one come last. */
function inOrder(project: Project, notes: ReaderNote[]) {
  const groups: { id: string; scene?: Scene; notes: ReaderNote[] }[] = [];
  for (const { id } of script(project).flatMap((part) => part.scenes)) {
    const here = notes.filter((note) => note.scene === id);
    const scene = project.scenes[id];
    // The script has the wordings in it as well.
    if (!scene) continue;
    const place = (note: ReaderNote) => {
      const index = scene.blocks.findIndex((block) => block.id === note.block);
      return index < 0 ? scene.blocks.length : index;
    };
    if (here.length > 0) groups.push({ id, scene, notes: here.sort((a, b) => place(a) - place(b)) });
  }
  const gone = notes.filter((note) => !Object.hasOwn(project.scenes, note.scene));
  if (gone.length > 0) groups.push({ id: "gone", notes: gone });
  return groups;
}

function NoteCard({ note }: { note: ReaderNote }) {
  const world = useProject((p) => p.world);
  const scene = useProject((p) => p.scenes[note.scene]);
  const isHere = useEditor((s) => s.selection?.kind === "scenes" && s.selection.id === note.scene);
  const block = scene?.blocks.find((one) => one.id === note.block);
  const now = block?.type === "dialogue" ? block.text : block?.type === "choice" ? (block.prompt ?? "") : "";
  const change = (recipe: (note: ReaderNote) => void) =>
    editor.edit((p) => {
      const found = p.readerNotes?.find(({ id }) => id === note.id);
      if (found) recipe(found);
    });
  const who = [note.reader, note.language && `reading ${languageName(note.language)}`].filter(Boolean).join(", ");
  return (
    <li className={`rounded-[3px] border border-line px-2.5 py-2 ${note.done ? "text-muted" : ""}`}>
      {note.about ? (
        <p dir="auto" className="line-clamp-3 border-l-3 border-control pl-2 whitespace-pre-line text-muted select-text wrap-anywhere">
          {withNames(note.about, world)}
        </p>
      ) : (
        scene && <p className="text-muted">{block ? "About the choice" : "About the scene"}</p>
      )}
      <p dir="auto" className="mt-1 whitespace-pre-line select-text wrap-anywhere">
        {note.text}
      </p>
      {who && <p className="text-muted">{who}</p>}
      {scene && note.block && (note.about ?? "") !== now && (
        <p className="text-muted">{block ? "The text has changed since." : "This is not in the scene any more."}</p>
      )}
      <div className="mt-1 -ml-1.5 flex flex-wrap items-center">
        {scene && (
          <TextButton title="Opens the simulator where the reader was" onClick={() => playReader(note.path ?? [])}>
            Play to here
          </TextButton>
        )}
        {block && (
          <TextButton
            onClick={() => {
              if (!isHere) editor.select({ kind: "scenes", id: note.scene });
              // The scene has to be there first.
              setTimeout(() => scrollToBlock(block.id), isHere ? 0 : 50);
            }}
          >
            Go to the block
          </TextButton>
        )}
        <TextButton
          onClick={() =>
            change((found) => {
              if (note.done) delete found.done;
              else found.done = true;
            })
          }
        >
          {note.done ? "Not done yet" : "Done"}
        </TextButton>
      </div>
    </li>
  );
}

function TextButton({ title, onClick, children }: { title?: string; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      title={title}
      className="rounded-[3px] px-1.5 font-medium text-story hover:bg-field"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Load() {
  const input = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState("");
  const [problems, setProblems] = useState<string[]>([]);

  async function load(files: File[]) {
    const { path } = editor.state;
    const failed: string[] = [];
    let loaded: ReaderNote[] = [];
    for (const file of files) {
      try {
        const sent = readSent(await file.text());
        // The project can be closed while a file is read.
        if (editor.state.path !== path || !editor.state.project) return;
        if (!isAbout(editor.state.project, sent)) {
          throw new Error(`These notes are about another story${sent.story && `, “${sent.story}”`}.`);
        }
        loaded = loaded.concat(sent.notes);
      } catch (error) {
        failed.push(files.length > 1 ? `${file.name}: ${asFailure(error).message}` : asFailure(error).message);
      }
    }
    if (editor.state.path !== path || !editor.state.project) return;
    // Notes can be marked as done while the files are read.
    const { notes, fresh } = merge(notesOf(editor.state.project), loaded);
    if (fresh > 0) {
      editor.edit((p) => {
        p.readerNotes = notes;
      });
    }
    setProblems(failed);
    const isRead = failed.length < files.length;
    setSaid(!isRead ? "" : fresh === 0 ? "There is nothing new in this." : `${fresh.toLocaleString("en")} ${fresh === 1 ? "note" : "notes"} loaded.`);
  }

  return (
    <div className="space-y-2">
      <input
        ref={input}
        type="file"
        accept=".json"
        multiple
        hidden
        aria-label="Files from readers"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // The same file can be chosen again later.
          event.target.value = "";
          if (files.length > 0) void load(files);
        }}
      />
      <Button onClick={() => input.current?.click()}>Load notes</Button>
      <p role="status" className="empty:hidden">
        {said}
      </p>
      {problems.map((problem) => (
        <p key={problem} role="alert" className="text-broken">
          {problem}
        </p>
      ))}
    </div>
  );
}
