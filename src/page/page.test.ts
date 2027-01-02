import page from "virtual:story-page";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import type { Move } from "../simulator/model";
import type { Block, Scene } from "../story/model";
// The hub sample, exported by the engine.
import festival from "../../unity/org.continuit.player/Samples~/StoryPlayer/The Lantern Festival.json?raw";
import { load, type Play } from "./engine";
import { contrast, coloursOf, readable, themes, type Look } from "./look";
import { movesOf } from "../readers/path";
import { readSent } from "../readers/load";
import { read, type Bundle } from "./reader";

let engine: string;

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  window.scrollTo = () => {};
  window.matchMedia = () => ({ matches: true }) as MediaQueryList;
  engine = new DOMParser().parseFromString(page, "text/html").getElementById("engine")!.textContent;
});

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

test("an older browser says that it cannot play the story", async () => {
  const script = [...new DOMParser().parseFromString(page, "text/html").scripts].at(-1)!.textContent;
  // One of these anywhere, and older ones would not even begin.
  expect(/\(\?<[=!]/.test(script)).toBe(false);
  // Newer than what it looks for.
  expect(/\.(toSorted|toSpliced|toReversed|with|isWellFormed|groupBy|withResolvers)\(/.test(script)).toBe(false);

  document.body.innerHTML = new DOMParser().parseFromString(page, "text/html").body.innerHTML;
  document.getElementById("look")!.textContent = "{}";
  document.getElementById("story")!.textContent = JSON.stringify(lamp());
  const { findLastIndex } = Array.prototype;
  vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    Array.prototype.findLastIndex = undefined!;
    new Function(script)();
    await vi.waitFor(() => expect(document.getElementById("now")!.textContent).toMatch(/^This browser cannot play the story/));
  } finally {
    Array.prototype.findLastIndex = findLastIndex;
  }
});

const line = (id: string, text: string): Block => ({ type: "dialogue", id, speaker: "narrator", text });

/** Two scenes: a choice that depends on a flag, and an ending. */
function lamp(change: (scenes: Record<"jetty" | "dawn", Scene>) => void = () => {}): Bundle {
  const jetty: Scene = {
    name: "The jetty",
    blocks: [
      line("blk_a", "<b>Dark</b> water."),
      {
        type: "choice",
        id: "blk_b",
        prompt: "What now?",
        options: [
          { id: "opt_swim", text: "Swim", to: { scene: "scn_dawn" } },
          {
            id: "opt_light",
            text: "Light the lamp",
            when: { type: "flag", flag: "flg_lamp", is: true },
            to: { scene: "scn_dawn" },
          },
        ],
      },
    ],
  };
  const dawn: Scene = {
    name: "Secret ending",
    blocks: [
      { type: "dialogue", id: "blk_c", speaker: { npc: "npc_m" }, emotion: "tired", text: "You made it." },
      { type: "dialogue", id: "blk_d", speaker: "player", text: "Just about." },
    ],
    next: "ending",
  };
  change({ jetty, dawn });
  return {
    continuit: 1,
    name: "Night ferry",
    start: "scn_jetty",
    world: { npcs: [{ id: "npc_m", name: "Mara" }], flags: [{ id: "flg_lamp", name: "Lamp" }] },
    scenes: [
      { id: "scn_dawn", ...dawn },
      { id: "scn_jetty", ...jetty },
    ],
  } as Bundle;
}

/** Opens the page as a browser would, without running its script. */
async function open(story: Bundle | string, look?: Look): Promise<Play> {
  const text = typeof story === "string" ? story : JSON.stringify(story);
  document.body.innerHTML = new DOMParser().parseFromString(page, "text/html").body.innerHTML;
  const play = await load(engine, text);
  read(JSON.parse(text), play, look);
  return play;
}

const id = (name: string) => document.getElementById(name)!;
const buttons = () => [...id("now").querySelectorAll("button")];
const press = (name: string) => buttons().find((b) => b.textContent === name)!.click();
const said = () => [...id("told").querySelectorAll("p")].map((p) => p.textContent);

test("needs nothing from anywhere else", () => {
  const parsed = new DOMParser().parseFromString(page, "text/html");
  expect(parsed.querySelectorAll("[src], [href], link, img, iframe")).toHaveLength(0);
  expect(page).toContain("default-src 'none'");
  expect(page).not.toMatch(/\/\* (style|engine|licences|script) \*\//);
  // The desktop app looks for these.
  expect(page.slice(0, 1000)).toContain('<meta name="generator" content="Continuit"');
  expect(page.split("<!-- title -->")).toHaveLength(2);
  expect(page.split("<!-- look -->")).toHaveLength(2);
  expect(page.split("<!-- story -->")).toHaveLength(2);
});

test("keeps the words that vary at random, and has others in a new game", async () => {
  const story = lamp(({ jetty }) => {
    jetty.blocks = [line("blk_a", "{wrd_birds}"), line("blk_b", "{wrd_birds}"), line("blk_c", "{wrd_birds}")];
    jetty.next = { scene: "scn_jetty" };
  });
  const cases = Array.from({ length: 50 }, (_, n) => ({ id: `cas_${n}`, text: `Bird ${n}` }));
  story.world.wordings = [{ id: "wrd_birds", name: "Birds", varies: "random", cases }];
  await open(story);
  for (let i = 0; i < 8; i++) press("Continue");
  const before = said();
  expect(new Set(before).size).toBeGreaterThan(4);
  // The page is closed and opened again.
  await open(story);
  expect(said()).toEqual(before);
  id("back").click();
  expect(said()).toEqual(before.slice(0, -1));
  vi.spyOn(window, "confirm").mockReturnValue(true);
  id("again").click();
  for (let i = 0; i < 8; i++) press("Continue");
  expect(said()).not.toEqual(before);
});

test("plays a story to its end", async () => {
  await open(lamp());
  expect(id("title").textContent).toBe("Night ferry");
  expect(said()).toEqual(["<b>Dark</b> water."]);
  expect(id("back").hidden).toBe(true);
  expect(document.activeElement).toBe(buttons()[0]);

  press("Continue");
  // The lamp was never taken, and nothing says that there was one.
  expect(buttons().map((b) => b.textContent)).toEqual(["Swim"]);
  expect(document.activeElement).toBe(id("now"));
  press("Swim");
  press("Continue");
  press("Continue");
  expect(said()).toEqual([
    "<b>Dark</b> water.",
    "What now?",
    "Swim",
    "Mara tired",
    "You made it.",
    "You",
    "Just about.",
  ]);
  expect(id("now").textContent).toBe("The end");
  expect(document.body.querySelector("main")!.textContent).not.toContain("Secret ending");
});

describe("A choice with a time limit", () => {
  const timed = (option = "opt_swim") =>
    lamp(({ jetty }) => {
      const choice = jetty.blocks[1]!;
      if (choice.type === "choice") choice.timeLimit = { seconds: 5, option };
    });
  const timer = () => id("now").querySelector('[role="timer"]');
  const wait = (seconds: number) => vi.advanceTimersByTime(seconds * 1000);
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    wait(60);
    vi.useRealTimers();
  });

  test("is made for the reader when time is up, and not before", async () => {
    await open(timed());
    wait(60);
    press("Continue");
    expect(timer()!.textContent).toBe("Seconds left 5");
    wait(2.1);
    expect(timer()!.textContent).toBe("Seconds left 3");
    wait(2.5);
    expect(said()).toHaveLength(1);
    wait(1);
    expect(said().slice(0, 3)).toEqual(["<b>Dark</b> water.", "What now?", "Swim"]);
    expect(timer()).toBeNull();
    // The next line has all the time there is.
    const before = said();
    wait(60);
    expect(said()).toEqual(before);
    // Back gives all of the time again, and choosing in time ends it.
    id("back").click();
    expect(timer()!.textContent).toBe("Seconds left 5");
    wait(4);
    press("Swim");
    wait(60);
    expect(said()).toEqual(before);
  });

  test("waits while the page cannot be seen, or a note is written", async () => {
    await open(timed(), { notes: true });
    press("Continue");
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    wait(60);
    hidden.mockReturnValue(false);
    press("Leave a note");
    wait(60);
    expect(timer()!.textContent).toBe("Seconds left 5");
    press("Done");
    wait(5.5);
    expect(said()).toContain("Swim");
  });

  test("can be had without, which the page remembers", async () => {
    await open(timed());
    press("Continue");
    wait(3);
    expect(id("limits").textContent).toBe("Turn time limits off");
    id("limits").click();
    wait(60);
    expect([timer(), buttons().map((b) => b.textContent)]).toEqual([null, ["Swim"]]);
    await open(timed());
    expect(timer()).toBeNull();
    id("limits").click();
    expect(timer()!.textContent).toBe("Seconds left 5");
  });

  test("has no limit while time would pick what is ruled out", async () => {
    await open(timed("opt_light"));
    press("Continue");
    wait(60);
    expect([timer(), buttons().map((b) => b.textContent)]).toEqual([null, ["Swim"]]);
  });

  test("is the only thing that brings up time limits", async () => {
    await open(lamp());
    expect(id("limits").hidden).toBe(true);
  });
});

