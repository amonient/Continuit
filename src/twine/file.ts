/** Reads the files that Twine and the tools around it make. */

export interface TwinePassage {
  name: string;
  tags: string[];
  text: string;
  position?: { x: number; y: number };
}

export interface TwineStory {
  name: string;
  /** Such as "Harlowe 3.3.9", or nothing when the file does not say. */
  format: string;
  /** The passage the story begins with. */
  start?: string;
  passages: TwinePassage[];
  /** Whether it has scripts of its own. */
  hasScript: boolean;
}

/** Whether it is a page, and not Twee with some of a page in it. */
const isPage = (text: string) => /<tw-storydata|id=["']?store-?area/i.test(text) && !/^\uFEFF?\s*::/.test(text);

/** Finds the stories in a file. A file with none gives an empty list. */
export function readTwine(text: string): TwineStory[] {
  const content = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const found = fromJson(content) ?? (isPage(content) ? fromHtml(content) : fromTwee(content));
  return found.filter((story) => story.passages.length > 0);
}

/** Finds the stories in files that belong together, since Twee can be in several. */
export function readTwineFiles(texts: string[]): TwineStory[] {
  const isTwee = (text: string) => /^(?:\uFEFF)?::/m.test(text) && !isPage(text);
  const twee = texts.filter(isTwee).join("\n\n");
  const others = texts.filter((text) => !isTwee(text));
  return [...others, ...(twee ? [twee] : [])].flatMap(readTwine);
}

/** Twine keeps a place for each passage as "x,y". */
function position(text: unknown): TwinePassage["position"] {
  const [x, y] = typeof text === "string" ? text.split(",").map(Number) : [];
  return Number.isFinite(x) && Number.isFinite(y) ? { x: x!, y: y! } : undefined;
}

function tagList(text: string | null | undefined): string[] {
  return (text ?? "").split(/\s+/).filter(Boolean);
}

function fromHtml(content: string): TwineStory[] {
  // Parsed this way, nothing in the page runs or loads.
  const page = new DOMParser().parseFromString(content, "text/html");
  const stories = [...page.querySelectorAll("tw-storydata")].map((story): TwineStory => {
    const passages = [...story.querySelectorAll("tw-passagedata")];
    const start = story.getAttribute("startnode");
    const version = story.getAttribute("format-version") ?? "";
    return {
      name: story.getAttribute("name") ?? "",
      format: `${story.getAttribute("format") ?? ""} ${version}`.trim(),
      start: passages.find((passage) => passage.getAttribute("pid") === start)?.getAttribute("name") ?? undefined,
      passages: passages.map((passage) => ({
        name: passage.getAttribute("name") ?? "",
        tags: tagList(passage.getAttribute("tags")),
        text: passage.textContent ?? "",
        position: position(passage.getAttribute("position")),
      })),
      hasScript: [...story.querySelectorAll('[type="text/twine-javascript"]')].some((s) => s.textContent?.trim()),
    };
  });
  if (stories.length > 0) return stories;

  // As Twine 1 made them.
  const area = page.querySelector("#storeArea, #store-area");
  const passages = [...(area?.querySelectorAll("[tiddler]") ?? [])].map((passage): TwinePassage => ({
    name: passage.getAttribute("tiddler") ?? "",
    tags: tagList(passage.getAttribute("tags")),
    text: (passage.textContent ?? "").replace(/\\([nts\\])/g, (_, letter: string) =>
      letter === "n" ? "\n" : letter === "t" ? "\t" : "\\",
    ),
    position: position(passage.getAttribute("twine-position")),
  }));
  return passages.length > 0 ? [gathered(passages, {})] : [];
}

function fromTwee(content: string): TwineStory[] {
  const parts = content.split(/^::/m).slice(1);
  if (parts.length === 0) return [];
  const passages = parts.map((part): TwinePassage => {
    const end = part.indexOf("\n");
    let head = end < 0 ? part : part.slice(0, end);
    let place: TwinePassage["position"];
    const metadata = head.match(/(?<!\\)\{.*\}\s*$/);
    if (metadata) {
      const found = asObject(metadata[0]);
      place = position(found?.["position"]);
      head = head.slice(0, metadata.index);
    }
    // Twee before version 3 has a place such as "<120,200>".
    const older = head.match(/<(\d+,\d+)>\s*$/);
    if (older) {
      place = position(older[1]);
      head = head.slice(0, older.index);
    }
    const tags = head.match(/(?<!\\)\[((?:[^\]\\]|\\.)*)\]\s*$/);
    if (tags) head = head.slice(0, tags.index);
    return {
      name: head.trim().replace(/\\(.)/g, "$1"),
      tags: tagList(tags?.[1]?.replace(/\\(.)/g, "$1")),
      // A line that would start a passage has a backslash before it.
      text: (end < 0 ? "" : part.slice(end + 1)).replace(/^\\::/gm, "::").trimEnd(),
      position: place,
    };
  });
  const data = asObject(passages.find((passage) => passage.name === "StoryData")?.text ?? "");
  return [gathered(passages, data ?? {})];
}

/** The form that some tools use, and Twine itself does not. */
function fromJson(content: string): TwineStory[] | null {
  if (!content.trimStart().startsWith("{")) return null;
  const data = asObject(content);
  if (!Array.isArray(data?.["passages"])) return null;
  const passages = (data["passages"] as unknown[]).flatMap((passage): TwinePassage[] => {
    if (typeof passage !== "object" || passage === null) return [];
    const { name, tags, text, metadata } = passage as Record<string, unknown>;
    if (typeof name !== "string") return [];
    return [
      {
        name,
        tags: Array.isArray(tags) ? tags.map(String) : [],
        text: typeof text === "string" ? text : "",
        position: position((metadata as Record<string, unknown> | undefined)?.["position"]),
      },
    ];
  });
  const story = gathered(passages, data);
  return [{ ...story, name: typeof data["name"] === "string" ? data["name"] : story.name }];
}

/** Takes out the passages that are about the story instead of in it. */
function gathered(all: TwinePassage[], data: Record<string, unknown>): TwineStory {
  const word = (key: string) => (typeof data[key] === "string" ? data[key] : "");
  const isScript = (passage: TwinePassage) => passage.tags.includes("script");
  const passages = all.filter(
    (passage) =>
      !isScript(passage) && !passage.tags.includes("stylesheet") && !["StoryTitle", "StoryData"].includes(passage.name),
  );
  const start = word("start") || "Start";
  return {
    name: all.find((passage) => passage.name === "StoryTitle")?.text.trim() ?? "",
    format: `${word("format")} ${word("format-version")}`.trim(),
    start: passages.some((passage) => passage.name === start) ? start : undefined,
    passages,
    hasScript: all.some((passage) => isScript(passage) && passage.text.trim() !== ""),
  };
}

function asObject(text: string): Record<string, unknown> | null {
  try {
    const found: unknown = JSON.parse(text);
    return typeof found === "object" && found !== null ? (found as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
