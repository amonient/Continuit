import { mockIPC } from "@tauri-apps/api/mocks";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { editor } from "./editor/editor";
import { blank, desktop, show } from "./test/desktop";
import type { DialogueBlock } from "./story/model";
import { readProject, samples } from "./test/samples";

const inspector = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const drawer = () => within(screen.getByRole("navigation", { name: "Project and world" }));

describe("Projects", () => {
  it("creates one, and offers it again later", async () => {
    render(<App />);
    await userEvent.type(screen.getByLabelText("Name"), "My story");
    await userEvent.click(screen.getByRole("button", { name: "Create project" }));
    expect(await screen.findByRole("button", { name: "My story" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Close project" }));
    expect(await screen.findByRole("button", { name: /^My story\s*C:/ })).toBeTruthy();
  });

  it("says why one cannot be opened", async () => {
    localStorage.setItem("continuit.recent", JSON.stringify([{ path: "C:\\Gone", name: "Gone" }]));
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: /^Gone/ }));
    expect((await screen.findByRole("alert")).textContent).toContain("Not a project.");
  });

  it("opens a copy of a sample, and the tutorial", async () => {
    desktop.disk = blank;
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "Start the tutorial" }));
    await userEvent.click(screen.getByRole("button", { name: /^The Lantern Festival/ }));
    await screen.findByRole("button", { name: "Close project" });
    expect(desktop.asked).toEqual(["guide", "hub"]);
    expect(editor.state.path).toBe("C:\\Documents\\hub");
  });

  it("waits for an import that is going on, and can try again when it fails", async () => {
    render(<App />);
    const file = new File([":: StoryTitle\nThe Mill\n\n:: Start\nA mill."], "mill.twee");
    await userEvent.upload(screen.getByLabelText("Twine file"), file, { applyAccept: false });
    await screen.findByDisplayValue("The Mill");
    desktop.failure = { kind: "other", message: "The disk is full.", files: [] };
    fireEvent.click(screen.getByRole("button", { name: "Import" }));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Cancel" }).disabled).toBe(true);
    // As Escape does.
    act(() => screen.getByRole<HTMLDialogElement>("dialog").close());
    expect(screen.getByRole("dialog", { name: "Import from Twine" })).toBeTruthy();
    expect((await screen.findByRole("alert")).textContent).toContain("The disk is full.");
    desktop.failure = null;
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    await screen.findByRole("dialog", { name: "The Mill is imported" });
    expect(desktop.imports).toHaveLength(1);
  });

  it("imports a Twine story, and says what is left to do", async () => {
    render(<App />);
    const choose = (...parts: string[]) => {
      const file = new File(parts, "mill.twee");
      return userEvent.upload(screen.getByLabelText("Twine file"), file, { applyAccept: false });
    };
    await choose("Not a story");
    expect((await screen.findByRole("alert")).textContent).toContain("There is no Twine story in mill.twee.");

    await choose(":: StoryTitle\nThe Mill\n\n:: Start\nA mill. [[Go in->Hall]]\n\n:: Hall\nIt is dark.(random: 1,100)");
    expect(await screen.findByDisplayValue("The Mill")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Import" }));

    const report = within(await screen.findByRole("dialog", { name: "The Mill is imported" }));
    expect(report.getByText(/It has 2 scenes. 1 thing did not carry over./)).toBeTruthy();
    expect(editor.state.path).toBe("C:\\Documents\\The Mill");
    expect(editor.state.save.state).toBe("saved");
    expect(Object.values(desktop.imports[0]!.scenes).map(({ name }) => name)).toEqual(["Start", "Hall"]);
    await userEvent.click(report.getByRole("button", { name: "Hall" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(inspector().getByDisplayValue("Hall")).toBeTruthy();
    expect(inspector().getByDisplayValue(/Chance: \(random: 1,100\)/)).toBeTruthy();
  });

  it("says so when the story engine does not answer", async () => {
    mockIPC(() => {
      throw new Error("no engine");
    });
    render(<App />);
    await screen.findByText("Story engine unavailable. Restart Continuit.");
  });
});

describe("Choosing something that is not there any more", () => {
  it.each([
    { kind: "scenes", id: "scn_gone" },
    { kind: "npcs", id: "npc_gone" },
    { kind: "translation", language: "fr" },
  ] as const)("changes nothing: $kind", (gone) => {
    show(blank);
    const { selection, highlight } = editor.state;
    act(() => editor.select(gone));
    expect(editor.state.selection).toEqual(selection);
    expect(editor.state.highlight).toEqual(highlight);
  });
});

describe("What leads to the start scene", () => {
  it("includes the project settings, and opens them", async () => {
    const project = readProject(samples.linear);
    show(project);
    act(() => editor.select({ kind: "scenes", id: project.settings.start! }));
    const links = within(inspector().getByRole("region", { name: "Leads here" }));
    await userEvent.click(links.getByRole("button", { name: "Project settings" }));
    expect(inspector().getByRole("heading", { name: "Project settings" })).toBeTruthy();
    expect(editor.state.selection).toEqual({ kind: "project" });
    expect(editor.state.highlight).toBeNull();
  });
});

describe("Editing", () => {
  it("puts the cursor where a new line is written", async () => {
    show(blank);
    await userEvent.click(inspector().getByRole("button", { name: "Add dialogue" }));
    await userEvent.keyboard("All aboard!");
    expect(inspector().getByLabelText("Line")).toHaveProperty("value", "All aboard!");
  });

  it("renames without touching anything that refers to it", async () => {
    const project = readProject(samples.linear);
    show(project);
    await userEvent.click(drawer().getByRole("button", { name: /^NPCs/ }));
    await userEvent.click(drawer().getByRole("button", { name: "Ines" }));
    const name = inspector().getByLabelText("Name");
    await userEvent.clear(name);
    await userEvent.type(name, "Inês");

    const now = editor.state.project!;
    expect(now.world.npcs.find((n) => n.id === "npc_ines")!.name).toBe("Inês");
    expect(now.scenes).toBe(project.scenes);
    await userEvent.click(drawer().getByRole("button", { name: "Platform nine" }));
    expect(inspector().getAllByDisplayValue("Inês").length).toBeGreaterThan(0);
  });

  it("warns when two things share a name", async () => {
    show(readProject(samples.linear));
    const name = inspector().getByLabelText("Name");
    await userEvent.clear(name);
    await userEvent.type(name, "dawn");
    expect(inspector().getByText(/Another scene has this name/)).toBeTruthy();
  });

  it("undoes a burst of typing in one step, and brings it back", async () => {
    show(blank);
    const name = inspector().getByLabelText<HTMLInputElement>("Name");
    await userEvent.type(name, " night");
    expect(name.value).toBe("Opening night");
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(name.value).toBe("Opening");
    await userEvent.keyboard("{Control>}y{/Control}");
    expect(name.value).toBe("Opening night");
  });

  it("leaves what is typed in a search box to the box", async () => {
    show(blank);
    const name = () => editor.state.project!.scenes["scn_first"]!.name;
    const undo = (key = "z") => fireEvent.keyDown(document.activeElement!, { key, ctrlKey: true });
    await userEvent.type(inspector().getByLabelText("Name"), "!");
    const search = drawer().getByRole("searchbox");
    await userEvent.click(search);
    // Nothing is typed yet, so there is only the story to undo.
    expect(undo()).toBe(false);
    expect(name()).toBe("Opening");
    expect(undo("y")).toBe(false);
    expect(name()).toBe("Opening!");

    await userEvent.type(search, "door");
    // The browser does it.
    expect([undo(), undo("y"), name()]).toEqual([true, true, "Opening!"]);
    act(() => editor.edit((p) => void (p.scenes["scn_first"]!.name = "Gate")));
    expect([undo(), name()]).toEqual([false, "Opening!"]);
    await userEvent.type(search, "s");
    await userEvent.click(inspector().getByLabelText("Name"));
    expect([undo(), name()]).toEqual([false, "Opening"]);
  });

  it("undoes nothing behind a dialog", async () => {
    show(blank);
    act(() => editor.edit((p) => void (p.scenes["scn_first"]!.name = "Gate")));
    await userEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(editor.state.project!.scenes["scn_first"]!.name).toBe("Gate");
  });

  it("lets text be dropped in a line, and blocks between blocks", () => {
    const line = (id: string) => ({ type: "dialogue", id, speaker: "narrator", text: id }) as DialogueBlock;
    show({ ...blank, scenes: { scn_first: { name: "Opening", blocks: [line("blk_a"), line("blk_b")] } } });
    const dropped = () => fireEvent.drop(inspector().getAllByLabelText("Line")[1]!);
    // Nobody stops what the browser does with it.
    expect(dropped()).toBe(true);
    const dataTransfer = { setData() {}, setDragImage() {} };
    fireEvent.dragStart(inspector().getAllByTitle("Drag to move")[0]!, { dataTransfer });
    fireEvent.dragOver(inspector().getAllByLabelText("Line")[1]!, { clientY: 10 });
    expect(dropped()).toBe(false);
    expect(editor.state.project!.scenes["scn_first"]!.blocks.map(({ id }) => id)).toEqual(["blk_b", "blk_a"]);
  });

  it("undoes numbers while they are being typed", async () => {
    show(readProject(samples["every feature"]));
    act(() => editor.select({ kind: "items", id: "itm_rope" }));
    const most = inspector().getByLabelText<HTMLInputElement>("Most they can hold");
    await userEvent.clear(most);
    expect(most.value).toBe("");
    expect(editor.state.project!.world.items[0]!.max).toBe(3);
    await userEvent.type(most, "12");
    expect(editor.state.project!.world.items[0]!.max).toBe(12);
    await userEvent.keyboard("{Control>}z{/Control}");
    expect(most.value).toBe("3");
  });

  it("makes something new from a picker, as one step", async () => {
    show(blank);
    await userEvent.click(inspector().getByRole("button", { name: "Add trigger" }));
    await userEvent.click(inspector().getByRole("combobox", { name: "flag" }));
    await userEvent.keyboard("Bell rang{Enter}");
    const { project } = editor.state;
    expect(project!.world.flags.map((f) => f.name)).toEqual(["Bell rang"]);
    expect(project!.scenes["scn_first"]!.blocks[0]).toMatchObject({
      effects: [{ type: "setFlag", flag: project!.world.flags[0]!.id }],
    });
    act(() => editor.undo());
    expect(editor.state.project!.world.flags).toEqual([]);
  });

  it("makes a scene to visit that comes back, as one step", async () => {
    show(blank);
    await userEvent.click(inspector().getByRole("button", { name: "Add visit" }));
    await userEvent.click(inspector().getByRole("combobox", { name: "Scene to visit" }));
    await userEvent.keyboard("The shop{Enter}");
    const scenes = () => Object.values(editor.state.project!.scenes);
    expect(scenes().find((s) => s.name === "The shop")).toMatchObject({ next: "return" });
    expect(inspector().queryByText(/never returns/)).toBeNull();
    act(() => editor.undo());
    expect(scenes()).toHaveLength(1);
  });

  it("says when a visited scene does not come back, and puts it right", async () => {
    show(blank);
    act(() =>
      editor.edit((p) => {
        p.scenes["scn_shop"] = { name: "The shop", blocks: [], next: "leave" };
        p.layout.scenes["scn_shop"] = { x: 0, y: 0 };
        p.scenes["scn_first"]!.blocks = [{ type: "visit", id: "blk_v", scene: "scn_shop" }];
      }),
    );
    expect(inspector().getByText(/“The shop” never returns from a visit/)).toBeTruthy();
    expect(inspector().getByText(/Play never gets here/)).toBeTruthy();
    await userEvent.click(inspector().getByRole("button", { name: "Make it return" }));
    expect(editor.state.project!.scenes["scn_shop"]!.next).toBe("return");
    expect(inspector().queryByText(/never returns/)).toBeNull();
  });

  it("lets a scene that visits itself return", async () => {
    show(blank);
    act(() => editor.edit((p) => void (p.scenes["scn_first"]!.blocks = [{ type: "visit", id: "blk_v" }])));
    await userEvent.click(inspector().getByRole("combobox", { name: "Scene to visit" }));
    await userEvent.click(inspector().getByRole("option", { name: "Opening" }));
    const scene = () => editor.state.project!.scenes["scn_first"]!;
    expect(scene()).toMatchObject({ next: "return", blocks: [{ scene: "scn_first" }] });
    act(() => editor.undo());
    expect(scene()).toEqual({ name: "Opening", blocks: [{ type: "visit", id: "blk_v" }] });
  });

  it("shows the names of values where the story has IDs", async () => {
    const project = readProject(samples.linear);
    show(project);
    const text = () => {
      const block = editor.state.project!.scenes["scn_platform"]!.blocks[0]!;
      return block.type === "dialogue" ? block.text : "";
    };
    const line = () => inspector().getAllByLabelText<HTMLTextAreaElement>("Line")[0]!;
    await userEvent.clear(line());
    // In braces, userEvent takes two for one.
    await userEvent.type(line(), "Your {{sealed LETTER} here");
    expect(line().value).toBe("Your {Sealed letter} here");
    expect(text()).toBe("Your {itm_letter} here");

    // The name follows, and the story stays as it is.
    act(() => editor.edit((p) => void (p.world.items[0]!.name = "Note")));
    expect(line().value).toBe("Your {Note} here");

    line().setSelectionRange(0, 4);
    await userEvent.click(inspector().getByRole("button", { name: "Bold" }));
    await userEvent.keyboard("{Control>}i{/Control}");
    expect(text()).toBe("***Your*** {itm_letter} here");
    await userEvent.keyboard("{Control>}b{/Control}");
    expect(text()).toBe("*Your* {itm_letter} here");

    line().setSelectionRange(line().value.length, line().value.length);
    await userEvent.click(inspector().getByRole("combobox", { name: "Insert a value" }));
    await userEvent.keyboard("player{Enter}");
    expect(text()).toBe("*Your* {itm_letter} here{player}");
    expect(document.activeElement).toBe(line());
  });

  it("copies blocks into another scene, and not into another project", async () => {
    show(readProject(samples.linear));
    const blocks = (scene: string) => editor.state.project!.scenes[scene]!.blocks;
    const first = within(inspector().getByRole("listitem", { name: "Dialogue, block 1" }));
    await userEvent.click(first.getByRole("button", { name: "Copy block" }));
    act(() => editor.select({ kind: "scenes", id: "scn_carriage" }));
    const before = blocks("scn_carriage");
    await userEvent.click(inspector().getByRole("button", { name: "Paste dialogue" }));
    const pasted = blocks("scn_carriage").at(-1)!;
    expect(blocks("scn_carriage").slice(0, -1)).toEqual(before);
    expect(pasted).toEqual({ ...blocks("scn_platform")[0], id: pasted.id });
    expect(pasted.id).not.toBe(blocks("scn_platform")[0]!.id);
    // With its translations, in the same step.
    const original = blocks("scn_platform")[0]!.id;
    act(() => editor.edit((p) => void (p.translations = { fr: { texts: { [original]: { from: "x", to: "Le quai" } } } })));
    await userEvent.click(inspector().getByRole("button", { name: "Paste dialogue" }));
    expect(editor.state.project!.translations!.fr!.texts[blocks("scn_carriage").at(-1)!.id]!.to).toBe("Le quai");
    act(() => editor.undo());
    expect(Object.keys(editor.state.project!.translations!.fr!.texts)).toEqual([original]);
    expect(blocks("scn_carriage").at(-1)).toEqual(pasted);

    await userEvent.click(inspector().getByRole("button", { name: "Copy all blocks" }));
    expect(inspector().getByRole("button", { name: `Paste ${before.length + 1} blocks` })).toBeTruthy();
    act(() => editor.open("C:\\Stories\\Other", blank));
    expect(inspector().queryByRole("button", { name: /^Paste/ })).toBeNull();
  });

  it("adds a picture to a scene, and says when one is gone", async () => {
    const project = readProject(samples.linear);
    show(project);
    const picture = () => editor.state.project!.scenes["scn_platform"]!.picture;
    const sea = new File(["x"], "sea.png", { type: "image/png" });
    await userEvent.upload(inspector().getByLabelText("Picture: file"), sea);
    const description = await inspector().findByLabelText("Picture: description");
    expect(Object.keys(desktop.pictures)).toEqual(["sea.png"]);
    await userEvent.type(description, "The sea");
    expect(picture()).toEqual({ file: "sea.png", description: "The sea" });
    expect(inspector().getByAltText("The sea").getAttribute("src")).toBe(desktop.pictures["sea.png"]);
    await userEvent.click(inspector().getByRole("button", { name: "Remove" }));
    expect(picture()).toBeUndefined();

    act(() => editor.edit((p) => void (p.scenes["scn_platform"]!.picture = { file: "gone.png" })));
    expect(await inspector().findByText(/^gone.png is gone/)).toBeTruthy();
  });

  it("gives a scene music and a line a sound, and plays them", async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue();
    show(readProject(samples.linear));
    const scene = () => editor.state.project!.scenes["scn_platform"]!;
    const sound = (name: string) => new File(["x"], name);
    await userEvent.upload(inspector().getByLabelText("Music: file"), sound("rain.mp3"));
    await inspector().findByRole("option", { name: "rain.mp3" });
    expect(scene().music).toEqual({ file: "rain.mp3" });
    expect(desktop.sounds["rain.mp3"]).toBe("data:audio/mpeg;base64,eA==");

    await userEvent.click(inspector().getByRole("button", { name: "Play" }));
    await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
    await userEvent.click(inspector().getByRole("button", { name: "Stop" }));
    expect(pause).toHaveBeenCalled();
    await userEvent.selectOptions(inspector().getByLabelText("Music"), "Silence");
    expect(scene().music).toBe("silence");
    await userEvent.selectOptions(inspector().getByLabelText("Music"), "Keep what is playing");
    expect(scene().music).toBeUndefined();

    const first = scene().blocks.findIndex((b) => b.type === "dialogue");
    const line = () => scene().blocks[first] as DialogueBlock;
    await userEvent.upload(inspector().getAllByLabelText("Sound: file")[0]!, sound("bell.ogg"));
    await inspector().findByText("bell.ogg");
    expect(line().sound).toBe("bell.ogg");
    desktop.sounds = {};
    await userEvent.click(inspector().getByRole("button", { name: "Play" }));
    expect((await inspector().findByRole("alert")).textContent).toMatch(/^bell.ogg is gone/);
    await userEvent.click(inspector().getByRole("button", { name: "Remove sound" }));
    expect(line().sound).toBeUndefined();
    vi.restoreAllMocks();
  });

  it("changes the look of the web page", async () => {
    show(blank);
    act(() => editor.select({ kind: "project" }));
    const page = () => editor.state.project!.settings.page;
    await userEvent.selectOptions(inspector().getByLabelText("Colours"), "Forest");
    fireEvent.change(inspector().getByLabelText("Accent"), { target: { value: "#ff8800" } });
    expect(page()).toEqual({ theme: "forest", accent: "#ff8800" });
    await userEvent.click(inspector().getByRole("button", { name: "Use the usual one" }));
    expect(page()!.accent).toBeUndefined();
  });

  it("duplicates a scene in one step, ready to be named", async () => {
    const project = readProject(samples.linear);
    show(project);
    await userEvent.click(inspector().getByRole("button", { name: "Duplicate scene" }));
    expect(inspector().getByLabelText("Name")).toHaveProperty("value", "Platform nine copy");
    await userEvent.keyboard("Platform ten");
    const { selection } = editor.state;
    const id = selection?.kind === "scenes" ? selection.id : "";
    expect(editor.state.project!.scenes[id]!.name).toBe("Platform ten");
    act(() => editor.undo());
    act(() => editor.undo());
    expect(editor.state.project!.scenes).toEqual(project.scenes);
  });

  it("says why a number cannot be used, and when the limits are the wrong way round", async () => {
    const stat = { id: "stt_x", name: "Nerve", min: 0, start: 1, max: 5 };
    show({ ...blank, world: { ...blank.world, stats: [stat], items: [{ id: "itm_x", name: "Rope", max: 3 }] } });
    act(() => editor.select({ kind: "items", id: "itm_x" }));
    const most = inspector().getByRole("textbox", { name: "Most they can hold" });
    await userEvent.clear(most);
    // Nothing is wrong with a number that is still to come.
    expect(inspector().queryByRole("alert")).toBeNull();
    await userEvent.type(most, "-");
    expect(inspector().queryByRole("alert")).toBeNull();
    await userEvent.type(most, "2");
    expect(inspector().getByRole("alert").textContent).toBe("Only 0 or more.");
    expect(most.getAttribute("aria-invalid")).toBe("true");
    await userEvent.clear(most);
    await userEvent.type(most, "1.5");
    expect(inspector().getByRole("alert").textContent).toBe("Only whole numbers.");
    await userEvent.clear(most);
    await userEvent.type(most, "9999999999");
    expect(inspector().getByRole("alert").textContent).toBe("At most 2,147,483,647.");
    await userEvent.tab();
    expect(inspector().queryByRole("alert")).toBeNull();

    act(() => editor.select({ kind: "stats", id: "stt_x" }));
    const wrong = "The lowest is above the highest.";
    expect(inspector().queryByText(wrong)).toBeNull();
    await userEvent.type(inspector().getByLabelText("Lowest"), "9");
    expect(editor.state.project!.world.stats[0]!.min).toBe(9);
    expect(inspector().getByText(wrong)).toBeTruthy();
  });

  it("does not take the focus to a new block that comes back by redo", async () => {
    show(blank);
    await userEvent.click(inspector().getByRole("button", { name: "Add dialogue" }));
    const line = () => inspector().getByRole("listitem", { name: "Dialogue, block 1" });
    expect(line().contains(document.activeElement)).toBe(true);
    act(() => editor.undo());
    const name = inspector().getByLabelText("Name");
    act(() => name.focus());
    act(() => editor.redo());
    expect(line()).toBeTruthy();
    expect(document.activeElement).toBe(name);
  });

  it("says so when the guide cannot be opened", async () => {
    show(blank);
    desktop.faults["show_guide"] = "fails";
    await userEvent.click(screen.getByRole("button", { name: "Guide" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText("It failed.")).toBeTruthy();
    await userEvent.click(dialog.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("moves blocks with the keyboard", async () => {
    show(readProject(samples.linear));
    const before = editor.state.project!.scenes["scn_platform"]!.blocks.map((b) => b.id);
    const second = within(inspector().getByRole("listitem", { name: "Dialogue, block 2" }));
    second.getByRole("button", { name: "Move up" }).focus();
    await userEvent.keyboard("{Enter}");
    const after = editor.state.project!.scenes["scn_platform"]!.blocks.map((b) => b.id);
    expect(after).toEqual([before[1], before[0], ...before.slice(2)]);
  });

  it("goes to a translation that shows something", async () => {
    const project = structuredClone(readProject(samples.linear));
    const line = project.scenes["scn_platform"]!.blocks[0]!.id;
    project.world.items.push({ id: "itm_new", name: "Lamp", max: 1 });
    project.translations = { fr: { texts: { [line]: { from: "x", to: "{itm_new}" } } } };
    show(project);
    act(() => editor.select({ kind: "items", id: "itm_new" }));
    await userEvent.click(inspector().getByRole("button", { name: "Delete item" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("French translation")).toBeTruthy();
    await userEvent.click(dialog.getByRole("button", { name: "Keep it" }));
    await userEvent.click(inspector().getByRole("button", { name: "French translation" }));
    expect(editor.state.selection).toEqual({ kind: "translation", language: "fr" });
  });

  it("shows what a deletion would break, and can undo it", async () => {
    const project = readProject(samples.linear);
    show(project);
    act(() => editor.select({ kind: "items", id: "itm_letter" }));
    await userEvent.click(inspector().getByRole("button", { name: "Delete item" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("Platform nine")).toBeTruthy();
    expect(dialog.getByText("Tickets, please")).toBeTruthy();
    await userEvent.click(dialog.getByRole("button", { name: "Delete item" }));
    expect(editor.state.project!.world.items).toEqual([]);
    expect(editor.state.selection).toBeNull();
    act(() => editor.undo());
    expect(editor.state.project).toBe(project);
  });

  it("marks links that still need deciding", async () => {
    show(blank);
    const next = inspector().getByRole("combobox", { name: "After the last block" });
    expect(next.className).toContain("text-warning-ink");
    await userEvent.click(next);
    await userEvent.click(screen.getByRole("option", { name: "The story ends" }));
    expect(next.className).not.toContain("text-warning-ink");
  });

  it("finds things by name", async () => {
    show(readProject(samples.linear));
    await userEvent.type(drawer().getByRole("searchbox"), "ines");
    expect(await drawer().findByRole("button", { name: "Ines" })).toBeTruthy();
    expect(drawer().queryByRole("button", { name: "Dawn" })).toBeNull();
  });
});

describe("Saving", () => {
  const conflict = {
    kind: "changedOnDisk",
    message: "Files were changed outside Continuit.",
    files: [{ file: "scenes/scn_first.json", message: "" }],
  };
  const rename = (value: string) =>
    fireEvent.change(inspector().getByLabelText("Name"), { target: { value } });

  it("happens by itself soon after a change", async () => {
    show(blank);
    rename("One");
    rename("Two");
    expect(screen.getByText("Saving…")).toBeTruthy();
    await waitFor(() => expect(desktop.saves).toHaveLength(1), { timeout: 3000 });
    expect(desktop.saves[0]!.project.scenes["scn_first"]!.name).toBe("Two");
    expect(await screen.findByText("Saved")).toBeTruthy();
  });

  it("asks before replacing files changed elsewhere", async () => {
    show(blank);
    desktop.failure = conflict;
    rename("Mine");
    await userEvent.keyboard("{Control>}s{/Control}");
    expect(await screen.findByText("scenes/scn_first.json")).toBeTruthy();
    expect(desktop.saves).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Keep mine" }));
    expect(desktop.saves.map((s) => s.overwrite)).toEqual([true]);
    expect(await screen.findByText("Saved")).toBeTruthy();
  });

  it("can take the version on disk instead", async () => {
    show(blank);
    desktop.failure = conflict;
    desktop.disk = { ...blank, scenes: { scn_first: { name: "Theirs", blocks: [] } } };
    rename("Mine");
    await userEvent.keyboard("{Control>}s{/Control}");
    await userEvent.click(await screen.findByRole("button", { name: "Use version on disk" }));
    await waitFor(() =>
      expect(inspector().getByLabelText<HTMLInputElement>("Name").value).toBe("Theirs"),
    );
    expect(desktop.saves).toHaveLength(0);
  });

  it("keeps the project open when the last changes cannot be saved", async () => {
    show(blank);
    desktop.failure = { kind: "other", message: "The disk is full.", files: [] };
    rename("Mine");
    await userEvent.click(screen.getByRole("button", { name: "Close project" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The disk is full.");
    expect(editor.state.project!.scenes["scn_first"]!.name).toBe("Mine");

    const asked = () => screen.getByRole("dialog", { name: "Your last changes are not saved" });
    expect(asked().textContent).toContain("The disk is full.");
    await userEvent.click(within(asked()).getByRole("button", { name: "Go back" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(editor.state.project).not.toBeNull();
  });

  it("can close the project without the last changes, or after trying again", async () => {
    const closeUnsaved = async () => {
      act(() => editor.open("C:\\Stories\\Test", blank));
      desktop.failure = { kind: "other", message: "The disk is full.", files: [] };
      rename("Mine");
      await userEvent.click(screen.getByRole("button", { name: "Close project" }));
      return within(await screen.findByRole("dialog"));
    };
    show(blank);
    await userEvent.click((await closeUnsaved()).getByRole("button", { name: "Close without saving" }));
    await waitFor(() => expect(editor.state.project).toBeNull());
    expect([desktop.saves.length, screen.queryByRole("dialog")]).toEqual([0, null]);

    const asked = await closeUnsaved();
    desktop.failure = null;
    await userEvent.click(asked.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(editor.state.project).toBeNull());
    expect([desktop.saves.length, screen.queryByRole("dialog")]).toEqual([1, null]);
  });
});