describe("The endings that were found", () => {
  const two = () => {
    const story = lamp(({ jetty }) => {
      const choice = jetty.blocks[1]!;
      if (choice.type === "choice") choice.options[1] = { id: "opt_stay", text: "Stay", to: { scene: "scn_night" } };
    });
    story.scenes.push({ id: "scn_night", name: "Secret night", blocks: [], next: "ending" });
    return story;
  };
  const counted = () => [...document.querySelectorAll("#now .endings")].map((p) => p.textContent);

  test("are counted across games, and kept", async () => {
    await open(two(), { endings: true });
    press("Continue");
    press("Stay");
    expect(counted()).toEqual(["Endings found: 1 / 2"]);
    id("again").click();
    expect(counted()).toEqual([]);
    await open(two(), { endings: true });
    press("Continue");
    press("Swim");
    press("Continue");
    press("Continue");
    expect(counted()).toEqual(["Endings found: 2 / 2", "You have found them all."]);
    id("back").click();
    id("back").click();
    id("back").click();
    press("Stay");
    expect(counted()[0]).toBe("Endings found: 2 / 2");
    // In a newer version of the story, one of them is gone.
    await open({ ...lamp(), scenes: [...lamp().scenes, { id: "scn_other", name: "", blocks: [], next: "ending" }] }, { endings: true });
    press("Swim");
    press("Continue");
    press("Continue");
    expect(counted()).toEqual(["Endings found: 1 / 2"]);
  });

  test("are not counted without the author, or when there is only one", async () => {
    await open(two());
    press("Continue");
    press("Stay");
    expect(counted()).toEqual([]);
    await open({ ...lamp(), name: "Other" }, { endings: true });
    press("Continue");
    press("Swim");
    press("Continue");
    press("Continue");
    expect([id("now").textContent, counted()]).toEqual(["The end", []]);
  });
});

describe("A portrait", () => {
  test("is beside what someone says, and only where there is one", async () => {
    const story = lamp();
    story.translations = { fr: { "picture:npc_m": "Mara, trempée" } };
    await open(story, {
      portraits: { npc_m: { file: "mara.png", description: "Mara, soaked" } },
      pictures: { "mara.png": "data:image/png;base64,AAAA" },
    });
    expect(document.querySelector("img")).toBeNull();
    press("Continue");
    press("Swim");
    const portrait = document.querySelector<HTMLImageElement>("#told img")!;
    expect([portrait.alt, portrait.src]).toEqual(["Mara, soaked", "data:image/png;base64,AAAA"]);
    expect(portrait.nextElementSibling!.textContent).toBe("Mara tiredYou made it.");
    press("Continue");
    expect(document.querySelectorAll("#told img")).toHaveLength(1);
    const languages = id("language") as HTMLSelectElement;
    languages.value = "fr";
    languages.dispatchEvent(new Event("change"));
    expect(document.querySelector<HTMLImageElement>("#told img")!.alt).toBe("Mara, trempée");
  });
});

