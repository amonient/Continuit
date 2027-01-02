import { useEffect, useMemo, useState } from "react";
import { useAlerts } from "../alerts/alerts";
import { editor, useEditor, type Failure } from "../editor/editor";
import {
  addPlayer,
  asFailure,
  chooseExport,
  exportDocument,
  exportPage,
  exportSpreadsheet,
  exportStory,
  gameWithoutPlayer,
  type GameEngine,
} from "../platform";
import { NotesToggle } from "../readers/ReaderNotes";
import { countCut } from "../script/spreadsheet";
import { languageName, usual } from "../translate/languages";
import { countStates } from "../translate/texts";
import { Button, Dialog, PrimaryButton, Titled } from "./fields";
import { sayCut } from "./Languages";
import { LoadChanges } from "./ScriptChanges";

const kinds = {
  page: {
    name: "Web page",
    about:
      "Makes one file that plays the story. Send it to anyone: they open it in a web browser on a computer, and need nothing else.",
    care: "Your notes and the map are left out. The rest of the story is in the file, for anyone who looks inside it.",
    place: "Anywhere outside the project's own folder",
    extension: "html",
    exportsKey: "continuit.pages",
    run: exportPage,
  },
  document: {
    name: "Document",
    about:
      "Puts the script in a Word document, in reading order, with who speaks, how, and where each choice leads. For proofreading and recording.",
    care: "Your notes are left out. Changes made in the document do not come back into the story. Those in a spreadsheet can.",
    place: "Anywhere outside the project's own folder",
    extension: "docx",
    exportsKey: "continuit.documents",
    run: exportDocument,
  },
  spreadsheet: {
    name: "Spreadsheet",
    about:
      "Puts every line, question and option in an Excel file, one to a row. For proofreading, finding all the lines of one character, or counting words.",
    care: "To have the story translated, use Languages in the project settings instead.",
    place: "Anywhere outside the project's own folder",
    extension: "xlsx",
    exportsKey: "continuit.spreadsheets",
    run: exportSpreadsheet,
  },
  unity: {
    name: "Unity",
    about: "Puts the whole story in one file for your game to play. Its music and sounds go in a folder beside it.",
    care: "Your notes and the map are left out.",
    place: "Anywhere in your game's Assets folder",
    extension: "json",
    exportsKey: "continuit.exports",
    run: exportStory,
  },
  godot: {
    name: "Godot",
    about: "Puts the whole story in one file for your game to play. Its music and sounds go in a folder beside it.",
    care: "Your notes and the map are left out.",
    place: "Anywhere in your game's project folder",
    extension: "json",
    exportsKey: "continuit.godotExports",
    run: exportStory,
  },
} as const;
type Kind = keyof typeof kinds;

const players: Record<GameEngine, { needed: string; added: string }> = {
  unity: {
    needed: "This game needs the Continuit Player package to play stories.",
    added: "The Continuit Player was added. Unity sets it up when you go back to it.",
  },
  godot: {
    needed: "This game needs the Continuit player to play stories.",
    added: "The Continuit player was added, in addons/continuit. Godot finds it when you go back to it.",
  },
};

const kindKey = "continuit.exportKind";

/** Where each project was last exported to, by its folder. */
function lastExports(kind: Kind): Record<string, string> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(kinds[kind].exportsKey) ?? "{}");
    return typeof kept === "object" && kept !== null ? (kept as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const [kind, setKind] = useState<Kind>(() => {
    const last = localStorage.getItem(kindKey) ?? "";
    return Object.hasOwn(kinds, last) ? (last as Kind) : "page";
  });
  return (
    <Dialog title="Export" onClose={onClose}>
      <fieldset className="mt-3 flex flex-wrap gap-x-4">
        <legend className="sr-only">Export as</legend>
        {(Object.keys(kinds) as Kind[]).map((each) => (
          <label key={each} className="flex min-h-9 items-center gap-2 font-medium whitespace-nowrap">
            <input
              type="radio"
              name="kind"
              className="size-4 accent-navy"
              checked={kind === each}
              onChange={() => {
                localStorage.setItem(kindKey, each);
                setKind(each);
              }}
            />
            {kinds[each].name}
          </label>
        ))}
      </fieldset>
      <ExportAs key={kind} kind={kind} onClose={onClose} />
    </Dialog>
  );
}

