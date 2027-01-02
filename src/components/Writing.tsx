import { useId, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { editor, useProject } from "../editor/editor";
import { kindOf } from "../story/create";
import { runs, valuesOf, withIds, withNames, type Fill } from "../story/text";
import { addWording } from "../wordings/add";
import { box, type Change } from "./fields";
import { Picker } from "./Picker";

type Element = HTMLInputElement | HTMLTextAreaElement;

const quietBox =
  "min-w-0 rounded-[3px] bg-transparent px-2 hover:bg-field focus:bg-paper " +
  "focus:outline-2 focus:-outline-offset-2 focus:outline-mark placeholder:text-muted";

interface Props {
  value: string;
  onChange: Change<string>;
  label: string;
  placeholder?: string;
  /** For a few words, such as an option. */
  oneLine?: boolean;
  /** Looks like text on a page until it is pointed at. */
  quiet?: boolean;
}

/** Edits a text that players read. It shows names where the story has IDs. */
export function Writing({ value, onChange, label, placeholder, oneLine, quiet }: Props) {
  const merge = useId();
  const world = useProject((p) => p.world);
  const element = useRef<Element>(null);
  /** Where to put the caret back when a name was not typed as it is shown. */
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caret.current !== null) element.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });

  const shared = {
    "data-writing": true,
    // A translation can be in a language that is read from the right.
    dir: "auto",
    "aria-label": label,
    placeholder,
    value: withNames(value, world),
    onChange: (event: { target: Element }) => {
      const typed = event.target.value;
      const next = withIds(typed, world);
      if (withNames(next, world) !== typed) caret.current = event.target.selectionStart;
      onChange(next, merge);
    },
    onKeyDown: (event: KeyboardEvent<Element>) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      const mark = { b: "**", i: "*" }[event.key.toLowerCase()];
      if (!mark) return;
      event.preventDefault();
      style(event.currentTarget, mark);
    },
  };
  const look = quiet ? quietBox : box;
  return oneLine ? (
    <input
      {...shared}
      ref={element as React.Ref<HTMLInputElement>}
      type="text"
      className={`${look} h-9 w-full`}
    />
  ) : (
    <textarea
      {...shared}
      ref={element as React.Ref<HTMLTextAreaElement>}
      // Where the field cannot grow with its text, this is about as high.
      rows={quiet ? value.split("\n").length + Math.floor(value.length / 70) : 2}
      className={`${look} field-sizing-content block ${quiet ? "min-h-9" : "min-h-15"} w-full resize-none py-1.5`}
    />
  );
}

/** Types over part of a field, as if the author did. */
function type(field: Element, text: string, start: number, end: number, select: [number, number]) {
  field.focus();
  field.setRangeText(text, start, end);
  field.setSelectionRange(...select);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Puts marks around what is selected, or takes them away. */
function style(field: Element, mark: string) {
  const text = field.value;
  let start = field.selectionStart ?? text.length;
  let end = field.selectionEnd ?? start;
  // A mark only counts when it touches a word.
  while (start < end && /\s/.test(text[start]!)) start++;
  while (start < end && /\s/.test(text[end - 1]!)) end--;
  const size = mark.length;
  const stars = (from: number, step: number) => {
    let count = 0;
    while (text[from + count * step] === "*") count++;
    return count;
  };
  // One star is italic, two are bold, and three are both.
  const around = Math.min(stars(start - 1, -1), stars(end, 1));
  const isOn = around === 3 || around === size;
  const inside = text.slice(start, end);
  if (isOn) type(field, inside, start - size, end + size, [start - size, end - size]);
  else type(field, mark + inside + mark, start, end, [start + size, end + size]);
}

const tool =
  "grid size-8 shrink-0 place-items-center rounded-[3px] text-muted hover:bg-field hover:text-ink";

/** Makes a wording of what is selected, and opens it to say when it is something else. */
function vary(field: Element) {
  const start = field.selectionStart ?? field.value.length;
  const text = field.value.slice(start, field.selectionEnd ?? start);
  // Spaces around a word stay in the line.
  const from = start + (text.length - text.trimStart().length);
  let id = "";
  editor.together(() => {
    editor.edit((p) => {
      id = addWording(p, withIds(text.trim(), p.world));
    });
    type(field, `{${id}}`, from, from + text.trim().length, [from, from]);
  });
  editor.select({ kind: "wordings", id });
}

/** Styles and values for the field that was last written in. Wordings cannot have others in them. */
export function WritingTools({ field, inWording = false }: { field: Element; inWording?: boolean }) {
  const project = useProject((p) => p);
  const names: Record<string, string> = { player: "The player’s name", day: "The day" };
  const values = valuesOf(project)
    .filter(({ id }) => !inWording || kindOf(id) !== "wordings")
    .map(({ id, label }) => ({ id, name: names[id] ?? label }));
  // The field keeps the focus, and what is selected in it.
  const keep = (event: { preventDefault: () => void }) => event.preventDefault();
  return (
    <div role="group" aria-label="Writing" className="flex items-center gap-1">
      <button type="button" className={`${tool} font-bold`} aria-label="Bold" title="Bold (Ctrl+B)" onMouseDown={keep} onClick={() => style(field, "**")}>
        B
      </button>
      <button type="button" className={`${tool} font-serif italic`} aria-label="Italic" title="Italic (Ctrl+I)" onMouseDown={keep} onClick={() => style(field, "*")}>
        I
      </button>
      {!inWording && (
        <button type="button" className="h-8 shrink-0 rounded-[3px] px-2 text-muted hover:bg-field hover:text-ink" title="Let the selected words depend on what happened" onMouseDown={keep} onClick={() => vary(field)}>
          Vary
        </button>
      )}
      <div className="w-44" title="Shows the player what they have, or what they are called">
        <Picker
          label="Insert a value"
          value=""
          otherwise="Insert a value…"
          unfinished={false}
          options={values}
          onChange={(id) => {
            const start = field.selectionStart ?? field.value.length;
            const text = withNames(`{${id}}`, project.world);
            const at = start + text.length;
            type(field, text, start, field.selectionEnd ?? start, [at, at]);
          }}
        />
      </div>
    </div>
  );
}

/** A text as players get to see it. */
export function Said({ text, fill, words }: { text: string; fill: Fill; words?: Fill }) {
  return runs(text, fill, words).map(({ text, bold, italic }, index) => {
    const styled = italic ? <em key={index}>{text}</em> : text;
    return bold ? <strong key={index}>{styled}</strong> : styled;
  });
}
