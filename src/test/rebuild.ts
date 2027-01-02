/**
 * Rebuilds a story from nothing, using only what is on screen. Works on any
 * page showing the app, so it can also be run inside the real one.
 */

import { fireEvent, within, type BoundFunctions, type queries } from "@testing-library/dom";
import type {
  Block,
  Condition,
  Destination,
  Detail,
  Effect,
  Next,
  Picture,
  Project,
  Scene,
  Speaker,
  World,
} from "../story/model";

type Part = BoundFunctions<typeof queries> & { el: HTMLElement };

const part = (el: HTMLElement): Part => ({ ...within(el), el });

export async function rebuild(original: Project, settle: () => Promise<unknown>) {
  const page = part(document.body);
  const inspector = () => part(page.getByLabelText("Inspector"));
  const { world, scenes, settings } = original;

  const click = async (el: HTMLElement) => {
    el.focus();
    fireEvent.click(el);
    await settle();
  };
  const type = async (el: HTMLElement, value: string | number) => {
    fireEvent.change(el, { target: { value: String(value) } });
    fireEvent.blur(el);
    await settle();
  };
  const press = (within: Part, name: string) => click(within.getByText(name, { selector: "button" }));
  const pick = async (within: Part, label: string, name: string) => {
    const input = within.getByLabelText(label, { selector: "input" });
    fireEvent.click(input);
    await settle();
    fireEvent.change(input, { target: { value: name } });
    await settle();
    const options = [...input.parentElement!.querySelectorAll<HTMLElement>("[role=option]")];
    const option = options.find((o) => o.textContent === name);
    if (!option) throw new Error(`${label} does not offer ${name}`);
    await click(option);
  };
  const flip = async (within: Part, label: string, on: boolean) => {
    const toggle = within.getByLabelText<HTMLInputElement>(label);
    if (toggle.checked !== on) await click(toggle);
  };

  /** Gives a sound to a button's hidden field, and waits until it is there. */
  const sound = async (at: Part, title: string, file: string) => {
    const input = at.getByLabelText<HTMLInputElement>(`${title}: file`);
    Object.defineProperty(input, "files", { value: [new File([file], file)], configurable: true });
    fireEvent.change(input);
    for (let tries = 0; !at.queryByText(file); tries++) {
      if (tries === 100) throw new Error(`${file} was never added`);
      await new Promise((done) => setTimeout(done, 5));
      await settle();
    }
  };

  const picture = async (title: string, { file, description }: Picture) => {
    const input = inspector().getByLabelText<HTMLInputElement>(`${title}: file`);
    const source = new File([file], file, { type: "image/png" });
    Object.defineProperty(input, "files", { value: [source], configurable: true });
    fireEvent.change(input);
    await settle();
    const label = `${title}: description`;
    for (let tries = 0; !inspector().queryByLabelText(label); tries++) {
      if (tries === 100) throw new Error(`${file} was never added`);
      await new Promise((done) => setTimeout(done, 5));
      await settle();
    }
    if (description) await type(inspector().getByLabelText(label), description);
  };

  const names = new Map<string, string>();
  for (const list of Object.values(world) as World[keyof World][]) {
    for (const { id, name } of list) names.set(id, name);
  }
  for (const [id, { name }] of Object.entries(scenes)) names.set(id, name);
  const nameOf = (id: string) => {
    const name = names.get(id);
    if (name === undefined) throw new Error(`${id} is not in the original`);
    return name;
  };
  const stageName = (quest: string, stage: string) =>
    world.quests.find((q) => q.id === quest)!.stages!.find((s) => s.id === stage)!;

  // ---- Conditions and effects ----

  const fact = async (at: Part, c: Exclude<Condition, { of: unknown }>) => {
    const compare = async (sign: string, value: number) => {
      await type(at.getByLabelText("Comparison"), sign);
      await type(at.getByLabelText("Amount"), value);
    };
    const yesNo = (is: boolean) => type(at.getByLabelText("State"), is ? "yes" : "no");
    switch (c.type) {
      case "flag":
        await pick(at, "flag", nameOf(c.flag));
        return yesNo(c.is);
      case "item":
        await pick(at, "item", nameOf(c.item));
        return compare(c.compare, c.value);
      case "stat":
        await pick(at, "stat", nameOf(c.stat));
        return compare(c.compare, c.value);
      case "faction":
        await pick(at, "faction", nameOf(c.faction));
        return compare(c.compare, c.value);
      case "npcStatus":
        await pick(at, "NPC", nameOf(c.npc));
        return type(at.getByLabelText("Status"), c.is);
      case "npcIn":
        await pick(at, "NPC", nameOf(c.npc));
        return pick(at, "area", nameOf(c.area));
      case "areaUnlocked":
        await pick(at, "area", nameOf(c.area));
        return yesNo(c.is);
      case "questStatus":
        await pick(at, "quest", nameOf(c.quest));
        return type(at.getByLabelText("Status"), c.is);
      case "questStage":
        await pick(at, "quest", nameOf(c.quest));
        await type(at.getByLabelText("Comparison"), c.compare);
        return stage(at, c.quest, c.stage);
      case "day":
        return compare(c.compare, c.value);
      case "scenePlayed":
        await pick(at, "scene", nameOf(c.scene));
        return yesNo(c.is);
      case "timesPlayed":
        await pick(at, "scene", nameOf(c.scene));
        return compare(c.compare, c.value);
    }
  };
  const stage = async (at: Part, quest: string, id: string) => {
    const select = at.getByLabelText<HTMLSelectElement>("Stage");
    const option = [...select.options].find((o) => o.text === stageName(quest, id).name)!;
    await type(select, option.value);
  };
  /** `at` finds the element anew, since groups change around it. */
  const condition = async (at: () => HTMLElement, c: Condition): Promise<void> => {
    const first = (label: string) => part(at()).getAllByLabelText(label)[0]!;
    let inner = c;
    if (c.type === "not") {
      await click(part(at()).getAllByText("Not", { selector: "button" })[0]!);
      inner = c.of;
      if (inner.type === "not") throw new Error("The samples have no double negatives");
    }
    await type(first("Condition type"), inner.type);
    if (inner.type === "all" || inner.type === "any" || inner.type === "atLeast") {
      const group = () => at().children[1]!.firstElementChild as HTMLElement;
      for (let i = 1; i < inner.of.length; i++) {
        await click(group().lastElementChild as HTMLElement);
      }
      for (const [index, member] of inner.of.entries()) {
        await condition(() => group().children[index] as HTMLElement, member);
      }
      if (inner.type === "atLeast") await type(first("How many"), inner.count);
    } else if (inner.type !== "not") {
      await fact(part(at()), inner);
    }
  };
  const underLegend = (within: Part, legend: string) => () =>
    within.getByText(legend, { selector: "legend" }).nextElementSibling as HTMLElement;

  const effects = async (within: Part, list: Effect[]) => {
    for (const effect of list) {
      await press(within, "Add effect");
      const types = within.getAllByLabelText("Effect type");
      await type(types.at(-1)!, effect.type);
      const latest = within.getAllByLabelText("Effect type").at(-1)!;
      const at = part(latest.parentElement!.parentElement!);
      switch (effect.type) {
        case "setFlag":
          await pick(at, "flag", nameOf(effect.flag));
          await type(at.getByLabelText("State"), effect.value ? "yes" : "no");
          break;
        case "giveItem":
        case "takeItem":
          await pick(at, "item", nameOf(effect.item));
          await type(at.getByLabelText("How many"), effect.count);
          break;
        case "adjustStat":
          await pick(at, "stat", nameOf(effect.stat));
          await type(at.getByLabelText("Amount"), effect.by);
          break;
        case "adjustFaction":
          await pick(at, "faction", nameOf(effect.faction));
          await type(at.getByLabelText("Amount"), effect.by);
          break;
        case "moveNpc":
          await pick(at, "NPC", nameOf(effect.npc));
          await pick(at, "area", effect.to ? nameOf(effect.to) : "Nowhere");
          break;
        case "setNpcStatus":
          await pick(at, "NPC", nameOf(effect.npc));
          await type(at.getByLabelText("Status"), effect.status);
          break;
        case "setAreaUnlocked":
          await pick(at, "area", nameOf(effect.area));
          await type(at.getByLabelText("State"), effect.unlocked ? "yes" : "no");
          break;
        case "setQuestStatus":
          await pick(at, "quest", nameOf(effect.quest));
          await type(at.getByLabelText("Status"), effect.status);
          break;
        case "setQuestStage":
          await pick(at, "quest", nameOf(effect.quest));
          await stage(at, effect.quest, effect.stage);
          break;
        case "advanceDay":
          await type(at.getByLabelText("Days"), effect.by);
      }
    }
  };

  // ---- Blocks ----

  const places = {
    unset: "Not decided yet",
    continue: "Next block",
    leave: "Free roam",
    return: "Return from the visit",
    ending: "The story ends",
  };
  const link = (within: Part, label: string, to: Destination | Next = "unset") =>
    pick(within, label, typeof to === "object" ? nameOf(to.scene) : places[to]);
  const speakerName = (speaker: Speaker) =>
    typeof speaker === "object" ? nameOf(speaker.npc) : { narrator: "Narrator", player: "Player" }[speaker];

  const block = async (block: Block) => {
    await click(inspector().getByLabelText(`Add ${block.type}`));
    const at = part(inspector().getByLabelText("Blocks").lastElementChild as HTMLElement);
    switch (block.type) {
      case "dialogue":
        await pick(at, "Speaker", speakerName(block.speaker));
        await type(at.getByLabelText("Line"), block.text);
        if (block.emotion) await type(at.getByLabelText("Emotion"), block.emotion);
        if (block.presence) await type(at.getByLabelText("How they take part"), block.presence);
        if (block.sound) await sound(at, "Sound", block.sound);
        if (block.when) {
          await press(at, "Add a condition for this line");
          await condition(underLegend(at, "Only if"), block.when);
        }
        break;
      case "trigger":
        await click(at.getByLabelText("Remove effect"));
        await effects(at, block.effects);
        if (block.when) {
          await press(at, "Add a condition for this trigger");
          await condition(underLegend(at, "Only if"), block.when);
        }
        break;
      case "choice":
        if (block.prompt) await type(at.getByLabelText("Prompt"), block.prompt);
        for (const [index, option] of block.options.entries()) {
          // A new choice has room for two.
          if (index >= 2) await press(at, "Add option");
          const li = part(at.getByLabelText("Options").children[index] as HTMLElement);
          await type(li.getByLabelText(`Option ${index + 1}`), option.text);
          await link(li, "Leads to", option.to);
          if (option.when) {
            await press(li, "Add a condition");
            await condition(underLegend(li, "Only offered if"), option.when);
          }
          if (option.once) await click(li.getByLabelText("Goes away once picked"));
          await effects(li, option.effects ?? []);
        }
        for (let i = block.options.length; i < 2; i++) {
          await click(at.getByLabelText(`Remove option ${block.options.length + 1}`));
        }
        // The last one is empty when it is for any other answer.
        if (block.typed) await click(at.getByLabelText("The player types the answer"));
        if (block.keep) await pick(at, "Remember what they type as", nameOf(block.keep));
        if (block.timeLimit) {
          const { seconds, option } = block.timeLimit;
          await press(at, "Add a time limit");
          await type(at.getByLabelText("Seconds"), seconds);
          const limit = at.getByLabelText<HTMLSelectElement>("When time is up, pick");
          await type(limit, limit.options[block.options.findIndex((o) => o.id === option)]!.value);
        }
        break;
      case "check":
        for (const [index, branch] of block.branches.entries()) {
          if (index >= 1) await press(at, "Add branch");
          const li = part(at.getByLabelText("Branches").children[index] as HTMLElement);
          await condition(underLegend(li, "If"), branch.when);
          await link(li, "Leads to", branch.to);
        }
        await link(at, "Otherwise", block.otherwise);
        break;
      case "chance":
        for (const [index, outcome] of block.outcomes.entries()) {
          if (index >= 2) await press(at, "Add outcome");
          const li = part(at.getByLabelText("Outcomes").children[index] as HTMLElement);
          await type(li.getByRole("textbox", { name: "Chance" }), outcome.weight);
          await link(li, "Leads to", outcome.to);
          await effects(li, outcome.effects ?? []);
        }
        if (block.when) {
          await press(at, "Add a condition for this chance");
          await condition(underLegend(at, "Only if"), block.when);
        }
        break;
      case "visit":
        await pick(at, "Scene to visit", nameOf(block.scene!));
        if (block.when) {
          await press(at, "Add a condition for this visit");
          await condition(underLegend(at, "Only if"), block.when);
        }
    }
  };

  const availability = async ({ when, until }: NonNullable<Scene["open"]>) => {
    if (when) {
      await press(inspector(), "Only open when…");
      await condition(underLegend(inspector(), "Opens when"), when);
    }
    if (until) {
      await press(inspector(), "Close for good when…");
      await condition(underLegend(inspector(), "Closes for good when"), until);
    }
  };

  // ---- Everything has a name before anything refers to it ----

  const drawer = part(page.getByLabelText("Project and world"));
  const reveal = async (section: string) => {
    const heading = drawer.getByText(section).closest("button")!;
    if (heading.getAttribute("aria-expanded") === "false") await click(heading);
  };
  const details = async (list: Detail[] = []) => {
    for (const [index, { name, text }] of list.entries()) {
      // What others have too is offered by name.
      const offered = inspector().queryByRole("button", { name });
      if (offered) await click(offered);
      else {
        await press(inspector(), "Add a detail");
        await type(inspector().getByLabelText(`Name of detail ${index + 1}`), name);
      }
      await type(inspector().getByLabelText(name), text);
    }
  };
  const make = async (section: string, noun: string, list: { name: string; notes?: string; details?: Detail[] }[]) => {
    if (list.length > 0) await reveal(section);
    for (const { name, notes, details: own } of list) {
      await press(drawer, `New ${noun}`);
      await type(inspector().getByLabelText("Name"), name);
      if (notes) await type(inspector().getByLabelText("Notes"), notes);
      await details(own);
    }
  };
  // Things of different kinds may share a name.
  const go = (kind: keyof World | "scenes", name: string) => {
    const rows = drawer.getAllByTitle(name).filter((row) => row.dataset.kind === kind);
    if (rows.length !== 1) throw new Error(`${rows.length} ${kind} are called ${name}`);
    return click(rows[0]!);
  };

  await click(page.getByTitle("Project settings"));
  await type(inspector().getByLabelText("Name"), settings.name);
  if (settings.lastDay !== undefined) {
    await flip(inspector(), "Day counter", true);
    await type(inspector().getByLabelText("Last day"), settings.lastDay);
  }
  if (settings.playerName) await type(inspector().getByLabelText("Player’s name"), settings.playerName);
  if (settings.language) await type(inspector().getByLabelText("Written in"), settings.language);
  const { theme, lettering, accent, cover, notes, status, endings } = settings.page ?? {};
  if (theme) await type(inspector().getByLabelText("Colours"), theme);
  if (lettering) await type(inspector().getByLabelText("Lettering"), lettering);
  if (accent) await type(inspector().getByLabelText("Accent"), accent);
  if (cover) await picture("Cover", cover);
  if (status) await flip(inspector(), "Show readers what they have", true);
  if (endings) await flip(inspector(), "Count the endings they find", true);
  if (notes) await flip(inspector(), "Let readers leave notes", true);

  await make("Areas", "area", world.areas);
  await make("Main story", "chapter", world.chapters);
  await make("Side quests", "quest", world.quests);
  await make("NPCs", "NPC", world.npcs);
  await make("Items", "item", world.items);
  await make("Factions", "faction", world.factions);
  await make("Stats", "stat", world.stats);
  await make("Global flags", "flag", world.flags);
  await make("Rules", "rule", world.rules);
  await make("Wordings", "wording", world.wordings);
  await make("Remembered answers", "answer", world.answers);
  for (const { name, start } of world.answers) {
    await go("answers", name);
    await type(inspector().getByLabelText("Until the player answers, it says"), start ?? "");
  }
  await make("Tags", "tag", world.tags);
  for (const { name, color } of world.tags) {
    await go("tags", name);
    await click(inspector().getByRole("radio", { name: new RegExp(color, "i") }));
  }

  // A new project comes with one scene, which serves as the start.
  const start = scenes[settings.start!]!;
  await go("scenes", "Opening");
  await type(inspector().getByLabelText("Name"), start.name);
  await make(
    "Main story",
    "scene",
    Object.values(scenes)
      .filter((scene) => scene !== start)
      .map(({ name }) => ({ name })),
  );

  // ---- Details ----

  for (const area of world.areas) {
    await go("areas", area.name);
    await flip(inspector(), "Unlocked from the start", area.unlocked);
  }
  for (const npc of world.npcs) {
    await go("npcs", npc.name);
    if (npc.area) await pick(inspector(), "Starts in", nameOf(npc.area));
    if (npc.status) await type(inspector().getByLabelText("Starts out"), npc.status);
  }
  for (const { name, portrait } of world.npcs) {
    if (!portrait) continue;
    await go("npcs", name);
    await picture("Portrait", portrait);
  }
  for (const kind of ["items", "stats", "factions"] as const) {
    for (const { name, hidden } of world[kind]) {
      if (!hidden) continue;
      await go(kind, name);
      await flip(inspector(), "Readers of the web page can see this", false);
    }
  }
  for (const item of world.items) {
    await go("items", item.name);
    await type(inspector().getByLabelText("Player starts with"), item.start ?? 0);
    await type(inspector().getByLabelText("Most they can hold"), item.max);
  }
  for (const kind of ["factions", "stats"] as const) {
    for (const score of world[kind]) {
      await go(kind, score.name);
      await type(inspector().getByLabelText("Lowest"), score.min);
      await type(inspector().getByLabelText("Starts at"), score.start);
      await type(inspector().getByLabelText("Highest"), score.max);
    }
  }
  for (const flag of world.flags) {
    await go("flags", flag.name);
    await flip(inspector(), "On from the start", flag.start ?? false);
  }
  for (const quest of world.quests) {
    await go("quests", quest.name);
    for (const [index, { name }] of (quest.stages ?? []).entries()) {
      await press(inspector(), "Add stage");
      await type(inspector().getByLabelText(`Stage ${index + 1}`), name);
    }
  }
  for (const quest of world.quests) {
    await go("quests", quest.name);
    await availability(quest.availability ?? {});
  }

  for (const scene of Object.values(scenes)) {
    await go("scenes", scene.name);
    if (scene.notes) await type(inspector().getByLabelText("Notes"), scene.notes);
    await details(scene.details);
    // New scenes join the chapter of the one before.
    await pick(inspector(), "chapter", scene.chapter ? nameOf(scene.chapter) : "None");
    await pick(inspector(), "quest", scene.quest ? nameOf(scene.quest) : "None");
    for (const tag of scene.tags ?? []) await pick(inspector(), "Add a tag", nameOf(tag));
    if (scene.area) await pick(inspector(), "area", nameOf(scene.area));
    if (scene.presence) await type(inspector().getByLabelText("How NPCs take part"), scene.presence);
    if (scene.open) {
      await flip(inspector(), "Player can walk in", true);
      if (scene.repeatable) await flip(inspector(), "Can be played again", true);
      await availability(scene.open);
    }
    if (scene.picture) await picture("Picture", scene.picture);
    if (scene.music === "silence") await type(inspector().getByLabelText("Music"), "silence");
    else if (scene.music) await sound(inspector(), "Music", scene.music.file);
    for (const each of scene.blocks) await block(each);
    await link(inspector(), "After the last block", scene.next);
  }

  for (const { name, varies, cases = [], text = "" } of world.wordings) {
    await go("wordings", name);
    if (varies) {
      await type(inspector().getByLabelText("It changes"), varies);
      // Those that were there are its first two texts.
      for (let i = 2; i < cases.length; i++) await press(inspector(), "Add another text");
      for (const [i, one] of cases.entries()) await type(inspector().getByLabelText(`Text ${i + 1}`), one.text ?? "");
      continue;
    }
    // There is one to begin with.
    for (let i = 1; i < cases.length; i++) await press(inspector(), "Add another case");
    if (cases.length === 0) await click(inspector().getByLabelText("Remove case 1"));
    const list = () => within(inspector().getByLabelText("Cases")).queryAllByRole("listitem");
    for (const [i, one] of cases.entries()) {
      await condition(underLegend(part(list()[i]!), "If"), one.when!);
      await type(part(list()[i]!).getByLabelText("It says"), one.text ?? "");
    }
    await type(inspector().getByLabelText(cases.length > 0 ? "Otherwise it says" : "It always says"), text);
  }

  // Last, because the scenes that end the story have to be known.
  for (const { name, must, at = "anytime", when } of world.rules) {
    await go("rules", name);
    await type(inspector().getByLabelText("This"), must);
    const counts = typeof at === "string" ? at : "scene" in at ? "scene" : "ending";
    await type(inspector().getByLabelText("Where it counts"), counts);
    if (typeof at === "object") {
      if ("scene" in at) await pick(inspector(), "Scene", nameOf(at.scene));
      else await pick(inspector(), "Ending", nameOf(at.ending));
    }
    const legend = { never: "What must never happen", always: "What must always be true", possible: "What must be possible" };
    await condition(underLegend(inspector(), legend[must]), when);
  }

  // Only the emotions in their lines are offered.
  for (const { name, moods = [] } of world.npcs) {
    if (moods.length > 0) await go("npcs", name);
    for (const { emotion, file } of moods) {
      const input = inspector().getByLabelText<HTMLInputElement>(`Portrait for ${emotion}: file`);
      Object.defineProperty(input, "files", { value: [new File([file], file, { type: "image/png" })], configurable: true });
      fireEvent.change(input);
      for (let tries = 0; !inspector().queryByLabelText(`Remove the portrait for ${emotion}`); tries++) {
        if (tries === 100) throw new Error(`${file} was never added`);
        await new Promise((done) => setTimeout(done, 5));
        await settle();
      }
    }
  }
}