describe("A saved place", () => {
  const dialog = () => document.querySelector("dialog");
  const choose = (name: string, at = 0) =>
    [...dialog()!.querySelectorAll("button")].filter((b) => b.textContent === name)[at]!.click();
  const abouts = () => [...dialog()!.querySelectorAll("li p:first-child")].map((p) => p.textContent);
  const offers = () => [...dialog()!.querySelectorAll("button")].map((b) => b.textContent);

  test("can be gone back to, also in another game or after opening the page again", async () => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    await open(lamp());
    expect(id("places").hidden).toBe(true);
    press("Continue");
    id("places").click();
    expect(dialog()!.textContent).toContain("Nothing saved yet.");
    choose("Save this place");
    expect([abouts(), offers()]).toEqual([["What now?"], ["Go there", "Remove", "Close"]]);
    choose("Close");
    press("Swim");
    id("places").click();
    // Nothing is lost without asking.
    choose("Go there");
    expect(ask).toHaveBeenCalledOnce();
    expect(said()).toContain("You made it.");
    choose("Save this place");
    expect(abouts()).toEqual(["You made it.", "What now?"]);
    choose("Go there", 1);
    expect([ask.mock.calls.length, dialog(), said()]).toEqual([1, null, ["<b>Dark</b> water."]]);
    expect(buttons().map((b) => b.textContent)).toEqual(["Swim"]);

    ask.mockReturnValue(true);
    id("again").click();
    await open(lamp());
    expect([id("places").hidden, id("back").hidden]).toEqual([false, true]);
    id("places").click();
    expect(offers()).not.toContain("Save this place");
    choose("Go there");
    expect(said()).toContain("You made it.");
    id("back").click();
    expect(buttons().map((b) => b.textContent)).toEqual(["Swim"]);

    id("places").click();
    choose("Remove");
    choose("Remove");
    expect(abouts()).toEqual([]);
  });

  test("has the name that the reader had there", async () => {
    const story = lamp(({ jetty }) => {
      jetty.blocks[0] = line("blk_a", "Evening, {player}.");
    });
    const begin = (name: string) => {
      (id("name") as HTMLInputElement).value = name;
      press("Begin");
      press("Continue");
    };
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await open(story);
    expect(id("places").hidden).toBe(true);
    begin("Wren");
    id("places").click();
    choose("Save this place");
    choose("Close");
    id("again").click();
    begin("Tern");
    expect(said()).toContain("Evening, Tern.");
    id("again").click();
    // It can be picked before the story begins as well.
    id("places").click();
    choose("Go there");
    expect(said()).toContain("Evening, Wren.");
  });

  test("that cannot be read does not keep the story from beginning", async () => {
    const key = "continuit:scn_jetty:Night ferry";
    const unreadable = JSON.stringify({ moves: [{ type: "fly" }], name: null });
    localStorage.setItem(key, unreadable);
    await open(lamp());
    expect(buttons().map((b) => b.textContent)).toEqual(["Continue"]);
    // A newer page may still know what to do with it, until there is something else to keep.
    expect(localStorage.getItem(key)).toBe(unreadable);
    press("Continue");
    await open(lamp());
    expect(said()).toEqual(["<b>Dark</b> water."]);
  });

  test("that cannot be read can only be removed", async () => {
    const there = { name: null, about: "Here", at: 1 };
    localStorage.setItem(
      "continuit:scn_jetty:Night ferry:places",
      JSON.stringify([{ ...there, moves: [{ type: "fly" }] }, { ...there, moves: [{ type: "continue" }] }]),
    );
    await open(lamp());
    id("places").click();
    expect(offers()).toEqual(["Remove", "Go there", "Remove", "Close"]);
    choose("Go there");
    expect(said()).toEqual(["<b>Dark</b> water."]);
  });

  test("says so when the browser keeps nothing", async () => {
    await open(lamp());
    press("Continue");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("no room");
    });
    id("places").click();
    choose("Save this place");
    expect(abouts()).toEqual(["What now?"]);
    expect(dialog()!.textContent).toContain("Your browser keeps nothing");
  });
});

test("a portrait goes with the emotion of the line, if there is one for it", async () => {
  const feels = (id: string, emotion?: string): Block => ({ type: "dialogue", id, speaker: { npc: "npc_m" }, emotion, text: id });
  const story = lamp(({ jetty }) => {
    jetty.blocks = [feels("blk_1", "Tired "), feels("blk_2", "angry"), feels("blk_3")];
  });
  const look: Look = {
    portraits: { npc_m: { file: "mara.png", description: "Mara" } },
    moods: { npc_m: [{ emotion: "tired", file: "tired.png" }] },
    pictures: { "mara.png": "data:image/png;base64,AAAA", "tired.png": "data:image/png;base64,BBBB" },
  };
  const faces = () => [...document.querySelectorAll<HTMLImageElement>("#told img")].map((img) => img.src.slice(-4) + img.alt);
  await open(story, look);
  press("Continue");
  press("Continue");
  expect(faces()).toEqual(["BBBBMara", "AAAAMara", "AAAAMara"]);
  // Without a usual portrait there is only the one.
  await open({ ...story, name: "Other" }, { ...look, portraits: {} });
  press("Continue");
  press("Continue");
  expect(faces()).toEqual(["BBBB"]);
});

