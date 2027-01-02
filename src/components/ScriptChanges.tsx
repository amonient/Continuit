import { useRef, useState } from "react";
import { editor, useProject, type Failure } from "../editor/editor";
import { asFailure } from "../platform";
import { findChanges, type Change, type Found } from "../script/changes";
import { replace } from "../story/replace";
import { withNames } from "../story/text";
import { look } from "../translate/load";
import { readTables } from "../translate/table";
import { Button, Dialog, PrimaryButton } from "./fields";

const number = (count: number) => count.toLocaleString("en");
const texts = (count: number) => `${number(count)} ${count === 1 ? "text" : "texts"}`;

/** Takes the spreadsheet of the script back, once someone has worked on it. */
export function LoadChanges() {
  const file = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [said, setSaid] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);

  async function read(chosen: File) {
    setSaid("");
    setFailure(null);
    const { path } = editor.state;
    try {
      const returned = look(await readTables(new Uint8Array(await chosen.arrayBuffer())), "");
      const { project } = editor.state;
      // While the file was read, another project can have been opened.
      if (!project || editor.state.path !== path) return;
      const found = findChanges(project, returned);
      if (found.changes.length > 0) setFound(found);
      else setSaid(["There is nothing new in this file.", ...leftOut(found)].join(" "));
    } catch (error) {
      setFailure(asFailure(error));
    }
  }

  function take(chosen: Change[]) {
    editor.edit((p) => replace(p, chosen.map(({ match }) => match)));
    setFound(null);
    setSaid([`${texts(chosen.length)} changed. Ctrl+Z takes it back.`, ...leftOut(found!)].join(" "));
  }

  return (
    <div className="mt-4 border-t border-line pt-4">
      <div className="flex items-center gap-3">
        <p className="flex-1">Did someone correct the Text column? Load the file to see what they changed.</p>
        <input
          ref={file}
          type="file"
          accept=".xlsx,.xlsm,.csv,.tsv,.txt"
          hidden
          aria-label="Changed spreadsheet"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            // The same file can be chosen again later.
            event.target.value = "";
            if (chosen) void read(chosen);
          }}
        />
        <Button onClick={() => file.current?.click()}>Load changes</Button>
      </div>
      <p role="status" aria-label="Loaded" className="mt-2 empty:hidden">
        {said}
      </p>
      {failure && (
        <p role="alert" className="mt-2 text-broken">
          {failure.message}
        </p>
      )}
      {found && <Review found={found} onClose={() => setFound(null)} onTake={take} />}
    </div>
  );
}

/** What the author may be missing. */
function leftOut({ gone, empty, cut }: Found): string[] {
  const are = (count: number, one: string, more: string) => `${texts(count)} ${count === 1 ? one : more}`;
  return [
    gone > 0 && `${are(gone, "is", "are")} not in the story any more.`,
    empty > 0 && `${are(empty, "is empty in the file, and stays as it is", "are empty in the file, and stay as they are")}.`,
    cut > 0 && `${are(cut, "was", "were")} left out, as the end may be missing: a cell in Excel was full.`,
  ].filter((text) => text !== false);
}

/** How many are shown at first. */
const page = 50;

interface ReviewProps {
  found: Found;
  onClose: () => void;
  onTake: (chosen: Change[]) => void;
}

function Review({ found, onClose, onTake }: ReviewProps) {
  const { changes, knowsBefore } = found;
  const [most, setMost] = useState(page);
  // What both changed is for the author to decide.
  const [chosen, setChosen] = useState(
    () => new Set(changes.filter(({ isBoth }) => !isBoth).map(({ key }) => key)),
  );
  const isAll = chosen.size === changes.length;
  const pick = (key: string, isPicked: boolean) => {
    const next = new Set(chosen);
    if (isPicked) next.add(key);
    else next.delete(key);
    setChosen(next);
  };

  return (
    <Dialog title="Changes to the script" onClose={onClose}>
      <p className="mt-2">Pick the ones to put in your story.</p>
      {!knowsBefore && (
        <p className="mt-2 border-l-3 border-control pl-3">
          This file does not say what was in it at first, so texts that you changed yourself since then are
          here too. Look at each one.
        </p>
      )}
      {leftOut(found).map((text) => (
        <p key={text} className="mt-2 text-muted">
          {text}
        </p>
      ))}
      <ul aria-label="Changes" className="mt-3 max-h-[50vh] divide-y divide-line overflow-y-auto border-y border-line">
        {changes.slice(0, most).map((change) => (
          <li key={change.key}>
            <Row change={change} isPicked={chosen.has(change.key)} onPick={(next) => pick(change.key, next)} />
          </li>
        ))}
        {changes.length > most && (
          <li className="py-2.5">
            <Button onClick={() => setMost(most + page * 2)}>Show more ({number(changes.length - most)})</Button>
          </li>
        )}
      </ul>
      <div className="mt-4 flex justify-end gap-2">
        <Button
          className="mr-auto"
          onClick={() => setChosen(new Set(isAll ? [] : changes.map(({ key }) => key)))}
        >
          {isAll ? "Pick none" : "Pick all"}
        </Button>
        <Button onClick={onClose}>Cancel</Button>
        <PrimaryButton
          disabled={chosen.size === 0}
          onClick={() => onTake(changes.filter(({ key }) => chosen.has(key)))}
        >
          Change {texts(chosen.size)}
        </PrimaryButton>
      </div>
    </Dialog>
  );
}

function Row({ change, isPicked, onPick }: { change: Change; isPicked: boolean; onPick: (next: boolean) => void }) {
  const world = useProject((p) => p.world);
  const { original, to, isBoth, hasOtherValues } = change;
  const { scene, type, speaker, text } = original;
  return (
    <label className="flex items-start gap-3 py-2.5 pr-2">
      <input
        type="checkbox"
        className="mt-1 size-4 shrink-0 accent-navy"
        checked={isPicked}
        onChange={(event) => onPick(event.target.checked)}
      />
      <span className="min-w-0 flex-1 space-y-0.5 wrap-anywhere">
        <span className="block text-muted">
          {scene?.name}: {type === "Line" ? speaker : type}
        </span>
        <del dir="auto" className="block whitespace-pre-line text-muted">
          {withNames(text, world)}
        </del>
        <ins dir="auto" className="block font-medium whitespace-pre-line no-underline">
          {withNames(to, world)}
        </ins>
        {isBoth && (
          <span className="block border-l-3 border-control pl-2.5">
            You changed this one too, since the file was made.
          </span>
        )}
        {hasOtherValues && (
          <span className="block border-l-3 border-control pl-2.5">
            What is in braces is not the same as before.
          </span>
        )}
      </span>
    </label>
  );
}
