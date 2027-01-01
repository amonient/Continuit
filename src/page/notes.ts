/** What a reader writes to the author. It stays in the browser until they send it. */

import { pathOf, type PathStep } from "../readers/path";
import type { Move } from "../simulator/model";
import { newId } from "../story/create";
import type { PageWord } from "./words";

interface Note {
  id: string;
  scene: string;
  block?: string;
  text: string;
  /** What the author wrote there. */
  about?: string;
  /** The translation that was on the page. */
  language?: string;
  path: PathStep[];
  /** What was on the page, to show it with the note. It is not sent. */
  seen?: string;
}

/** What a note is about. */
export interface Spot {
  scene: string;
  block?: string;
  about?: string;
  seen?: string;
  /** What the reader did to get there. */
  moves: Move[];
}

interface Around {
  /** Where the browser keeps things for this story. */
  place: string;
  story: { name: string; start?: string };
  word: (name: PageWord) => string;
  own: (tag: "p" | "h2" | "label" | "button", className: string, name: PageWord) => HTMLElement;
  /** Nothing when it is the author's own language. */
  translation: () => string | undefined;
}

/** The version of the file with notes. docs/story-format.md says what is in it. */
const version = 1;

export type Slot = HTMLElement & { write: () => void; rest: () => void; spot: Spot };