describe("What the reader has", () => {
  const status = { status: true, hidden: ["stt_trust"] };
  const packed = () => {
    const story = lamp(({ jetty }) => {
      jetty.blocks.splice(1, 0, {
        type: "trigger",
        id: "blk_t",
        effects: [
          { type: "giveItem", item: "itm_rope", count: 2 },
          { type: "giveItem", item: "itm_key", count: 1 },
          { type: "adjustStat", stat: "stt_nerve", by: -1 },
        ],
      });
    });
    story.world.items = [
      { id: "itm_rope", name: "Rope", max: 3 },
      { id: "itm_key", name: "Key", max: 1 },
      { id: "itm_map", name: "Map", max: 1 },
    ];
    story.world.stats = [
      { id: "stt_nerve", name: "Nerve", min: -5, start: 0, max: 5 },
      { id: "stt_trust", name: "Trust", min: 0, start: 1, max: 5 },
    ];
    return story;
  };
  const rows = () => [...document.querySelectorAll("dialog li")].map((li) => li.textContent!.trim());
  const look = () => id("status").click();
  const close = () => document.querySelector<HTMLElement>("dialog button")!.click();

  test("is listed, without what is hidden or not there yet", async () => {
    const story = packed();
    story.translations = { fr: { itm_rope: "Corde", "page:status": "Vos affaires" } };
    await open(story, status);
    expect(id("status").textContent).toBe("What you have");
    look();
    expect(rows()).toEqual(["Nerve 0"]);
    close();
    expect(document.querySelector("dialog")).toBeNull();
    press("Continue");
    look();
    expect(rows()).toEqual(["Nerve -1", "Rope × 2", "Key"]);
    close();
    id("back").click();
    look();
    expect(rows()).toEqual(["Nerve 0"]);
    close();
    press("Continue");
    const languages = id("language") as HTMLSelectElement;
    languages.value = "fr";
    languages.dispatchEvent(new Event("change"));
    expect(id("status").textContent).toBe("Vos affaires");
    look();
    expect(rows()).toContain("Corde × 2");
  });

  test("can be nothing", async () => {
    await open(lamp(), status);
    look();
    expect(document.querySelector("dialog")!.textContent).toContain("Nothing yet.");
  });

  test("is only there when the author wants it", async () => {
    await open(packed());
    expect(id("status").hidden).toBe(true);
  });
});

describe("A question with a typed answer", () => {
  const asking = (other = false) =>
    lamp(({ jetty }) => {
      const choice = jetty.blocks[1]!;
      if (choice.type !== "choice") return;
      choice.typed = true;
      choice.options[0]!.text = "lantern, a lantern";
      choice.options[1]!.text = "secret";
      if (other) choice.options.push({ id: "opt_other", text: "", anyOther: true, to: { scene: "scn_dawn" } });
    });
  const input = () => id("now").querySelector("input")!;
  const answer = (typed: string) => {
    input().value = typed;
    press("Answer");
  };
  const status = () => id("now").querySelector('[role="status"]')!.textContent;

  test("keeps what was typed so far, and the reader's name, in another language", async () => {
    const story = asking();
    story.scenes.find((scene) => scene.id === "scn_jetty")!.blocks[0] = line("blk_a", "Evening, {player}.");
    story.translations = { fr: { blk_a: "Bonsoir, {player}." } };
    const change = (language: string) => {
      const picker = id("language") as HTMLSelectElement;
      picker.value = language;
      picker.dispatchEvent(new Event("change"));
    };
    await open(story);
    // The name is kept too while that is what is asked for.
    input().value = "Wren";
    change("fr");
    expect(input().value).toBe("Wren");
    press("Begin");
    press("Continue");
    input().value = "a lan";
    change("en");
    expect(said()).toContain("Evening, Wren.");
    expect(input().value).toBe("a lan");
    change("fr");
    await open(story);
    expect(said()).toContain("Bonsoir, Wren.");
  });

  test("keeps what was typed so far when time limits are turned off", async () => {
    await open(asking());
    press("Continue");
    input().value = "a lan";
    id("limits").click();
    expect(input().value).toBe("a lan");
  });

  test("is asked until the answer is right, without giving it away", async () => {
    await open(asking());
    press("Continue");
    expect(document.activeElement).toBe(input());
    expect(id("now").textContent).not.toContain("lantern");
    answer(" ");
    expect(status()).toBe("");
    // The second is right, but ruled out.
    for (const wrong of ["lamp", "secret"]) {
      answer(wrong);
      expect(status()).toBe("That is not it. Try again.");
    }
    answer("A LANTERN!");
    expect(said().slice(0, 3)).toEqual(["<b>Dark</b> water.", "What now?", "A LANTERN!"]);
    // What was typed is still there when the page is opened again.
    await open(asking());
    expect(said()).toContain("A LANTERN!");
  });

  test("is remembered, and shown without reading anything into it", async () => {
    const story = lamp(({ jetty, dawn }) => {
      const choice = jetty.blocks[1]!;
      if (choice.type !== "choice") return;
      Object.assign(choice, { typed: true, keep: "ans_ship", prompt: "Is it still the {ans_ship}?" });
      choice.options = [{ id: "opt_any", text: "", anyOther: true, to: { scene: "scn_dawn" } }];
      dawn.blocks[0] = line("blk_c", "The *{ans_ship}* sails.");
    });
    story.world.answers = [{ id: "ans_ship", name: "Ship", start: "old boat" }];
    story.translations = { fr: { ans_ship: "vieux bateau" } };
    await open(story);
    press("Continue");
    expect(id("now").textContent).toContain("Is it still the old boat?");
    const languages = id("language") as HTMLSelectElement;
    languages.value = "fr";
    languages.dispatchEvent(new Event("change"));
    expect(id("now").textContent).toContain("Is it still the vieux bateau?");
    answer(" <b>*Petrel*</b> {player} ");
    expect(said()).toContain("The <b>*Petrel*</b> {player} sails.");
    // What was asked stays as it was.
    expect(said()).toContain("Is it still the vieux bateau?");
  });

  test("can take any other answer, shown as it was typed", async () => {
    await open(asking(true));
    press("Continue");
    answer("<i>lamp</i>");
    expect(said()).toContain("<i>lamp</i>");
  });
});

test("goes back, and to the beginning only when sure", async () => {
  await open(lamp());
  press("Continue");
  press("Swim");
  id("back").click();
  expect(buttons().map((b) => b.textContent)).toEqual(["Swim"]);
  expect(said()).toEqual(["<b>Dark</b> water."]);

  const sure = vi.spyOn(window, "confirm").mockReturnValue(false);
  id("again").click();
  expect(buttons().map((b) => b.textContent)).toEqual(["Swim"]);
  sure.mockReturnValue(true);
  id("again").click();
  expect(buttons().map((b) => b.textContent)).toEqual(["Continue"]);
  expect(id("again").hidden).toBe(true);
});

