/** What a reader sees and does in an exported page. */

import type { Fact, Move, Now, Played, PlayEvent, Values } from "../simulator/model";
import { newSeed, roll } from "../story/chance";
import { answered } from "../story/answers";
import { limitOf } from "../story/limits";
import type { ChoiceBlock, Music, Picture, Scene, World } from "../story/model";
import { filling, plain, runs, valuesIn, wordsOf } from "../story/text";
import { countDown } from "./clock";
import type { Play } from "./engine";
import { moodOf, type Look } from "./look";
import { notebook, type Slot, type Spot } from "./notes";
import { savedPlaces } from "./places";
import { soundsOf } from "./sounds";
import { showStatus } from "./status";
import { endingWords, limitWords, noteWords, pageWords, soundWords, statusWords, typingWords, type PageWord } from "./words";

/** The parts of a story bundle that a reader gets to see. */
export interface Bundle {
  name: string;
  start?: string;
  playerName?: string;
  language?: string;
  world: Partial<World>;
  scenes: (Scene & { id: string })[];
  /** Each text by its key, by language. */
  translations?: Record<string, Record<string, string>>;
}

type Child = Node | string;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", ...children: Child[]) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

/** Languages that are read from the right. */
const fromRight = /^(ar|ckb|dv|fa|he|ps|sd|ug|ur|yi)(-|$)/;

/** What a language is called by those who speak it. */
function nameOf(language: string): string {
  try {
    return new Intl.DisplayNames([language], { type: "language" }).of(language) ?? language;
  } catch {
    return language;
  }
}

/** The first language of the reader that there is, such as `fr` for `fr-CA`. */
function preferred(languages: string[]): string {
  const base = (language: string) => language.split("-")[0];
  for (const wanted of navigator.languages ?? []) {
    const found = languages.find((each) => each === wanted) ?? languages.find((each) => base(each) === base(wanted));
    if (found) return found;
  }
  return languages[0]!;
}

/** How often chance can decide in a row, for stories where it never ends. */
const mostRolls = 1000;

/** What takes the reader, or chance, to get past. */
const isStop = ({ type }: PlayEvent) => ["line", "picked", "chanced", "roaming"].includes(type);

/** Whether it was the reader who did something, and not chance. */
const isReaders = (move: Move) => move.type !== "chance";

