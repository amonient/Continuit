/**
 * What the author writes, with values such as `{itm_coins}`, and `*italic*` and
 * `**bold**` in it. The rules are in docs/story-format.md, and Text.cs in the
 * Unity player and continuit_text.gd in the Godot one follow the same ones.
 */

import type { Answer, Project, Wording, World } from "./model";

/** Some of a text, all in one style. */
export interface Run {
  text: string;
  bold: boolean;
  italic: boolean;
}

/** A mark after a backslash, something in braces, or stars. */
const special = /\\([*{])|\{([^{}\n]+)\}|\*+/g;

/** Gives what to show for a value, or nothing to show it as it is written. */
export type Fill = (name: string) => string | undefined;

/**
 * Reads the styles and puts in the values. `words` gives what a wording says,
 * which has values and styles of its own, but no other wordings.
 */
export function runs(text: string, fill: Fill, words: Fill = () => undefined): Run[] {
  const parts: Run[] = [];
  /** Stars that could still begin a style, with the part that they are. */
  let open: { count: number; part: number; at: number }[] = [];
  const add = (text: string) => parts.push({ text, bold: false, italic: false });

  function close(count: number): boolean {
    const index = open.findLastIndex((mark) => mark.count === count);
    if (index < 0) return false;
    const { part, at } = open[index]!;
    parts[part]!.text = "";
    for (const inside of parts.slice(part + 1)) inside[count === 2 ? "bold" : "italic"] = true;
    // What began inside and never ended is plain, but for the rest of a "***".
    open = open.filter((mark, i) => i < index || (i > index && mark.at === at));
    return true;
  }

  function stars(count: number, at: number) {
    const before = text[at - 1];
    const after = text[at + count];
    let left = count;
    if (count <= 3 && before !== undefined && /\S/.test(before)) {
      if (count < 3) {
        if (close(count)) left = 0;
      } else {
        const last = open.at(-1)?.count ?? 1;
        for (const each of [last, 3 - last]) if (close(each)) left -= each;
      }
    }
    if (left === 0) return;
    const opens = count <= 3 && after !== undefined && /\S/.test(after);
    for (const each of left === 3 && opens ? [2, 1] : [left]) {
      if (opens) open.push({ count: each, part: parts.length, at });
      add("*".repeat(each));
    }
  }

  let done = 0;
  for (const match of text.matchAll(special)) {
    const [whole, escaped, name] = match;
    if (match.index > done) add(text.slice(done, match.index));
    done = match.index + whole.length;
    if (escaped) add(escaped);
    else if (name) {
      const said = words(name);
      if (said === undefined) add(fill(name) ?? whole);
      else parts.push(...runs(said, fill));
    }
    else stars(whole.length, match.index);
  }
  if (done < text.length) add(text.slice(done));

  const merged: Run[] = [];
  for (const part of parts) {
    const last = merged.at(-1);
    if (last && last.bold === part.bold && last.italic === part.italic) last.text += part.text;
    else if (part.text) merged.push({ ...part });
  }
  return merged;
}

/** A text without its styles. */
export function plain(text: string, fill: Fill, words?: Fill): string {
  return runs(text, fill, words)
    .map((run) => run.text)
    .join("");
}

/**
 * Fills in what a text shows at some point in the story. An answer that the
 * player has yet to give shows what the author wrote for until then.
 */
export function filling(
  values: Record<string, number | string> = {},
  player: string,
  answers: readonly Answer[],
  translated: Fill = () => undefined,
): Fill {
  return (id) => {
    if (id === "player") return player;
    if (Object.hasOwn(values, id)) return String(values[id]);
    const answer = answers.find((one) => one.id === id);
    return answer && (translated(id) || (answer.start ?? ""));
  };
}

/** What is in braces, such as the IDs of items. */
export function valuesIn(text: string): string[] {
  return Array.from(text.matchAll(special), (match) => match[2]).filter((name) => name !== undefined);
}

/** Changes what is in braces, where there is something to change it to. */
export function swap(text: string, change: (name: string) => string | undefined): string {
  return text.replace(special, (whole, _, name?: string) => {
    const next = name && change(name);
    return next ? `{${next}}` : whole;
  });
}

/**
 * What wordings say. `cases` has which of their cases holds, and `translated`
 * gives the words in another language, by the ID of the case.
 */
export function wordsOf(
  wordings: readonly Wording[],
  cases: Record<string, number | string> = {},
  translated: Fill = () => undefined,
): Fill {
  return (id) => {
    const wording = cases[id] === undefined ? undefined : wordings.find((w) => w.id === id);
    const said = wording && (wording.cases?.[Number(cases[id])] ?? wording);
    return said && (translated(said.id) || (said.text ?? ""));
  };
}

// ---- As the author sees it ----

/** Something a text can show. */
export interface Value {
  /** What a text has in braces for it: an ID, or a word. */
  id: string;
  /** What the author sees in the braces instead. */
  label: string;
}

const words = ["player", "day"];
const kinds = [
  ["items", "item"],
  ["stats", "stat"],
  ["factions", "faction"],
  ["wordings", "wording"],
  ["answers", "answer"],
] as const;

/** Worlds are never changed in place, so each is read only once. */
const known = new WeakMap<World, { values: Value[]; labels: Map<string, string>; ids: Map<string, string> }>();

function read(world: World) {
  let found = known.get(world);
  if (found) return found;
  const all = kinds.flatMap(([kind, noun]) =>
    world[kind].map(({ id, name }) => ({ id, name: name.trim(), noun })),
  );
  const isId = new Set([...words, ...all.map(({ id }) => id)]);
  const count = new Map<string, number>();
  const tally = (name: string) => count.set(name.toLowerCase(), (count.get(name.toLowerCase()) ?? 0) + 1);
  for (const { name, noun } of all) {
    tally(name);
    tally(`${name} (${noun})`);
  }
  const values = all.map(({ id, name, noun }) => {
    // The first that nothing else is called, in whatever case it is typed.
    const label = [name, `${name} (${noun})`].find(
      (label) =>
        name && !/[{}\n]/.test(name) && count.get(label.toLowerCase()) === 1 && !isId.has(label.toLowerCase()),
    );
    return { id, label: label ?? id };
  });
  found = {
    values,
    labels: new Map(values.map(({ id, label }) => [id, label])),
    ids: new Map(values.map(({ id, label }) => [label.toLowerCase(), id])),
  };
  known.set(world, found);
  return found;
}

/** Everything a text can show in this project. */
export function valuesOf({ world, settings }: Pick<Project, "world" | "settings">): Value[] {
  const own = words.filter((word) => word !== "day" || settings.lastDay !== undefined);
  return [...own.map((word) => ({ id: word, label: word })), ...read(world).values];
}

/** Puts names in the braces, for the author to read and edit. */
export function withNames(text: string, world: World): string {
  return swap(text, (id) => read(world).labels.get(id));
}

/** Puts back the IDs, which stay right when something is renamed. */
export function withIds(text: string, world: World): string {
  return swap(text, (label) => {
    const lower = label.toLowerCase();
    return words.includes(lower) ? lower : read(world).ids.get(lower);
  });
}

/** A text in one line of the interface, such as what an option is called. */
export function inShort(text: string, world: World): string {
  return plain(text, (id) => {
    const label = read(world).labels.get(id);
    return label && `{${label}}`;
  });
}

/** What `{player}` shows until the player has a name. */
export function playerName(settings: { playerName?: string }): string {
  return settings.playerName || "Player";
}