test("goes on where the reader was, also in a newer version of the story", async () => {
  await open(lamp());
  press("Continue");
  press("Swim");
  await open(lamp());
  expect(said().at(-1)).toBe("You made it.");

  await open(
    lamp(({ jetty }) => {
      const choice = jetty.blocks[1];
      if (choice.type === "choice") choice.options[0].id = "opt_new";
    }),
  );
  expect(buttons().map((b) => b.textContent)).toEqual(["Swim"]);
});

test("plays where the browser keeps nothing", async () => {
  const no = () => {
    throw new DOMException("no", "SecurityError");
  };
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(no);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(no);
  await open(lamp());
  press("Continue");
  expect(buttons()).toHaveLength(1);
});

test("words change with the story, in the reader's language", async () => {
  const story = lamp(({ jetty }) => {
    jetty.blocks[0] = line("blk_a", "You are {wrd_purse}.");
  });
  story.world.items = [{ id: "itm_coin", name: "Coin", start: 3, max: 9 }];
  const has = (value: number) => ({ type: "item", item: "itm_coin", compare: ">=", value }) as const;
  story.world.wordings = [
    {
      id: "wrd_purse",
      name: "Purse",
      cases: [
        { id: "cas_rich", when: has(5), text: "rich" },
        { id: "cas_fine", when: has(1), text: "*fine* with {itm_coin}" },
      ],
      text: "poor",
    },
  ];
  await open(story);
  expect(id("told").querySelector("p")!.innerHTML).toBe("You are <em>fine</em> with 3.");
  // A name that only a wording shows is asked for too.
  story.world.wordings[0]!.text = "{player}";
  await open(story);
  expect(id("now").querySelector("input")).toBeTruthy();
});

test("asks for a name when the story uses one, and shows values and styles", async () => {
  const story = lamp(({ jetty }) => {
    jetty.blocks[0] = line("blk_a", "**{player}** has {itm_coin} *coins*, {itm_gone}.");
    const choice = jetty.blocks[1];
    if (choice?.type === "choice") choice.options[0]!.text = "Swim, {player}!";
  });
  story.world.items = [{ id: "itm_coin", name: "Coin", start: 3, max: 9 }];
  story.playerName = "Wren";
  await open(story);
  const input = () => id("now").querySelector("input")!;
  expect(input().placeholder).toBe("Wren");
  expect(document.activeElement).toBe(input());
  expect(id("told").children).toHaveLength(0);
  input().value = " <i>Ash*x* ";
  press("Begin");
  expect(id("told").querySelector("p")!.innerHTML).toBe(
    "<strong>&lt;i&gt;Ash*x*</strong> has 3 <em>coins</em>, {itm_gone}.",
  );
  press("Continue");
  expect(buttons()[0]!.textContent).toBe("Swim, <i>Ash*x*!");

  // It is kept with the reader's place, and asked for again in a new game.
  await open(story);
  expect(buttons()[0]!.textContent).toBe("Swim, <i>Ash*x*!");
  vi.spyOn(window, "confirm").mockReturnValue(true);
  id("again").click();
  expect(input().value).toBe("<i>Ash*x*");
  input().value = "";
  press("Begin");
  expect(said()).toEqual(["Wren has 3 coins, {itm_gone}."]);
});

test("shows the pictures that are there", async () => {
  const pictures = { "sea.png": "data:image/png;base64,AAAA" };
  const sea = { file: "sea.png", description: "The sea" };
  await open(lamp(), { cover: { file: "sea.png" }, scenes: { scn_jetty: sea, scn_dawn: { file: "gone.png" } }, pictures });
  expect(id("cover").querySelector("img")!.alt).toBe("");
  const [image] = id("told").querySelectorAll("img");
  expect([image!.alt, image!.getAttribute("src")]).toEqual(["The sea", pictures["sea.png"]]);
  press("Continue");
  press("Swim");
  expect(id("told").querySelectorAll("img")).toHaveLength(1);
});

test("every look can be read", () => {
  for (const { paper, ink, muted, accent, button, hover } of Object.values(themes)) {
    for (const under of [paper, button, hover]) expect(contrast(ink, under)).toBeGreaterThan(7);
    for (const under of [paper, button, hover]) expect(contrast(muted, under)).toBeGreaterThan(4.5);
    expect(contrast(accent, paper)).toBeGreaterThan(4.5);
    for (const colour of ["#ffff00", "#000000", "#ffffff", "#7f7f7f", "#0000ff"]) {
      expect(contrast(readable(colour, paper), paper)).toBeGreaterThanOrEqual(4.5);
    }
  }
  // A colour that is fine already stays as it was chosen.
  expect(coloursOf({ accent: "#7a3b2e" }, false).accent).toBe("#7a3b2e");
  expect(coloursOf({ accent: "red" }, true)).toEqual(themes.dark);
  expect(coloursOf({ theme: "forest" }, false)).toEqual(themes.forest);
});

/** The ferry, with a storm that is up to chance before the choice. */
const stormy = () =>
  lamp(({ jetty }) => {
    jetty.blocks.splice(1, 0, {
      type: "chance",
      id: "blk_storm",
      outcomes: [
        { id: "out_storm", weight: 1, to: { scene: "scn_dawn" } },
        { id: "out_calm", weight: 3, to: "continue" },
      ],
    });
  });

test("rolls by itself, and again after going back", async () => {
  const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
  await open(stormy());
  press("Continue");
  expect(buttons().map((b) => b.textContent)).toEqual(["Swim"]);

  // Opening it again changes nothing that was decided.
  random.mockReturnValue(0);
  await open(stormy());
  expect(buttons().map((b) => b.textContent)).toEqual(["Swim"]);
  id("back").click();
  expect(said()).toEqual(["<b>Dark</b> water."]);
  expect(id("back").hidden).toBe(true);
  press("Continue");
  expect(said()).toContain("You made it.");
});

