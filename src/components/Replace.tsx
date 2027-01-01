import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { scrollToBlock } from "../alerts/AlertList";
import { editor, useEditor, useProject } from "../editor/editor";
import { showEditor } from "../simulator/simulator";
import type { Project, World } from "../story/model";
import { places, replace, search, type Match, type Piece, type Wanted } from "../story/replace";
import { withNames } from "../story/text";
import { Button, Field, PrimaryButton, Select, TextInput, Toggle } from "./fields";

const nothing: Wanted = { find: "", with: "", matchCase: false, wholeWords: false, part: "all" };

/** What was last looked for, to come back to after going to a scene. */
let kept = { path: "", wanted: nothing };

/** Opens the panel, with the words that are selected in a field. */
export function showReplace() {
  const { path } = editor.state;
  const field = document.activeElement;
  let selected = "";
  if (field instanceof HTMLTextAreaElement || (field instanceof HTMLInputElement && field.type === "text")) {
    selected = field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0);
  }
  const wanted = kept.path === path ? kept.wanted : nothing;
  const isOpen = editor.state.selection?.kind === "replace";
  kept = { path, wanted: selected && !selected.includes("\n") && !isOpen ? { ...wanted, find: selected } : wanted };
  showEditor();
  editor.select({ kind: "replace" });
}

/** How many places are shown at first. */
const page = 50;
const number = (count: number) => count.toLocaleString("en");

export function ReplacePanel() {
  const project = useProject((p) => p);
  const path = useEditor((s) => s.path);
  const [wanted, setWanted] = useState(kept.path === path ? kept.wanted : nothing);
  const [most, setMost] = useState(page);
  const [said, setSaid] = useState<{ text: string; of: Project } | null>(null);
  /** Which button takes the focus after the one that was pressed is gone. */
  const [focusAt, setFocusAt] = useState<number | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => top.current?.querySelector("input")?.focus(), []);
  useLayoutEffect(() => {
    if (focusAt === null) return;
    const buttons = list.current?.querySelectorAll<HTMLElement>("[data-replace]") ?? [];
    (buttons[Math.min(focusAt, buttons.length - 1)] ?? top.current?.querySelector("input"))?.focus();
    setFocusAt(null);
  }, [focusAt]);

  const all = useMemo(() => places(project), [project]);
  const settled = useDeferredValue(wanted);
  const matches = useMemo(() => search(all, settled, project.world), [all, settled, project.world]);
  const total = matches.reduce((sum, { count }) => sum + count, 0);

  function change(next: Partial<Wanted>) {
    kept = { path, wanted: { ...wanted, ...next } };
    setWanted(kept.wanted);
    setMost(page);
  }

  function run(chosen: Match[]) {
    editor.edit((p) => replace(p, chosen));
    const count = chosen.reduce((sum, match) => sum + match.count, 0);
    // Gone again once something else changes, such as by undo.
    setSaid({ text: `${number(count)} replaced. Ctrl+Z takes it back.`, of: editor.state.project! });
  }

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-semibold">Find and replace</h2>
      <div ref={top} className="space-y-3">
        <Field label="Find">
          <TextInput value={wanted.find} onChange={(find) => change({ find })} />
        </Field>
        <Field label="Replace with">
          <TextInput value={wanted.with} onChange={(next) => change({ with: next })} />
        </Field>
        <Field label="Look in">
          <Select
            value={wanted.part}
            options={[
              ["all", "Everything"],
              ["script", "The script"],
              ["names", "Names"],
              ["notes", "Notes and details"],
            ]}
            onChange={(part) => change({ part })}
          />
        </Field>
        <div>
          <Toggle checked={wanted.matchCase} onChange={(matchCase) => change({ matchCase })}>
            Match capitals
          </Toggle>
          <Toggle checked={wanted.wholeWords} onChange={(wholeWords) => change({ wholeWords })}>
            Whole words only
          </Toggle>
        </div>
      </div>
      <div className="flex items-center gap-3 border-t border-line pt-4">
        <p role="status" className="flex-1">
          {said?.of === project
            ? said.text
            : settled.find &&
              (total === 0
                ? "It is not in the story."
                : `Found ${number(total)} ${total === 1 ? "time" : "times"}, in ${number(matches.length)} ${matches.length === 1 ? "place" : "places"}.`)}
        </p>
        {/* What is about to change has to be what is on show. */}
        <PrimaryButton disabled={total === 0 || settled !== wanted} onClick={() => run(matches)}>
          Replace all
        </PrimaryButton>
      </div>
      {matches.length > 0 && (
        <ul ref={list} aria-label="Found" className="divide-y divide-line border-y border-line">
          {matches.slice(0, most).map((match, index) => (
            <Found
              key={match.place.path.join("/")}
              match={match}
              world={project.world}
              onReplace={() => {
                run([match]);
                setFocusAt(index);
              }}
            />
          ))}
        </ul>
      )}
      {matches.length > most && (
        <Button onClick={() => setMost(most + page * 2)}>Show more ({number(matches.length - most)})</Button>
      )}
    </div>
  );
}

function Found({ match, world, onReplace }: { match: Match; world: World; onReplace: () => void }) {
  const { place, pieces } = match;
  const read = (text: string) => (place.hasValues ? withNames(text, world) : text);
  return (
    <li className="flex items-start gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="wrap-anywhere text-muted">
          <button
            type="button"
            className="text-left font-medium text-story hover:underline"
            onClick={() => {
              editor.select(place.at);
              if (place.block) requestAnimationFrame(() => scrollToBlock(place.block!));
            }}
          >
            {place.title}
          </button>
          {": "}
          {place.type}
        </p>
        <p dir="auto" className="whitespace-pre-line wrap-anywhere">
          {pieces.map((piece, index) =>
            piece.next === undefined ? (
              shorten(piece, index === 0, index === pieces.length - 1, read)
            ) : (
              <span key={index}>
                <del className="text-muted">{read(piece.text)}</del>
                {piece.next && <ins className="bg-field-hover font-medium no-underline">{read(piece.next)}</ins>}
              </span>
            ),
          )}
        </p>
      </div>
      <Button data-replace aria-label={`Replace in ${place.title}: ${place.type}`} onClick={onReplace}>
        Replace
      </Button>
    </li>
  );
}

/** How much is shown on either side of what was found. */
const around = 60;

/** Leaves out what is far from anything that was found. */
function shorten({ text }: Piece, isFirst: boolean, isLast: boolean, read: (text: string) => string): string {
  const shown = [...read(text)];
  if (shown.length <= around * (isFirst || isLast ? 1 : 2) + 20) return shown.join("");
  const start = isFirst ? "" : shown.slice(0, around).join("");
  const end = isLast ? "" : shown.slice(-around).join("");
  return `${start}…${end}`;
}