/**
 * Gives a rebuilt story the IDs of the original, matching things by name and
 * by place, so that the two can be compared. Positions are left out.
 */
export function withOriginalIds(original: Project, rebuilt: Project): unknown {
  const ids = new Map<string, string>();
  const byPlace = (from: { id: string }[] = [], to: { id: string }[] = []) =>
    to.forEach(({ id }, index) => ids.set(id, from[index]?.id ?? "?"));
  for (const kind of Object.keys(original.world) as (keyof World)[]) {
    for (const made of rebuilt.world[kind]) {
      const same = (original.world[kind] as typeof made[]).find((e) => e.name === made.name);
      ids.set(made.id, same?.id ?? "?");
    }
  }
  for (const wording of rebuilt.world.wordings) {
    byPlace(original.world.wordings.find((w) => w.name === wording.name)?.cases, wording.cases);
  }
  for (const quest of rebuilt.world.quests) {
    byPlace(original.world.quests.find((q) => q.name === quest.name)?.stages, quest.stages);
  }
  for (const [id, scene] of Object.entries(rebuilt.scenes)) {
    const [sameId, same] =
      Object.entries(original.scenes).find(([, s]) => s.name === scene.name) ?? [];
    ids.set(id, sameId ?? "?");
    byPlace(same?.blocks, scene.blocks);
    scene.blocks.forEach((block, index) => {
      const from = same?.blocks[index];
      if (block.type === "choice" && from?.type === "choice") byPlace(from.options, block.options);
      if (block.type === "check" && from?.type === "check") byPlace(from.branches, block.branches);
      if (block.type === "chance" && from?.type === "chance") byPlace(from.outcomes, block.outcomes);
    });
  }
  const { settings, world, scenes } = rebuilt;
  return JSON.parse(
    JSON.stringify({ settings, world, scenes }).replace(
      /"([a-z]{3}_[a-z0-9_-]+)"/g,
      (whole, id: string) => (ids.has(id) ? `"${ids.get(id)}"` : whole),
    ),
  );
}
