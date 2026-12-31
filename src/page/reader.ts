/** What a reader sees and does in an exported page. */

import type { Move, Now, PlayEvent, Values } from "../simulator/model";
import type { Picture, Scene, World } from "../story/model";
import { playerName, runs, valuesIn } from "../story/text";
import type { Play } from "./engine";
import type { Look } from "./look";

/** The parts of a story bundle that a reader gets to see. */
export interface Bundle {
  name: string;
  start?: string;
  playerName?: string;
  world: Partial<World>;
  scenes: (Scene & { id: string })[];
}

type Child = Node | string;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", ...children: Child[]) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

/** Something the author wrote, in whatever direction its language is read. */
function written(tag: "p" | "span" | "h2", className: string, text: string) {
  const element = make(tag, className, text);
  element.dir = "auto";
  return element;
}

/** Something from Continuit, which is in English whatever the story is in. */
function own<K extends "p" | "span" | "h2" | "label" | "button">(tag: K, className: string, text: string) {
  const element = make(tag, className, text);
  element.lang = "en";
  return element;
}

export function read(story: Bundle, play: Play, look: Look = {}) {
  const [title, back, again, cover, told, now] = ["title", "back", "again", "cover", "told", "now"].map(
    (id) => document.getElementById(id)!,
  );
  const scenes = new Map(story.scenes.map((scene) => [scene.id, scene]));
  const { npcs = [], areas = [] } = story.world;
  const place = `continuit:${story.start ?? ""}:${story.name}`;
  const usesName = story.scenes.some((scene) =>
    scene.blocks.some((block) => {
      if (block.type === "dialogue") return valuesIn(block.text).includes("player");
      if (block.type !== "choice") return false;
      const texts = [block.prompt ?? "", ...block.options.map((o) => o.text)];
      return texts.some((text) => valuesIn(text).includes("player"));
    }),
  );

  /** What the reader did, and what they are called. */
  let { moves, name } = kept();
  /** Whether the reader has yet to say what they are called. */
  let isNameless = usesName && name === null;
  let hasEnded = false;
  /** How many events are on the page already. */
  let shown = 0;

  // ---- The reader's place ----

  // Some browsers keep nothing for a file, and some fail when asked.
  function kept(): { moves: Move[]; name: string | null } {
    try {
      const { moves, name } = JSON.parse(localStorage.getItem(place) ?? "{}");
      return { moves: Array.isArray(moves) ? moves : [], name: typeof name === "string" ? name : null };
    } catch {
      return { moves: [], name: null };
    }
  }

  function keep() {
    try {
      localStorage.setItem(place, JSON.stringify({ moves, name }));
    } catch {
      // The story can be played without.
    }
  }

  // ---- What was told ----

  function show(picture: Picture | undefined): Child[] {
    const source = picture && look.pictures?.[picture.file];
    if (!source) return [];
    const image = make("img");
    image.alt = picture.description ?? "";
    // Until it is there it takes no room, and then pushes the rest down.
    image.onload = () => {
      if (image.isConnected && moves.length > 0) follow("instant");
    };
    image.src = source;
    return [image];
  }

  /** What a story says, with its values and styles. */
  function said(tag: "p" | "span", className: string, text: string, values: Values = {}) {
    const fill = (id: string) => (id === "player" ? name || playerName(story) : values[id]?.toString());
    const element = make(tag, className);
    element.dir = "auto";
    for (const { text: words, bold, italic } of runs(text, fill)) {
      const styled = italic ? make("em", "", words) : words;
      element.append(bold ? make("strong", "", styled) : styled);
    }
    return element;
  }

  function block(scene: string, id: string) {
    return scenes.get(scene)?.blocks.find((b) => b.id === id);
  }

  function tell(event: PlayEvent, before: PlayEvent | undefined): Child[] {
    switch (event.type) {
      case "scene": {
        // The names of other scenes are for the author, and could give things away.
        const isChosen = before?.type === "roaming";
        return [
          make("hr"),
          ...(isChosen ? [written("p", "picked", sceneName(event.scene))] : []),
          ...show(look.scenes?.[event.scene]),
        ];
      }
      case "line": {
        const line = block(event.scene, event.block);
        if (line?.type !== "dialogue") return [];
        const { speaker, emotion } = line;
        const text = said("p", speaker === "narrator" ? "line" : "line spoken", line.text, event.values);
        if (speaker === "narrator") return [text];
        const name =
          speaker === "player"
            ? own("span", "name", "You")
            : written("span", "name", npcs.find((n) => n.id === speaker.npc)?.name || "Someone");
        const who = make("p", "who", name);
        if (emotion) who.append(" ", written("span", "emotion", emotion));
        return [who, text];
      }
      case "picked": {
        const choice = block(event.scene, event.block);
        if (choice?.type !== "choice") return [];
        const option = choice.options.find((o) => o.id === event.option);
        return [
          ...(choice.prompt ? [said("p", "line", choice.prompt, event.values)] : []),
          said("p", "picked", option?.text || "…", event.values),
        ];
      }
      default:
        // What the story remembers is not for the reader.
        return [];
    }
  }

  const sceneName = (id: string) => scenes.get(id)?.name || "…";

  // ---- What the reader can do ----

  function button(move: Move, ...children: Child[]) {
    const element = make("button", "option", ...children);
    element.type = "button";
    element.onclick = () => go([...moves, move]);
    return element;
  }

  function ask(at: Now): Child[] {
    switch (at.type) {
      case "line": {
        const on = button({ type: "continue" }, "Continue");
        on.className = "continue";
        on.lang = "en";
        return [on];
      }
      case "choice": {
        const choice = block(at.scene, at.block);
        if (choice?.type !== "choice") return [];
        const options = choice.options.filter((o) => at.options.includes(o.id));
        return [
          ...(choice.prompt ? [said("p", "line", choice.prompt, at.values)] : []),
          ...options.map((o) =>
            button({ type: "pick", option: o.id }, said("span", "", o.text || "…", at.values)),
          ),
        ];
      }
      case "roaming":
        return [
          own("p", "aside", "Where to next?"),
          ...at.scenes.map((id) => {
            const area = areas.find((a) => a.id === scenes.get(id)?.area)?.name;
            return button(
              { type: "enter", scene: id },
              written("span", "", sceneName(id)),
              ...(area ? [written("span", "area", area)] : []),
            );
          }),
        ];
      case "ended":
        return [own("h2", "end", "The end")];
      default:
        return [
          own(
            "p",
            "aside",
            "The story cannot go on from here. That is a gap in the story, and not something you did wrong. You can go back and try another way.",
          ),
        ];
    }
  }

  /** Asks for the reader's name before the story begins. */
  function askName() {
    const input = make("input");
    input.id = "name";
    input.maxLength = 40;
    input.autocomplete = "off";
    input.dir = "auto";
    input.value = name ?? "";
    input.placeholder = playerName(story);
    const label = own("label", "aside", "What is your name?");
    label.htmlFor = "name";
    const begin = own("button", "continue", "Begin");
    const form = make("form", "", label, input, begin);
    form.onsubmit = (event) => {
      event.preventDefault();
      name = input.value.trim();
      isNameless = false;
      go([]);
    };
    told.replaceChildren();
    shown = 0;
    moves = [];
    back.hidden = again.hidden = true;
    now.replaceChildren(form);
    input.focus();
  }

  // ---- Playing ----

  function go(next: Move[], isFirst = false) {
    if (isNameless) return askName();
    const isOn = next.length > moves.length;
    const played = play(next);
    // The story may be a newer one, in which some of the moves are gone.
    moves = next.slice(0, played.moves);
    const { events, eventsLeftOut } = played;
    const total = eventsLeftOut + events.length;
    // Only what is new is added, so that it is all that a screen reader says.
    if (!isOn) {
      told.replaceChildren();
      shown = 0;
    }
    const from = Math.max(0, shown - eventsLeftOut);
    const added = events.slice(from).flatMap((event, i) => tell(event, events[from + i - 1]));
    told.append(...added);
    shown = total;

    hasEnded = played.now.type === "ended";
    now.replaceChildren(...ask(played.now));
    back.hidden = again.hidden = moves.length === 0;
    keep();

    // A choice is never made by pressing Enter once too often.
    const target = now.querySelector<HTMLElement>(".continue") ?? now;
    target.focus({ preventScroll: true });
    if (isFirst && moves.length === 0) return;
    const isStill = isFirst || matchMedia("(prefers-reduced-motion: reduce)").matches;
    follow(isStill ? "instant" : "smooth");
  }

  /** Keeps what the reader can do in view. */
  function follow(behavior: ScrollBehavior) {
    now.scrollIntoView({ block: "end", behavior });
  }

  title.textContent = story.name;
  cover.replaceChildren(...show(look.cover));
  back.onclick = () => go(moves.slice(0, -1));
  again.onclick = () => {
    if (hasEnded || confirm("Go back to the beginning of the story?")) {
      isNameless = usesName;
      go([]);
      scrollTo(0, 0);
    }
  };
  go(moves, true);
}
