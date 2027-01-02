import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AddButton, Button, Field, PrimaryButton, TextInput } from "../components/fields";
import { editor, useEditor, useProject } from "../editor/editor";
import { save } from "../editor/session";
import { asFailure, keepVersion, listVersions, readVersion } from "../platform";
import { readScene, type Row } from "../script/script";
import type { Project } from "../story/model";
import { withNames } from "../story/text";
import { bringBackAll, bringBackScene, when, type Comparison, type Version } from "./model";

const number = (count: number) => count.toLocaleString("en");
const many = (count: number, one: string) => `${number(count)} ${one}${count === 1 ? "" : "s"}`;

/** The way to the earlier versions, in the project settings. */
export function VersionsSection() {
  return (
    <section aria-label="Earlier versions" className="border-t border-line pt-4">
      <button
        type="button"
        className="flex min-h-10 w-full items-center justify-between gap-3 border-y border-line px-1 text-left font-medium text-story hover:bg-field"
        onClick={() => editor.select({ kind: "versions" })}
      >
        Earlier versions
        <span className="font-normal text-muted">Look at them, or go back</span>
      </button>
    </section>
  );
}

/** Everything that was kept of the story, and the way back to it. */
export function Versions() {
  const path = useEditor((s) => s.path);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [open, setOpen] = useState<Version | null>(null);
  const [problem, setProblem] = useState("");
  const [said, setSaid] = useState("");

  async function refresh() {
    try {
      setVersions(await listVersions(path));
    } catch (error) {
      setProblem(asFailure(error).message);
    }
  }
  useEffect(() => void refresh(), [path]);

  /** Keeps the story as it is on screen. */
  async function keep(label: string): Promise<boolean> {
    setProblem("");
    setSaid("");
    try {
      if (!(await save())) throw new Error("The story could not be saved, so this version was not kept.");
      await keepVersion(path, label);
      await refresh();
      return true;
    } catch (error) {
      setProblem(asFailure(error).message);
      return false;
    }
  }

  async function goBack(then: Project) {
    // Undo brings it back too, but only until the project is closed.
    if (!(await keep("Before going back"))) return;
    if (editor.state.path !== path) return;
    editor.edit((p) => bringBackAll(p, then));
    setOpen(null);
    setSaid("The story is as it was then. What you had is the newest version on this list.");
  }

  const notices = (
    <>
      <p role="status" className="empty:hidden">
        {said}
      </p>
      {problem && (
        <p role="alert" className="text-broken">
          {problem}
        </p>
      )}
    </>
  );

  if (open) {
    return (
      <OneVersion
        key={open.id}
        version={open}
        notices={notices}
        onClose={() => {
          setOpen(null);
          setProblem("");
        }}
        onGoBack={(then) => void goBack(then)}
      />
    );
  }
  const days = new Map<string, Version[]>();
  for (const version of versions ?? []) {
    const { day } = when(version.id);
    days.set(day, [...(days.get(day) ?? []), version]);
  }
  return (
    <div className="space-y-4">
      <div>
        <AddButton icon="left" onClick={() => editor.select({ kind: "project" })}>
          Project settings
        </AddButton>
        <h2 className="mt-1 text-xl font-semibold">Earlier versions</h2>
        <p className="text-muted">
          While you write, Continuit keeps the story as it was every ten minutes. Older versions get fewer. Those that
          you name stay.
        </p>
      </div>
      <KeepThis
        onKeep={async (label) => {
          const isKept = await keep(label);
          if (isKept) setSaid(`Kept as “${label}”.`);
          return isKept;
        }}
      />
      {notices}
      {versions?.length === 0 && <p className="text-muted">There are none yet. The first comes with your next change.</p>}
      {[...days].map(([day, versions]) => (
        <section key={day} aria-label={day}>
          <h3 className="mb-1 font-semibold">{day}</h3>
          <ul className="divide-y divide-line border-y border-line">
            {versions.map((version) => (
              <li key={version.id}>
                <button
                  type="button"
                  className="flex min-h-10 w-full items-baseline gap-3 px-1 py-2 text-left hover:bg-field"
                  onClick={() => {
                    setSaid("");
                    setProblem("");
                    setOpen(version);
                  }}
                >
                  <span className="shrink-0 font-medium text-story">{when(version.id).time}</span>
                  <span className="min-w-0 flex-1 wrap-anywhere">{version.label}</span>
                  <span className="shrink-0 text-muted">
                    {many(version.scenes, "scene")}, {many(version.words, "word")}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function KeepThis({ onKeep }: { onKeep: (label: string) => Promise<boolean> }) {
  const [label, setLabel] = useState("");
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (label.trim()) void onKeep(label.trim()).then((isKept) => isKept && setLabel(""));
      }}
    >
      <div className="min-w-0 flex-1">
        <Field label="Keep it as it is now">
          <TextInput placeholder="Name, such as First draft" value={label} onChange={(next) => setLabel(next)} />
        </Field>
      </div>
      <Button type="submit" disabled={!label.trim()}>
        Keep
      </Button>
    </form>
  );
}

const otherNames: Record<Comparison["others"][number], string> = {
  settings: "project settings",
  translations: "translations",
  chapters: "chapters",
  quests: "quests",
  npcs: "NPCs",
  items: "items",
  factions: "factions",
  stats: "stats",
  areas: "areas",
  flags: "global flags",
  rules: "rules",
  wordings: "wordings",
  answers: "remembered answers",
  tags: "tags",
  stickyNotes: "sticky notes",
};

/** In milliseconds. While the author types, nothing is compared. */
const pause = 400;

interface OneVersionProps {
  version: Version;
  notices: ReactNode;
  onClose: () => void;
  onGoBack: (then: Project) => void;
}

/** What is not the same as in one version, scene by scene. */
function OneVersion({ version, notices, onClose, onGoBack }: OneVersionProps) {
  const project = useProject((p) => p);
  const path = useEditor((s) => s.path);
  const saved = useEditor((s) => s.saved);
  const [found, setFound] = useState<Comparison | null>(null);
  const [cannotSave, setCannotSave] = useState(false);
  const [cannotRead, setCannotRead] = useState("");
  const problem = cannotSave ? "The story could not be saved, so it cannot be compared." : cannotRead;

  // It is compared with what is on disk, so changes go there first.
  useEffect(() => {
    let isOld = false;
    const put = () => void save().then((isSaved) => isOld || setCannotSave(!isSaved));
    const timer = setTimeout(put, found ? pause : 0);
    return () => {
      isOld = true;
      clearTimeout(timer);
    };
    // Only a change of the story has to be saved.
  }, [project]);
  useEffect(() => {
    let isOld = false;
    setCannotSave(false);
    readVersion(path, version.id).then(
      (comparison) => {
        if (isOld) return;
        setFound(comparison);
        setCannotRead("");
      },
      (error) => isOld || setCannotRead(asFailure(error).message),
    );
    return () => {
      isOld = true;
    };
  }, [path, version.id, saved]);

  const { day, time } = when(version.id);
  const isSame = found && [found.gone, found.changed, found.added, found.others].every((list) => list.length === 0);
  return (
    <div className="space-y-4">
      <div>
        <AddButton icon="left" onClick={onClose}>
          Earlier versions
        </AddButton>
        <h2 className="mt-1 text-xl font-semibold">
          {day}, {time}
        </h2>
        {version.label && <p className="wrap-anywhere">{version.label}</p>}
        <p className="text-muted">
          {many(version.scenes, "scene")}, {many(version.words, "word")}
        </p>
      </div>
      {notices}
      {problem && (
        <p role="alert" className="text-broken">
          {problem}
        </p>
      )}
      {isSame && <p>The story is the same now.</p>}
      {found && !isSame && (
        <>
          <PrimaryButton onClick={() => onGoBack(found.project)}>Go back to this version</PrimaryButton>
          <Scenes title="Deleted since" ids={found.gone} then={found.project} />
          <Scenes title="Changed since" ids={found.changed} then={found.project} />
          {found.added.length > 0 && (
            <section aria-label="New since">
              <h3 className="mb-1 font-semibold">New since</h3>
              <p>{found.added.map((id) => project.scenes[id]?.name || "Untitled").join(", ")}</p>
            </section>
          )}
          {found.others.length > 0 && (
            <p className="text-muted">Also different: {found.others.map((name) => otherNames[name]).join(", ")}.</p>
          )}
        </>
      )}
    </div>
  );
}

function Scenes({ title, ids, then }: { title: string; ids: string[]; then: Project }) {
  const [open, setOpen] = useState<string | null>(null);
  if (ids.length === 0) return null;
  return (
    <section aria-label={title}>
      <h3 className="mb-1 font-semibold">{title}</h3>
      <ul className="divide-y divide-line border-y border-line">
        {ids.map((id) => (
          <li key={id}>
            <button
              type="button"
              aria-expanded={open === id}
              className="min-h-10 w-full px-1 text-left font-medium text-story hover:bg-field"
              onClick={() => setOpen(open === id ? null : id)}
            >
              {then.scenes[id]!.name || "Untitled"}
            </button>
            {open === id && <OldScene id={id} then={then} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What a scene was, with what is not in it like that any more pointed out. */
function OldScene({ id, then }: { id: string; then: Project }) {
  const now = useProject((p) => p);
  const rows = useMemo(() => readScene(then, id, then.scenes[id]!).rows, [then, id]);
  const same = useMemo(() => {
    const scene = now.scenes[id];
    return new Set(scene && readScene(now, id, scene).rows.map((row) => JSON.stringify(row)));
  }, [now, id]);
  const isThere = id in now.scenes;
  const isMarked = (row: Row) => isThere && !same.has(JSON.stringify(row));
  return (
    <div className="space-y-2 px-1 pb-3">
      {rows.length === 0 && <p className="text-muted">It was empty.</p>}
      {isThere && rows.length > 0 && (
        <p className="text-muted">
          {rows.some(isMarked) ? "How it was. What has changed is marked." : "These lines are still there as they were."}
        </p>
      )}
      <ul className="space-y-1.5">
        {rows.map((row, index) => (
          <li
            key={index}
            className={`border-l-3 pl-2 select-text wrap-anywhere ${isMarked(row) ? "border-story bg-field" : "border-transparent"}`}
          >
            {isMarked(row) && <span className="sr-only">Changed: </span>}
            <OldRow row={row} then={then} />
          </li>
        ))}
      </ul>
      <Button onClick={() => editor.edit((p) => bringBackScene(p, then, id))}>Bring back this scene</Button>
    </div>
  );
}

function OldRow({ row, then }: { row: Row; then: Project }) {
  const text = (words: string) => withNames(words, then.world) || "…";
  if (row.type === "aside") {
    return (
      <span className="text-muted">
        {row.text}
        {row.to && `: ${row.to.name}`}
      </span>
    );
  }
  return (
    <span dir="auto" className="whitespace-pre-line">
      {row.type === "line" && row.speaker && <b className="font-semibold">{row.speaker}: </b>}
      {row.type === "option" && "→ "}
      {text(row.text)}
    </span>
  );
}