test("chance at the very start is nothing to go back from", async () => {
  await open(
    lamp(({ jetty }) => {
      jetty.blocks = [{ type: "chance", id: "blk_s", outcomes: [{ id: "out_s", weight: 1, to: "continue" }] }, ...jetty.blocks];
    }),
  );
  expect(said()).toEqual(["<b>Dark</b> water."]);
  expect(id("back").hidden).toBe(true);
});

test("chance that never lets go ends in a gap", async () => {
  await open(
    lamp(({ jetty }) => {
      jetty.blocks = [{ type: "chance", id: "blk_s", outcomes: [{ id: "out_s", weight: 1, to: { scene: "scn_jetty" } }] }];
    }),
  );
  expect(id("now").textContent).toContain("a gap in the story");
});

test("comes back from a visit, also after opening the page again", async () => {
  const story = lamp(({ jetty, dawn }) => {
    jetty.blocks.splice(1, 0, { type: "visit", id: "blk_v", scene: "scn_dawn" });
    dawn.next = "return";
    dawn.blocks = [line("blk_c", "A bell rings.")];
  });
  await open(story);
  press("Continue");
  expect(said()).toEqual(["<b>Dark</b> water.", "A bell rings."]);
  await open(story);
  press("Continue");
  expect(buttons().map((b) => b.textContent)).toEqual(["Swim"]);
  // Led there by a link, there is nothing to come back to but free roam.
  press("Swim");
  press("Continue");
  expect(id("now").textContent).toContain("a gap in the story");
});

test("a gap in the story is not blamed on the reader", async () => {
  await open(lamp(({ dawn }) => (dawn.next = "unset")));
  for (const name of ["Continue", "Swim", "Continue", "Continue"]) press(name);
  expect(id("now").textContent).toContain("a gap in the story");
  expect(id("back").hidden).toBe(false);
});

// ---- Notes for the author ----

const noting = { notes: true } as Look;
const slots = () => [...document.querySelectorAll<HTMLElement>(".noting")];
const button = (name: string, root: ParentNode = document) =>
  [...root.querySelectorAll("button")].find((b) => b.textContent === name)!;
function note(text: string) {
  const input = document.querySelector<HTMLTextAreaElement>("#writing")!;
  input.value = text;
  input.dispatchEvent(new Event("input"));
}

/** Presses "Save the file", and gives what would be in it. */
async function sentFile() {
  let file: Blob | undefined;
  let name = "";
  URL.createObjectURL = (blob) => ((file = blob as Blob), "blob:x");
  URL.revokeObjectURL = () => {};
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    name = this.download;
  });
  button("Save the file").click();
  const text = await new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(file!);
  });
  return { name, ...readSent(text) };
}

test("has no room for notes unless the author wants them", async () => {
  await open(lamp());
  expect(slots()).toEqual([]);
  expect(button("Leave a note")).toBeUndefined();
});

test("keeps what a reader writes, and puts it in a file for the author", async () => {
  await open(lamp(), noting);
  expect(id("notes").hidden).toBe(true);
  button("Leave a note").click();
  note("How dark?");
  // Going on without pressing Done loses nothing.
  press("Continue");
  expect(id("notes").textContent).toBe("Your notes (1)");
  expect(slots()).toHaveLength(2);
  button("Leave a note").click();
  note("Only one way?");
  button("Done").click();
  expect(document.querySelector(".open")).toBeNull();
  expect(button("Leave a note")).toBeUndefined();
  expect(button("Change your note")).toBeDefined();

  // It is all there after opening the page again.
  await open(lamp(), noting);
  expect(slots().map((slot) => slot.textContent)).toEqual(["How dark?", "Only one way?"]);
  document.querySelector<HTMLElement>("#now .note")!.click();
  note("Only one way out?");
  press("Swim");
  press("Continue");
  press("Continue");
  expect(slots().map((slot) => slot.textContent)).toContain("Only one way out?");
  button("Leave a note").click();
  note("The end?");
  button("Done").click();

  id("notes").click();
  const reader = document.querySelector<HTMLInputElement>("#reader")!;
  reader.value = "Ann: ?";
  reader.dispatchEvent(new Event("input"));
  const { name, notes, start } = await sentFile();
  expect(name).toBe("Notes on Night ferry from Ann.json");
  expect(start).toBe("scn_jetty");
  expect(notes).toEqual([
    { id: expect.any(String), reader: "Ann: ?", scene: "scn_jetty", block: "blk_a", text: "How dark?", about: "<b>Dark</b> water." },
    { id: expect.any(String), reader: "Ann: ?", scene: "scn_jetty", block: "blk_b", text: "Only one way out?", about: "What now?", path: [1] },
    { id: expect.any(String), reader: "Ann: ?", scene: "scn_dawn", text: "The end?", path: [1, "opt_swim", 2] },
  ]);

  button("Remove", document.querySelector("dialog li")!).click();
  button("Close", document.querySelector("dialog")!).click();
  expect(id("notes").textContent).toBe("Your notes (2)");
});

test("an emptied note is gone", async () => {
  await open(lamp(), noting);
  button("Leave a note").click();
  note("Hm");
  note(" ");
  button("Done").click();
  expect(id("notes").hidden).toBe(true);
  expect(slots()[0]!.textContent).toBe("✎");
});

test("each note knows the way to where it was written", async () => {
  const story = JSON.parse(festival) as Bundle;
  let checked = 0;
  for (let round = 0; round < 4; round++) {
    localStorage.clear();
    const play = await open(story, noting);
    for (let step = 0; step < 60; step++) {
      const ways = buttons().filter((b) => b.matches(".option, .continue") && b.textContent !== "Send your notes");
      if (ways.length === 0) break;
      ways[(step * 7 + round) % ways.length]!.click();
    }
    // From the page as it is now, and as it is when everything is told at once.
    if (round % 2) await open(story, noting);
    for (const slot of slots()) {
      (slot as HTMLElement & { write: () => void }).write();
      note("x");
    }
    const kept = JSON.parse(Object.entries({ ...localStorage }).find(([key]) => key.endsWith(":notes"))![1] as string);
    for (const { scene, block, path } of kept.notes) {
      const moves = movesOf(path);
      const played = play(moves);
      expect(played.moves).toBe(moves.length);
      expect(played.now).toMatchObject(block ? { scene, block } : { scene });
      checked++;
    }
  }
  expect(checked).toBeGreaterThan(40);
});

