/** How an exported page looks. The app uses this for its preview too. */

import type { Lettering, Mood, Music, PageLook, Picture, Theme } from "../story/model";

/** What the page gets to know about its look. */
export interface Look extends PageLook {
  scenes?: Record<string, Picture>;
  /** Who says something, by the NPC's ID. */
  portraits?: Record<string, Picture>;
  /** What they look like instead when they feel something. */
  moods?: Record<string, Mood[]>;
  /** Data URLs, by file. */
  pictures?: Record<string, string>;
  /** What each scene sounds like from its beginning. */
  music?: Record<string, Music>;
  /** The IDs of the items, stats and factions that readers are not to see. */
  hidden?: string[];
  /** What is played with each line, by the line's ID. */
  lines?: Record<string, string>;
  /** Data URLs, by file. */
  sounds?: Record<string, string>;
}

export const sameEmotion = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** What someone looks like when they feel that, if the author has a picture of it. */
export const moodOf = (moods: readonly Mood[] | undefined, emotion = ""): Mood | undefined =>
  moods?.find((mood) => sameEmotion(mood.emotion, emotion));

export interface Colours {
  paper: string;
  ink: string;
  muted: string;
  line: string;
  accent: string;
  button: string;
  hover: string;
}

const colours = (list: string): Colours => {
  const [paper, ink, muted, line, accent, button, hover] = list.split(" ");
  return { paper, ink, muted, line, accent, button, hover } as Colours;
};

/** In the order of [`Colours`]. A test keeps them readable. */
export const themes: Record<Exclude<Theme, "auto">, Colours> = {
  light: colours("#f7f8fa #181f2c #545a5f #cdd3da #2b5db0 #ffffff #e4e9f2"),
  dark: colours("#121a2b #e6eaf2 #a0a9ba #35415a #8fb4f5 #1b263c #263452"),
  parchment: colours("#f4ecd8 #33261a #675640 #d6c6a3 #8a3b1e #fbf5e6 #ecdfc0"),
  forest: colours("#14211b #e3ece4 #a0b3a5 #33483c #93cf9f #1d2e26 #284035"),
  midnight: colours("#0b0d17 #e5e6f2 #9c9fb8 #2d3149 #b3a4ff #151829 #202540"),
  rose: colours("#fbf1f1 #33202a #74575f #e6cdd2 #a62b54 #ffffff #f5e0e3"),
};

/** The page has no fonts of its own, to keep it small. */
export const fonts: Record<Lettering, string> = {
  book: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif',
  plain: 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", sans-serif',
  typewriter: '"Courier Prime", "Courier New", Courier, monospace',
};

const channels = (colour: string) => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16));

function brightness(colour: string): number {
  const [red, green, blue] = channels(colour).map((value) => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

/** How well two colours can be told apart, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [dark, light] = [brightness(a), brightness(b)].sort((x, y) => x - y);
  return (light! + 0.05) / (dark! + 0.05);
}

/** The nearest shade of a colour that can be read on the paper. */
export function readable(colour: string, paper: string): string {
  const goal = brightness(paper) > 0.18 ? 0 : 255;
  for (let step = 0; step <= 20; step++) {
    const mixed = channels(colour).map((c) => Math.round(c + ((goal - c) * step) / 20));
    const shade = `#${mixed.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
    if (contrast(shade, paper) >= 4.5) return shade;
  }
  return goal ? "#ffffff" : "#000000";
}

export function coloursOf({ theme = "auto", accent }: PageLook, isDark: boolean): Colours {
  const own = themes[theme === "auto" ? (isDark ? "dark" : "light") : theme] ?? themes.light;
  if (!accent || !/^#[0-9a-f]{6}$/i.test(accent)) return own;
  return { ...own, accent: readable(accent, own.paper) };
}

/** Gives an element the look, which its contents then follow. */
export function dress(style: CSSStyleDeclaration, look: PageLook, isDark: boolean) {
  const found = coloursOf(look, isDark);
  for (const [name, colour] of Object.entries(found)) style.setProperty(`--${name}`, colour);
  style.setProperty("--font", fonts[look.lettering ?? "book"] ?? fonts.book);
  style.colorScheme = brightness(found.paper) > 0.18 ? "light" : "dark";
}