export function read(story: Bundle, playWith: Play, look: Look = {}) {
  const [title, back, again, places, status, sound, limits, cover, told, now] = [
    "title",
    "back",
    "again",
    "places",
    "status",
    "sound",
    "limits",
    "cover",
    "told",
    "now",
  ].map((id) => document.getElementById(id)!);
  const picker = document.getElementById("language") as HTMLSelectElement;
  const scenes = new Map(story.scenes.map((scene) => [scene.id, scene]));
  const { npcs = [], areas = [], wordings = [], answers = [] } = story.world;
  const place = `continuit:${story.start ?? ""}:${story.name}`;
  const hasName = (text = "") => valuesIn(text).includes("player");
  const showsName =
    story.scenes.some((scene) =>
      scene.blocks.some((block) => {
        if (block.type === "dialogue") return hasName(block.text);
        return block.type === "choice" && (hasName(block.prompt) || block.options.some((o) => hasName(o.text)));
      }),
    ) ||
    wordings.some(({ text, cases = [] }) => hasName(text) || cases.some((one) => hasName(one.text)));

  const hasLimits = story.scenes.some(({ blocks }) => blocks.some((b) => b.type === "choice" && limitOf(b)));
  const endings = story.scenes.filter(({ next }) => next === "ending").map(({ id }) => id);
  const isRandom = wordings.some(({ varies }) => varies === "random");

  /** What the reader did, what they are called, and the language they picked. */
  let { moves, name, picked, isQuiet, isUnhurried, seed, found } = kept();
  const play = (moves: Move[]) => playWith(moves, seed);
  /** What the story is written in. The others are translations of it. */
  const languages = [story.language ?? "en", ...Object.keys(story.translations ?? {})];
  /** Nothing when the author never said. */
  const original = story.language ?? (languages.length > 1 ? "en" : undefined);
  let language = languages.find((each) => each === picked) ?? preferred(languages);
  /** In the language it is read in. A translation can use the name where the author did not. */
  const usesName = () => showsName || Object.values(story.translations?.[language] ?? {}).some(hasName);
  const sounds = Object.keys(look.sounds ?? {}).length > 0 ? soundsOf(look.sounds!) : undefined;
  /**
   * Whether the reader has yet to begin, by saying what they are called. They
   * also have to do something before a browser lets the first line be heard.
   */
  let isReadable = canPlay(moves, seed);
  // The story can always be played from the beginning.
  if (!isReadable) moves = [];
  let isToBegin = needsName() || (sounds !== undefined && moves.length === 0);
  let hasEnded = false;
  /** What is not as it was when the story began. */
  let facts: Fact[] = [];
  /** Stops the time that is running out. */
  let stopClock = () => {};
  /** How many events are on the page already. */
  let shown = 0;

  /** Not once they are on their way, as they would have to start again. */
  function needsName(): boolean {
    return name === null && !moves.some(isReaders) && usesName();
  }

  // ---- The reader's place ----

  // Some browsers keep nothing for a file, and some fail when asked.
  function kept(): { moves: Move[]; name: string | null; picked?: string; isQuiet: boolean; isUnhurried: boolean; seed?: number; found: string[] } {
    try {
      const { moves, name, language, isQuiet, isUnhurried, seed, found } = JSON.parse(localStorage.getItem(place) ?? "{}");
      return {
        moves: Array.isArray(moves) ? moves : [],
        name: typeof name === "string" ? name : null,
        picked: language,
        isQuiet: isQuiet === true,
        isUnhurried: isUnhurried === true,
        seed: Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32 ? seed : undefined,
        found: Array.isArray(found) ? found : [],
      };
    } catch {
      return { moves: [], name: null, isQuiet: false, isUnhurried: false, found: [] };
    }
  }

  /** Not when they are damaged, or from a newer page than this. */
  function canPlay(moves: Move[], seed?: number): boolean {
    try {
      playWith(moves, seed);
      return true;
    } catch {
      return false;
    }
  }

  function keep() {
    // A newer page can still read it, so it stays until there is something to put in its place.
    if (!isReadable && !moves.some(isReaders)) return;
    isReadable = true;
    try {
      const kept = {
        moves,
        name: isToBegin && usesName() ? null : name,
        language: picked,
        isQuiet: isQuiet || undefined,
        isUnhurried: isUnhurried || undefined,
        seed,
        found: found.length > 0 ? found : undefined,
      };
      localStorage.setItem(place, JSON.stringify(kept));
    } catch {
      // The story can be played without.
    }
  }

  // ---- Languages ----

  const translated = (key: string) => story.translations?.[language]?.[key];

  /** Something the author wrote, in whatever direction its language is read. */
  function written(tag: "p" | "span", className: string, key: string, text: string) {
    const element = make(tag, className, translated(key) || text);
    element.dir = "auto";
    speak(element, key, original);
    return element;
  }

  const word = (name: PageWord) => translated(`page:${name}`) || { ...pageWords, ...noteWords, ...statusWords, ...endingWords, ...soundWords, ...limitWords, ...typingWords }[name];

  /** Something from Continuit, which is in English until it is translated. */
  function own<K extends "p" | "span" | "h2" | "label" | "button">(tag: K, className: string, name: PageWord) {
    const element = make(tag, className, word(name));
    speak(element, `page:${name}`, "en");
    return element;
  }

  /** Tells screen readers about what is not in the language of the rest. */
  function speak(element: HTMLElement, key: string, otherwise: string | undefined) {
    const spoken = translated(key) ? language : otherwise;
    if (spoken) element.lang = spoken;
  }

  /** Puts everything that does not change as the story goes on in the language. */
  function label() {
    if (original) {
      document.documentElement.lang = language;
      document.documentElement.dir = fromRight.test(language) ? "rtl" : "ltr";
    }
    document.title = title.textContent = translated("name") || story.name;
    speak(title, "name", original);
    for (const [button, name] of [[back, "back"], [again, "again"], [places, "places"], [status, "status"]] as const) {
      button.textContent = word(name);
      speak(button, `page:${name}`, "en");
    }
    labelSound();
    labelLimits();
    notes?.label();
    picker.ariaLabel = word("language");
    cover.replaceChildren(...show(look.cover, "cover"));
  }

  // ---- Sound ----

  /** What is playing by now, after this many of the events so far. */
  let music: Music | undefined;
  let heard = 0;
  /** What was playing in each scene, for when play comes back to it. */
  const musicIn = new Map<string, Music | undefined>();

  function hear(moves: Move[], { events, eventsLeftOut }: Played) {
    // What is playing can be from long before the events that there still are.
    if (eventsLeftOut > heard && moves.length > 0) {
      const fewer = moves.slice(0, -100);
      hear(fewer, play(fewer));
    }
    for (const event of events.slice(Math.max(0, heard - eventsLeftOut))) {
      if (event.type === "scene") {
        music = look.music?.[event.scene] ?? music;
        musicIn.set(event.scene, music);
      } else if (event.type === "back") {
        music = musicIn.get(event.scene);
      }
    }
    heard = eventsLeftOut + events.length;
  }

  function forget() {
    music = undefined;
    heard = 0;
    musicIn.clear();
  }

  function labelSound() {
    const name = isQuiet ? "soundOn" : "soundOff";
    sound.textContent = word(name);
    speak(sound, `page:${name}`, "en");
  }

  // ---- Time limits ----

  function labelLimits() {
    const name = isUnhurried ? "limitsOn" : "limitsOff";
    limits.textContent = word(name);
    speak(limits, `page:${name}`, "en");
  }

  /** Shows how long there is for a choice, and picks for the reader after that. */
  function hurry(choice: ChoiceBlock, offered: string[]): Child[] {
    const limit = limitOf(choice, offered);
    if (!limit || isUnhurried) return [];
    const count = make("span", "", String(limit.seconds));
    const bar = make("div", "left");
    const element = make("div", "limit", own("span", "", "timeLeft"), " ", count, bar);
    element.role = "timer";
    stopClock = countDown(
      limit.seconds,
      // Nobody has to choose while they write a note, or look at another page.
      () => document.hidden || document.querySelector(".noting.open, dialog[open]") !== null,
      (left) => {
        const shown = String(Math.ceil(left));
        if (count.textContent !== shown) count.textContent = shown;
        bar.style.transform = `scaleX(${left / limit.seconds})`;
      },
      () => go([...moves, { type: "pick", option: limit.option.id }]),
    );
    return [element];
  }

  // ---- Saved places ----

  const saved = savedPlaces({
    place,
    own,
    word,
    language: () => language,
    here() {
      if (isToBegin || !moves.some(isReaders)) return undefined;
      // What the reader is asked now says more than what was said last.
      const lines = document.querySelectorAll<HTMLElement>("#told .line, #now .line");
      const said = [...lines].at(-1)?.textContent ?? "";
      return { moves, name, seed, about: said.length > 120 ? `${said.slice(0, 119).trimEnd()}…` : said };
    },
    isUnderWay: () => !hasEnded,
    canGo: ({ moves, seed }) => canPlay(moves, seed),
    go(to) {
      stopClock();
      ({ name, seed } = to);
      moves = to.moves;
      isToBegin = false;
      go(moves, true);
    },
    onChange: offerPlaces,
  });

  function offerPlaces() {
    places.hidden = saved.isEmpty() && (isToBegin || !moves.some(isReaders));
  }

  // ---- Notes for the author ----

  const notes = look.notes
    ? notebook({
        place,
        story,
        word,
        own,
        translation: () => (language === languages[0] ? undefined : language),
      })
    : undefined;
  /** Where the note on what the reader is looking at goes. */
  let last: Slot | undefined;

  function noting(scene: string, id: string | undefined, before: number, shown?: HTMLElement): Child[] {
    if (!notes) return [];
    const about = id ? block(scene, id) : undefined;
    const spot: Spot = { scene, block: id, moves: moves.slice(0, before) };
    if (about?.type === "dialogue") spot.about = about.text;
    if (about?.type === "choice") spot.about = about.prompt || undefined;
    spot.seen = shown?.textContent || undefined;
    const slot = notes.slot(spot);
    last = slot;
    return [slot];
  }

  // ---- What was told ----

  function show(picture: Picture | undefined, of: string): Child[] {
    const source = picture && look.pictures?.[picture.file];
    if (!source) return [];
    const image = make("img");
    image.alt = translated(`picture:${of}`) || (picture.description ?? "");
    // Until it is there it takes no room, and then pushes the rest down.
    image.onload = () => {
      if (image.isConnected && moves.length > 0) follow("instant");
    };
    image.src = source;
    return [image];
  }

  function faceOf(npc: string, emotion?: string): HTMLImageElement | undefined {
    const picture = look.portraits?.[npc];
    const file = moodOf(look.moods?.[npc], emotion)?.file ?? picture?.file;
    const source = file && look.pictures?.[file];
    if (!source) return undefined;
    const image = make("img", "portrait");
    // Their name is right beside it, so it can do without words.
    image.alt = translated(`picture:${npc}`) || (picture?.description ?? "");
    image.src = source;
    return image;
  }

  const fillFor = (values?: Values) => filling(values, name || usualName(), answers, translated);

  /** What a story says, with its values and styles. */
  function said(tag: "p" | "span", className: string, key: string, text: string, values: Values = {}) {
    const fill = fillFor(values);
    const element = make(tag, className);
    element.dir = "auto";
    speak(element, key, original);
    for (const { text: words, bold, italic } of runs(translated(key) || text, fill, wordsOf(wordings, values, translated))) {
      const styled = italic ? make("em", "", words) : words;
      element.append(bold ? make("strong", "", styled) : styled);
    }
    return element;
  }

  /** What the reader is called until they say. */
  const usualName = () => translated("playerName") || story.playerName || word("player");

  function block(scene: string, id: string) {
    return scenes.get(scene)?.blocks.find((b) => b.id === id);
  }

  function tell(event: PlayEvent, before: PlayEvent | undefined, moved: number): Child[] {
    switch (event.type) {
      case "scene": {
        // The names of other scenes are for the author, and could give things away.
        const isChosen = before?.type === "roaming";
        return [
          make("hr"),
          ...(isChosen ? [written("p", "picked", event.scene, sceneName(event.scene))] : []),
          ...show(look.scenes?.[event.scene], event.scene),
        ];
      }
      case "back":
        return [make("hr")];
      case "line": {
        const line = block(event.scene, event.block);
        if (line?.type !== "dialogue") return [];
        const { speaker, emotion } = line;
        const text = said("p", speaker === "narrator" ? "line" : "line spoken", line.id, line.text, event.values);
        const room = noting(event.scene, line.id, moved, text);
        if (speaker === "narrator") return [text, ...room];
        const npc = speaker !== "player" && npcs.find((n) => n.id === speaker.npc);
        const name =
          npc && npc.name
            ? written("span", "name", npc.id, npc.name)
            : own("span", "name", speaker === "player" ? "you" : "someone");
        const who = make("p", "who", name);
        if (emotion) who.append(" ", written("span", "emotion", `emotion:${emotion}`, emotion));
        const portrait = npc && faceOf(npc.id, emotion);
        return portrait ? [make("div", "talk", portrait, make("div", "", who, text, ...room))] : [who, text, ...room];
      }
      case "picked": {
        const choice = block(event.scene, event.block);
        if (choice?.type !== "choice") return [];
        const option = choice.options.find((o) => o.id === event.option);
        const prompt = choice.prompt && said("p", "line", choice.id, choice.prompt, event.values);
        // What would have been right is not given away.
        const picked = choice.typed
          ? make("p", "picked", event.typed ?? "…")
          : said("p", "picked", event.option, option?.text || "…", event.values);
        if (choice.typed) picked.dir = "auto";
        return [...(prompt ? [prompt] : []), picked, ...noting(event.scene, choice.id, moved, prompt || picked)];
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
        const on = button({ type: "continue" }, word("continue"));
        on.className = "continue";
        speak(on, "page:continue", "en");
        return [on];
      }
      case "choice": {
        const choice = block(at.scene, at.block);
        if (choice?.type !== "choice") return [];
        const options = choice.options.filter((o) => at.options.includes(o.id));
        const prompt = choice.prompt && said("p", "line", choice.id, choice.prompt, at.values);
        return [
          ...(prompt ? [prompt] : []),
          ...hurry(choice, at.options),
          ...(choice.typed
            ? [askFor(choice, at)]
            : options.map((o) =>
                button({ type: "pick", option: o.id }, said("span", "", o.id, o.text || "…", at.values)),
              )),
          ...noting(at.scene, choice.id, moves.length, prompt || undefined),
        ];
      }
      case "roaming":
        return [
          own("p", "aside", "where"),
          ...at.scenes.map((id) => {
            const area = areas.find((a) => a.id === scenes.get(id)?.area);
            return button(
              { type: "enter", scene: id },
              written("span", "", id, sceneName(id)),
              ...(area?.name ? [written("span", "area", area.id, area.name)] : []),
            );
          }),
        ];
      case "ended":
        return [own("h2", "end", "end"), ...countEndings(), ...(notes?.ending() ?? []), ...noting(at.scene, undefined, moves.length)];
      default:
        return [
          own("p", "aside", "stuck"),
          ...("scene" in at ? noting(at.scene, "block" in at ? at.block : undefined, moves.length) : []),
        ];
    }
  }

  /** What there is left to find, across every time the story was played. */
  function countEndings(): Child[] {
    if (!look.endings || endings.length < 2) return [];
    // The story may be a newer one, in which some of them are gone.
    const count = endings.filter((id) => found.includes(id)).length;
    const said = make("p", "aside endings", own("span", "", "endingsFound"), `: ${count} / ${endings.length}`);
    return [said, ...(count === endings.length ? [own("p", "aside endings", "allFound")] : [])];
  }

  /** Room for an answer, which the reader is asked for until it leads somewhere. */
  function askFor(choice: ChoiceBlock, at: Now & { type: "choice" }): HTMLElement {
    const input = make("input");
    input.id = "answer";
    input.maxLength = 200;
    input.autocomplete = "off";
    input.dir = "auto";
    const label = own("label", "aside", "yourAnswer");
    label.htmlFor = "answer";
    const wrong = make("p", "aside");
    wrong.role = "status";
    const form = make("form", "", label, input, own("button", "continue", "giveAnswer"), wrong);
    form.onsubmit = (event) => {
      event.preventDefault();
      const typed = input.value.trim();
      const { values } = at;
      const say = ({ id, text }: { id: string; text: string }) =>
        plain(translated(id) || text, fillFor(values), wordsOf(wordings, values, translated));
      const option = answered(choice, at.options, typed, say);
      if (option) {
        go([...moves, { type: "pick", option: option.id, typed }]);
        return;
      }
      if (typed) wrong.replaceChildren(own("span", "", "wrongAnswer"));
      input.select();
      input.focus();
    };
    input.oninput = () => wrong.replaceChildren();
    return form;
  }

  /** Waits for the reader before the story begins, and asks for their name. */
  function askToBegin() {
    sounds?.music(undefined);
    sounds?.once(undefined);
    const input = make("input");
    input.id = "name";
    input.maxLength = 40;
    input.autocomplete = "off";
    input.dir = "auto";
    input.value = name ?? "";
    input.placeholder = usualName();
    const label = own("label", "aside", "name");
    label.htmlFor = "name";
    const begin = own("button", "continue", "begin");
    const form = make("form", "", ...(usesName() ? [label, input] : []), begin);
    form.onsubmit = (event) => {
      event.preventDefault();
      if (usesName()) name = input.value.trim();
      isToBegin = false;
      go([]);
    };
    told.replaceChildren();
    shown = 0;
    moves = [];
    back.hidden = again.hidden = status.hidden = true;
    offerPlaces();
    now.replaceChildren(form);
    (usesName() ? input : begin).focus({ preventScroll: true });
  }

  // ---- Playing ----

  function go(next: Move[], isFirst = false) {
    stopClock();
    if (isToBegin) return askToBegin();
    const isOn = next.length > moves.length;
    // Each new game has other words where those vary at random.
    if (isRandom && (seed === undefined || (next.length === 0 && !isFirst))) seed = newSeed();
    let played = play(next);
    // The story may be a newer one, in which some of the moves are gone.
    moves = next.slice(0, played.moves);
    for (let rolls = 0; played.now.type === "chance" && rolls < mostRolls; rolls++) {
      const chance = block(played.now.scene, played.now.block);
      const outcome = chance?.type === "chance" && roll(chance.outcomes);
      if (!outcome) break;
      moves = [...moves, { type: "chance", outcome: outcome.id }];
      played = play(moves);
    }
    if (sounds) {
      if (!isOn) forget();
      hear(moves, played);
      sounds.music(typeof music === "object" ? music.file : undefined);
      const line = !isFirst && played.now.type === "line" && look.lines?.[played.now.block];
      sounds.once(line || undefined);
    }
    const { events, eventsLeftOut } = played;
    const total = eventsLeftOut + events.length;
    // Only what is new is added, so that it is all that a screen reader says.
    if (!isOn) {
      told.replaceChildren();
      shown = 0;
    }
    const from = Math.max(0, shown - eventsLeftOut);
    const isWaiting = ["line", "roaming"].includes(played.now.type);
    // How many moves were made before each event, counted back from now when the beginning is left out.
    let moved = eventsLeftOut === 0 ? 0 : moves.length + Number(isWaiting) - events.filter(isStop).length;
    const added = events.flatMap((event, i) => {
      const before = moved;
      if (isStop(event)) moved++;
      return i < from ? [] : tell(event, events[i - 1], before);
    });
    told.append(...added);
    shown = total;

    hasEnded = played.now.type === "ended";
    if (played.now.type === "ended" && !found.includes(played.now.scene)) found = [...found, played.now.scene];
    facts = played.facts;
    status.hidden = !look.status;
    now.replaceChildren(...ask(played.now));
    if (notes && last && played.now.type !== "roaming") now.append(notes.leave(last));
    const hasActed = moves.some(isReaders);
    back.hidden = again.hidden = !hasActed;
    offerPlaces();
    keep();

    // A choice is never made by pressing Enter once too often.
    const target = now.querySelector<HTMLElement>("#answer, #now > .continue") ?? now;
    target.focus({ preventScroll: true });
    if (isFirst && !hasActed) return;
    const isStill = isFirst || matchMedia("(prefers-reduced-motion: reduce)").matches;
    follow(isStill ? "instant" : "smooth");
  }

  /** Shows the same again in another way. What was typed so far is not lost. */
  function redraw() {
    if (isToBegin) name = now.querySelector<HTMLInputElement>("#name")?.value ?? name;
    const typed = now.querySelector<HTMLInputElement>("#answer")?.value;
    go(moves, true);
    const input = now.querySelector<HTMLInputElement>("#answer");
    if (input && typed) input.value = typed;
  }

  /** Keeps what the reader can do in view. */
  function follow(behavior: ScrollBehavior) {
    now.scrollIntoView({ block: "end", behavior });
  }

  picker.replaceChildren(
    ...languages.map((each) => {
      const option = make("option", "", nameOf(each));
      option.value = option.lang = each;
      return option;
    }),
  );
  picker.hidden = languages.length === 1;
  picker.value = language;
  picker.onchange = () => {
    language = picked = picker.value;
    label();
    isToBegin ||= needsName();
    redraw();
    keep();
    picker.focus({ preventScroll: true });
  };
  label();
  places.onclick = saved.open;
  status.onclick = () => showStatus({ world: story.world, hidden: look.hidden ?? [], own, written }, facts);
  sound.hidden = !sounds;
  sounds?.quiet(isQuiet);
  sound.onclick = () => {
    isQuiet = !isQuiet;
    sounds?.quiet(isQuiet);
    labelSound();
    keep();
  };
  limits.hidden = !hasLimits;
  limits.onclick = () => {
    isUnhurried = !isUnhurried;
    labelLimits();
    redraw();
    limits.focus({ preventScroll: true });
  };
  // What chance decided since is undone with it, and can turn out otherwise.
  back.onclick = () => go(moves.slice(0, moves.findLastIndex(isReaders)));
  again.onclick = () => {
    if (hasEnded || confirm(word("sure"))) {
      isToBegin = usesName();
      go([]);
      // The reader can leave before they begin.
      keep();
      scrollTo(0, 0);
    }
  };
  go(moves, true);
}