test("a story that cannot be read is refused", async () => {
  await expect(load(engine, "{}")).rejects.toThrow();
  const newer = { ...lamp(), continuit: 99 };
  await expect(load(engine, JSON.stringify(newer))).rejects.toThrow();
});

test("shows the same as the engine says, whatever way the sample is played", async () => {
  const story = JSON.parse(festival) as Bundle;
  for (let seed = 1; seed <= 15; seed++) {
    localStorage.clear();
    let random = seed;
    const play = await open(festival);
    const moves: Move[] = [];
    for (let step = 0; step < 200; step++) {
      const { now } = play(moves);
      if (now.type === "ended") break;
      const possible: Move[] =
        now.type === "line"
          ? [{ type: "continue" }]
          : now.type === "choice"
            ? now.options.map((option) => ({ type: "pick", option }))
            : now.type === "roaming"
              ? now.scenes.map((scene) => ({ type: "enter", scene }))
              : [];
      expect(buttons()).toHaveLength(possible.length);
      if (now.type === "roaming") {
        const names = now.scenes.map((s) => story.scenes.find((x) => x.id === s)!.name);
        expect(buttons().map((b) => b.firstChild!.textContent)).toEqual(names);
      }
      random = (random * 48271) % 2147483647;
      const chosen = random % possible.length;
      buttons()[chosen].click();
      moves.push(possible[chosen]);
    }
    expect(id("now").textContent).toBe("The end");
  }
});

const french = {
  name: "Le bac de nuit",
  npc_m: "Marie",
  blk_a: "Eau *noire*, {player}.",
  opt_swim: "Nager",
  scn_dawn: "Fin secrète",
  "emotion:tired": "fatiguée",
  "page:continue": "Continuer",
  "page:back": "Retour",
  "page:language": "Langue",
  "page:player": "Toi",
};

function speakers(languages: string[]) {
  vi.spyOn(navigator, "languages", "get").mockReturnValue(languages);
}

test("a story in one language has nothing to pick", async () => {
  await open(lamp());
  expect(id("language").hidden).toBe(true);
  expect(id("again").textContent).toBe("Start again");
  expect(buttons()[0]!.lang).toBe("en");
});

test("begins in the reader's language, and can go on in another", async () => {
  speakers(["nl", "fr-CA", "en"]);
  const story = { ...lamp(), translations: { ar: {}, fr: french } };
  await open(story);
  const picker = id("language") as HTMLSelectElement;
  expect([...picker.options].map((o) => [o.value, o.textContent])).toEqual([["en", "English"], ["ar", "العربية"], ["fr", "français"]]);
  expect([picker.value, picker.ariaLabel, document.title, document.documentElement.lang]).toEqual(["fr", "Langue", "Le bac de nuit", "fr"]);
  press("Begin");
  expect(said()).toEqual(["Eau noire, Toi."]);
  press("Continuer");
  // What is missing is as the author wrote it, and says so to screen readers.
  expect(id("now").querySelector("p")!.textContent).toBe("What now?");
  expect(id("now").querySelector("p")!.lang).toBe("en");
  press("Nager");
  expect(said().slice(1)).toEqual(["What now?", "Nager", "Marie fatiguée", "You made it."]);

  const pick = (language: string) => {
    picker.value = language;
    picker.dispatchEvent(new Event("change"));
  };
  pick("en");
  expect(said()).toEqual(["<b>Dark</b> water.", "What now?", "Swim", "Mara tired", "You made it."]);
  expect(document.activeElement).toBe(picker);
  pick("ar");
  expect(document.documentElement.dir).toBe("rtl");
  // The next visit is in what was picked, at the same place.
  await open(story);
  expect((id("language") as HTMLSelectElement).value).toBe("ar");
  expect(said()).toHaveLength(5);
});

test("falls back to the author's language", async () => {
  speakers(["nl"]);
  await open({ ...lamp(), language: "es", translations: { fr: french } });
  expect((id("language") as HTMLSelectElement).value).toBe("es");
  expect(id("told").querySelector("p")!.lang).toBe("es");
  expect(buttons()[0]!.lang).toBe("en");
});

test("a name that is half typed survives a change of language", async () => {
  speakers(["en"]);
  const story = {
    ...lamp(({ jetty }) => {
      jetty.blocks[0] = line("blk_a", "Ahoy {player}.");
    }),
    translations: { fr: french },
  };
  await open(story);
  const input = () => id("now").querySelector("input")!;
  expect(input().placeholder).toBe("Player");
  input().value = "Ash";
  const picker = id("language") as HTMLSelectElement;
  picker.value = "fr";
  picker.dispatchEvent(new Event("change"));
  expect([input().value, input().placeholder]).toEqual(["Ash", "Toi"]);
  // It has not been given yet, so the next visit asks for it too.
  await open(story);
  expect(input().placeholder).toBe("Toi");
  input().form!.requestSubmit();
  expect(said()).toEqual(["Eau noire, Toi."]);
});