function ExportAs({ kind, onClose }: { kind: Kind; onClose: () => void }) {
  const { about, care, place, extension, exportsKey, run: write } = kinds[kind];
  const isGame = kind === "unity" || kind === "godot";
  const path = useEditor((s) => s.path);
  const [to, setTo] = useState<string | null>(() => {
    const last: unknown = lastExports(kind)[path];
    return typeof last === "string" ? last : null;
  });
  const [state, setState] = useState<"ready" | "busy" | "done" | Failure>("ready");

  async function choose(): Promise<string | null> {
    const name = editor.state.project?.settings.name.replace(/[<>:"/\\|?*]/g, "").trim();
    const chosen = await chooseExport(to ?? `${name || "Story"}.${extension}`, extension);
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
      await write(path, file, project);
      localStorage.setItem(exportsKey, JSON.stringify({ ...lastExports(kind), [path]: file }));
      setState("done");
    } catch (error) {
      setState(asFailure(error));
    }
  }

  return (
    <>
      <p className="mt-2">{about}</p>
      <p className="mt-2 text-muted">{care}</p>
      <div className="mt-4">
        <Titled title="Export to">
          <div className="flex items-center gap-3">
            <p className={`min-w-0 flex-1 wrap-anywhere ${to ? "" : "text-muted"}`}>
              {to ?? place}
            </p>
            <Button onClick={() => void choose()}>{to ? "Change" : "Choose"}</Button>
          </div>
        </Titled>
      </div>
      {kind === "page" && (
        <div className="mt-4">
          <NotesToggle />
        </div>
      )}
      {isGame && to && <Player key={to} engine={kind} file={to} />}
      {(kind === "page" || isGame) && <Untranslated onShow={onClose} />}
      {isGame && <Unplayable engine={kinds[kind].name} />}
      {kind === "spreadsheet" && <Cut />}
      {kind === "spreadsheet" && <LoadChanges />}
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
    </>
  );
}

/** Offers to add the player to a game that cannot play stories yet. */
function Player({ engine, file }: { engine: GameEngine; file: string }) {
  const [game, setGame] = useState<string | null>(null);
  const [state, setState] = useState<"ready" | "busy" | "done" | Failure>("ready");
  useEffect(() => {
    let isStale = false;
    gameWithoutPlayer(engine, file).then(
      (found) => isStale || setGame(found),
      // Only an offer, and exporting works without it.
      () => {},
    );
    return () => {
      isStale = true;
    };
  }, [engine, file]);
  if (!game) return null;

  async function add(game: string) {
    setState("busy");
    try {
      await addPlayer(engine, game);
      setState("done");
    } catch (error) {
      setState(asFailure(error));
    }
  }

  return (
    <div className="mt-4 flex items-center gap-3 border-t border-line pt-4">
      <p className="flex-1" role="status">
        {state === "done"
          ? players[engine].added
          : typeof state === "object"
            ? state.message
            : players[engine].needed}
      </p>
      {state !== "done" && (
        <Button disabled={state === "busy"} onClick={() => void add(game)}>
          Add it
        </Button>
      )}
    </div>
  );
}

/** Says which translations have gaps, since those show in the story's own language. */
function Untranslated({ onShow }: { onShow: () => void }) {
  const project = useEditor((s) => s.project);
  if (!project) return null;
  const gaps = Object.keys(project.translations ?? {}).filter(
    (language) => countStates(project, language).missing > 0,
  );
  if (gaps.length === 0) return null;
  return (
    <div className="mt-4 flex items-center gap-3 border-l-3 border-control pl-3">
      <p className="flex-1">
        {new Intl.ListFormat("en").format(gaps.map(languageName))}{" "}
        {gaps.length === 1 ? "is" : "are"} not finished. What is missing shows in{" "}
        {languageName(project.settings.language ?? usual)}.
      </p>
      <Button
        onClick={() => {
          editor.select({ kind: "translation", language: gaps[0]! });
          onShow();
        }}
      >
        Show
      </Button>
    </div>
  );
}

/** Says which sounds only browsers can play. */
function Unplayable({ engine }: { engine: string }) {
  const project = useEditor((s) => s.project);
  const files = new Set<string>();
  for (const { music, blocks } of Object.values(project?.scenes ?? {})) {
    if (typeof music === "object") files.add(music.file);
    for (const block of blocks) if (block.type === "dialogue" && block.sound) files.add(block.sound);
  }
  const names = [...files].filter((file) => file.endsWith(".m4a")).sort();
  if (names.length === 0) return null;
  return (
    <p className="mt-4 border-l-3 border-control pl-3">
      {new Intl.ListFormat("en").format(names)} cannot be played in {engine}. Use an MP3, OGG or WAV file
      instead.
    </p>
  );
}

/** Says which texts do not fit in a spreadsheet. */
function Cut() {
  const project = useEditor((s) => s.project);
  const count = useMemo(() => (project ? countCut(project) : 0), [project]);
  return count > 0 && <p className="mt-4 border-l-3 border-control pl-3">{sayCut(count)}</p>;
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
