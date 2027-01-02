/** Places in the story that the reader saved, to go back to. */

import type { Move } from "../simulator/model";
import type { PageWord } from "./words";

export interface Place {
  moves: Move[];
  /** What the reader was called, and what the words that vary at random depended on. */
  name: string | null;
  seed?: number;
  /** What was said there, to know it by. */
  about: string;
  /** When it was saved, in milliseconds. */
  at: number;
}

interface Needs {
  /** What the browser keeps them under. */
  place: string;
  own: <K extends "p" | "h2" | "button">(tag: K, className: string, name: PageWord) => HTMLElementTagNameMap[K];
  word: (name: PageWord) => string;
  language: () => string;
  /** Where the reader is now, unless the story has yet to begin. */
  here: () => Omit<Place, "at"> | undefined;
  /** Whether something is lost by leaving. */
  isUnderWay: () => boolean;
  /** Whether the moves that led there can be read. */
  canGo: (to: Place) => boolean;
  go: (to: Place) => void;
  /** Called when there may be none left, or a first one. */
  onChange: () => void;
}

export function savedPlaces({ place, own, word, language, here, isUnderWay, canGo, go, onChange }: Needs) {
  const key = `${place}:places`;
  let places = kept();
  let isKept = true;

  function kept(): Place[] {
    try {
      const found = JSON.parse(localStorage.getItem(key) ?? "[]");
      return Array.isArray(found) ? found.filter((one) => Array.isArray(one?.moves)) : [];
    } catch {
      return [];
    }
  }

  function change(next: Place[]) {
    places = next;
    try {
      localStorage.setItem(key, JSON.stringify(places));
      isKept = true;
    } catch {
      isKept = false;
    }
    onChange();
  }

  /** Whether the reader can come back to where they are now. */
  function isSaved(now: Omit<Place, "at">) {
    const told = ({ moves, name, seed }: Omit<Place, "at">) => JSON.stringify([moves, name, seed]);
    return places.some((one) => told(one) === told(now));
  }

  function when(at: number): string {
    try {
      return new Date(at).toLocaleString(language(), { dateStyle: "medium", timeStyle: "short" });
    } catch {
      return "";
    }
  }

  function open() {
    const dialog = document.createElement("dialog");
    const press = (name: PageWord, className: string, action: () => void) => {
      const button = own("button", className, name);
      button.type = "button";
      button.onclick = action;
      return button;
    };

    function show() {
      const now = here();
      const save = press("savePlace", "continue", () => {
        // The newest is the most likely to be needed.
        change([{ ...now!, at: Date.now() }, ...places]);
        show();
      });
      const list = document.createElement("ul");
      list.append(
        ...places.map((one, i) => {
          const item = document.createElement("li");
          const about = document.createElement("p");
          about.dir = "auto";
          about.id = `place-${i}`;
          about.textContent = one.about || "…";
          const time = document.createElement("p");
          time.className = "seen";
          time.textContent = when(one.at);
          const to = press("goThere", "small", () => {
            const now = here();
            if (now && isUnderWay() && !isSaved(now) && !confirm(word("leaveHere"))) return;
            dialog.close();
            go(one);
          });
          const remove = press("removePlace", "small", () => {
            change(places.filter((other) => other !== one));
            show();
          });
          for (const button of [to, remove]) button.setAttribute("aria-describedby", about.id);
          item.append(about, time, ...(canGo(one) ? [to] : []), remove);
          return item;
        }),
      );
      dialog.replaceChildren(
        own("h2", "", "places"),
        ...(now && !isSaved(now) ? [save] : []),
        places.length > 0 ? list : own("p", "aside", "noPlaces"),
        ...(isKept ? [] : [own("p", "aside", "placesLost")]),
        press("close", "small", () => dialog.close()),
      );
      if (dialog.open) dialog.querySelector("button")?.focus();
    }

    show();
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }

  return { open, isEmpty: () => places.length === 0 };
}