/** Stands in for the sounds of a browser, which jsdom does not have. */
function listen(isAllowed = () => true) {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const made: { name: string; audio: HTMLAudioElement; isOn: boolean }[] = [];
  const urls: string[] = [];
  URL.createObjectURL = (blob) => `blob:${urls.push((blob as Blob).type)}`;
  const of = (audio: HTMLAudioElement) => made.find((m) => m.audio === audio)!;
  vi.spyOn(globalThis, "Audio").mockImplementation(function (src) {
    const audio = document.createElement("audio");
    made.push({ name: urls[Number(src!.slice(5)) - 1]!, audio, isOn: false });
    return audio;
  });
  vi.spyOn(HTMLMediaElement.prototype, "paused", "get").mockImplementation(function (this: HTMLAudioElement) {
    return !of(this).isOn;
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (this: HTMLAudioElement) {
    if (!isAllowed()) return Promise.reject(new DOMException("", "NotAllowedError"));
    of(this).isOn = true;
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (this: HTMLAudioElement) {
    of(this).isOn = false;
  });
  return {
    made,
    /** What can be heard once everything has faded. */
    playing() {
      vi.advanceTimersByTime(1000);
      return made.filter((m) => m.isOn).map((m) => m.name);
    },
  };
}

const loud: Look = {
  music: { scn_jetty: { file: "sea.mp3" }, scn_dawn: { file: "dawn.mp3" } },
  lines: { blk_a: "voice.ogg" },
  // The type stands for the sound here.
  sounds: { "sea.mp3": "data:audio/sea;base64,AAAA", "dawn.mp3": "data:audio/dawn;base64,AAAA", "voice.ogg": "data:audio/voice;base64,AAAA" },
};

test("plays music and sounds, which the reader can turn off", async () => {
  const sound = listen();
  await open(lamp(), loud);
  // Nothing before the reader did something, as browsers would not allow it.
  expect(said()).toEqual([]);
  expect(sound.playing()).toEqual([]);
  expect(id("now").querySelector("input")).toBeNull();
  press("Begin");
  expect(said()).toEqual(["<b>Dark</b> water."]);
  expect(sound.playing()).toEqual(["audio/sea", "audio/voice"]);
  const [sea, voice] = sound.made;
  expect(sea!.audio.loop).toBe(true);
  // Music makes room for a line, until the line is over.
  expect(sea!.audio.volume).toBeCloseTo(0.35);
  voice!.isOn = false;
  voice!.audio.dispatchEvent(new Event("ended"));
  sound.playing();
  expect(sea!.audio.volume).toBe(1);

  press("Continue");
  expect(sound.playing()).toEqual(["audio/sea"]);
  press("Swim");
  expect(sound.playing()).toEqual(["audio/dawn"]);
  id("back").click();
  expect(sound.playing()).toEqual(["audio/sea"]);

  expect(id("sound").textContent).toBe("Turn sound off");
  id("sound").click();
  expect(sound.playing()).toEqual([]);
  press("Swim");
  expect(sound.playing()).toEqual([]);
  // It stays off the next time.
  await open(lamp(), loud);
  expect(id("sound").textContent).toBe("Turn sound on");
  expect(sound.playing()).toEqual([]);
  id("sound").click();
  expect(sound.playing()).toEqual(["audio/dawn"]);
  vi.useRealTimers();
});

test("music goes on with the story when the browser allows it", async () => {
  let isAllowed = true;
  const sound = listen(() => isAllowed);
  await open(lamp(), loud);
  press("Begin");
  press("Continue");
  sound.made.forEach((m) => (m.isOn = false));
  isAllowed = false;
  await open(lamp(), loud);
  await Promise.resolve();
  expect(sound.playing()).toEqual([]);
  isAllowed = true;
  document.body.click();
  expect(sound.playing()).toEqual(["audio/sea"]);
  vi.useRealTimers();
});

test("a visit has its own music, and a long story keeps what it began with", async () => {
  const sound = listen();
  const story = lamp(({ jetty }) => {
    jetty.blocks = [
      { type: "visit", id: "blk_v", scene: "scn_dawn" },
      ...Array.from({ length: 400 }, (_, i) => line(`blk_n${i}`, `Line ${i}`)),
    ];
  });
  story.scenes.find((s) => s.id === "scn_dawn")!.next = "return";
  await open(story, loud);
  press("Begin");
  expect(sound.playing()).toEqual(["audio/dawn"]);
  press("Continue");
  press("Continue");
  expect(said().at(-1)).toBe("Line 0");
  expect(sound.playing()).toEqual(["audio/sea"]);
  const place = localStorage.key(0)!;
  const kept = JSON.parse(localStorage.getItem(place)!);
  kept.moves = Array.from({ length: 380 }, () => ({ type: "continue" }));
  localStorage.setItem(place, JSON.stringify(kept));
  sound.made.forEach((m) => (m.isOn = false));
  await open(story, loud);
  expect(said().at(-1)).toBe("Line 378");
  expect(sound.playing()).toEqual(["audio/sea"]);
  vi.useRealTimers();
});

test("has nothing about sound without any", async () => {
  await open(lamp(), { sounds: {}, music: { scn_jetty: "silence" } });
  expect(said()).toEqual(["<b>Dark</b> water."]);
  expect(id("sound").hidden).toBe(true);
});

test("starting again is kept before the reader begins", async () => {
  const story = lamp(({ jetty }) => void (jetty.blocks[0] = line("blk_a", "Hello {player}.")));
  await open(story);
  press("Begin");
  press("Continue");
  vi.spyOn(window, "confirm").mockReturnValue(true);
  id("again").click();
  await open(story);
  expect(buttons().map((b) => b.textContent)).toEqual(["Begin"]);

  // Also where what was kept before could not be read.
  const key = localStorage.key(0)!;
  localStorage.setItem(key, JSON.stringify({ moves: [{ type: "strange" }], name: "Ash" }));
  await open(story);
  press("Continue");
  id("again").click();
  await open(story);
  expect(buttons().map((b) => b.textContent)).toEqual(["Begin"]);
});

test("asks for a name that only a translation uses, when it is read in that", async () => {
  speakers(["en"]);
  const story = { ...lamp(), translations: { fr: { blk_a: "Bonjour {player}." } } };
  const pick = (language: string) => {
    const picker = id("language") as HTMLSelectElement;
    picker.value = language;
    picker.dispatchEvent(new Event("change"));
  };
  await open(story);
  expect(id("now").querySelector("#name")).toBeNull();
  pick("fr");
  id("now").querySelector<HTMLInputElement>("#name")!.value = "Ash";
  press("Begin");
  expect(said()).toEqual(["Bonjour Ash."]);

  // Nobody who is on their way has to start again for it.
  localStorage.clear();
  await open(story);
  press("Continue");
  pick("fr");
  expect(said()[0]).toBe("Bonjour Player.");
  await open(story);
  expect(id("now").querySelector("#name")).toBeNull();
  expect(said()[0]).toBe("Bonjour Player.");
});