export function notebook({ place, story, word, own, translation }: Around) {
  const open = document.getElementById("notes") as HTMLButtonElement;
  const key = `${place}:notes`;
  let notes: Note[] = [];
  let reader = "";
  let isKept = true;
  let isSent = true;
  let leaver: { button: HTMLButtonElement; spot: Spot } | undefined;
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? "{}");
    if (Array.isArray(kept.notes)) notes = kept.notes;
    if (typeof kept.reader === "string") reader = kept.reader;
  } catch {
    // There is nothing from before.
  }

  function keep() {
    try {
      localStorage.setItem(key, JSON.stringify({ reader, notes }));
      isKept = true;
    } catch {
      isKept = false;
    }
    isSent = false;
    label();
  }

  // Some browsers keep nothing for a file, and then closing it loses the notes.
  addEventListener("beforeunload", (event) => {
    if (!isKept && !isSent && notes.length > 0) event.preventDefault();
  });

  function label() {
    open.hidden = notes.length === 0;
    open.textContent = `${word("notes")} (${notes.length})`;
  }

  const at = (spot: Pick<Spot, "scene" | "block">) =>
    notes.find((note) => note.scene === spot.scene && note.block === spot.block);

  function remove(note: Note | undefined) {
    if (!note) return;
    notes = notes.filter((other) => other !== note);
    keep();
  }

  function press(name: PageWord, className: string, onPress: () => void) {
    const button = own("button", className, name) as HTMLButtonElement;
    button.type = "button";
    button.onclick = onPress;
    return button;
  }

  /** Room for a note under what it is about. */
  function slot(spot: Spot): Slot {
    const element = document.createElement("div");
    element.className = "noting";
    // Only what the story says is read out as it goes on.
    element.ariaLive = "off";

    function rest() {
      element.classList.remove("open");
      const note = at(spot);
      if (leaver) leaver.button.textContent = word(at(leaver.spot) ? "changeNote" : "note");
      if (note) {
        const text = document.createElement("button");
        text.type = "button";
        text.className = "note";
        text.textContent = note.text;
        text.title = word("changeNote");
        text.dir = "auto";
        text.onclick = write;
        element.replaceChildren(text);
      } else {
        const pen = document.createElement("button");
        pen.type = "button";
        pen.className = "pen";
        pen.textContent = "✎";
        pen.title = pen.ariaLabel = word("note");
        // With the keyboard, the button at the end does the same.
        pen.tabIndex = -1;
        pen.onclick = write;
        element.replaceChildren(pen);
      }
    }

    function write() {
      const input = document.createElement("textarea");
      input.id = "writing";
      input.rows = 3;
      input.maxLength = 5000;
      input.dir = "auto";
      let note = at(spot);
      input.value = note?.text ?? "";
      // Kept as it is typed, so that going on with the story loses nothing.
      input.oninput = () => {
        const text = input.value.trim();
        if (!text) {
          remove(note);
          note = undefined;
          return;
        }
        if (!note) {
          const { moves, scene, block, about, seen } = spot;
          const language = translation();
          note = { id: newId("notes"), scene, block, about, seen, language, path: pathOf(moves), text };
          notes = [...notes, note];
        }
        note.text = text;
        keep();
      };
      const label = own("label", "aside", "yourNote") as HTMLLabelElement;
      label.htmlFor = "writing";
      const close = () => {
        rest();
        const next = document.querySelector<HTMLElement>("#now > .continue, #now > .leave");
        next?.focus({ preventScroll: true });
      };
      const buttons = document.createElement("p");
      buttons.append(
        press("noteDone", "small", close),
        press("removeNote", "small", () => {
          remove(note);
          close();
        }),
      );
      // There is one place to write in at a time.
      document.querySelector<HTMLElement & { rest?: () => void }>(".noting.open")?.rest?.();
      element.classList.add("open");
      element.replaceChildren(label, input, own("p", "aside hint", "noteHint"), buttons);
      input.focus();
      element.scrollIntoView?.({ block: "nearest" });
    }

    rest();
    return Object.assign(element, { write, rest, spot });
  }

  /** The button that is always there, for what the reader is looking at. */
  function leave({ write, spot }: Slot) {
    const button = press(at(spot) ? "changeNote" : "note", "leave", write);
    leaver = { button, spot };
    return button;
  }

  // ---- Sending ----

  function save() {
    const sent = {
      about: "Notes on a story made with Continuit. Its author can load this file under Notes from readers.",
      continuitNotes: version,
      story: story.name,
      start: story.start,
      reader: reader || undefined,
      notes: notes.map(({ seen: _, ...note }) => note),
    };
    const file = new Blob([JSON.stringify(sent, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    const name = [story.name, reader].map((part) => part.replace(/[<>:"/\\|?*\p{Cc}]/gu, "").trim());
    link.download = `Notes on ${name.filter(Boolean).join(" from ") || "the story"}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    isSent = true;
  }

  function send() {
    const dialog = document.createElement("dialog");
    const input = document.createElement("input");
    input.id = "reader";
    input.maxLength = 60;
    input.autocomplete = "off";
    input.dir = "auto";
    input.value = reader;
    input.oninput = () => {
      reader = input.value.trim();
      keep();
    };
    const label = own("label", "aside", "notesName") as HTMLLabelElement;
    label.htmlFor = "reader";
    const list = document.createElement("ul");
    const show = () =>
      list.replaceChildren(
        ...notes.map((note) => {
          const item = document.createElement("li");
          const seen = document.createElement("p");
          seen.className = "seen";
          seen.textContent = note.seen ?? "";
          const text = document.createElement("p");
          text.textContent = note.text;
          seen.dir = text.dir = "auto";
          const gone = press("removeNote", "small", () => {
            remove(note);
            if (notes.length === 0) dialog.close();
            else show();
          });
          item.append(...(note.seen ? [seen] : []), text, gone);
          return item;
        }),
      );
    show();
    const said = own("p", "aside", "notesSaved");
    said.hidden = true;
    const status = document.createElement("div");
    status.role = "status";
    status.append(said);
    const buttons = document.createElement("p");
    buttons.append(
      press("saveNotes", "continue", () => {
        save();
        said.hidden = false;
      }),
      press("close", "small", () => dialog.close()),
    );
    dialog.append(own("h2", "", "notes"), own("p", "aside", "notesHow"), label, input, list, buttons, status);
    dialog.onclose = () => {
      dialog.remove();
      // What was removed here goes from the page too.
      for (const each of document.querySelectorAll<HTMLElement & { rest?: () => void }>(".noting")) each.rest?.();
    };
    document.body.append(dialog);
    dialog.showModal();
  }
  open.onclick = send;

  /** Reminds the reader at the end that nobody has seen the notes yet. */
  const ending = () => (notes.length > 0 ? [own("p", "aside", "notesHow"), press("sendNotes", "continue", send)] : []);

  return { slot, leave, ending, label };
}
