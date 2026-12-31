import { mockIPC } from "@tauri-apps/api/mocks";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import { editor } from "./editor/editor";
import { blank, desktop, show } from "./test/desktop";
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

  it("says so when the story engine does not answer", async () => {
    mockIPC(() => {
      throw new Error("no engine");
    });
    render(<App />);
    await screen.findByText("Story engine unavailable. Restart Continuit.");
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

  it("moves blocks with the keyboard", async () => {
    show(readProject(samples.linear));
    const before = editor.state.project!.scenes["scn_platform"]!.blocks.map((b) => b.id);
    const second = within(inspector().getByRole("listitem", { name: "Dialogue, block 2" }));
    second.getByRole("button", { name: "Move up" }).focus();
    await userEvent.keyboard("{Enter}");
    const after = editor.state.project!.scenes["scn_platform"]!.blocks.map((b) => b.id);
    expect(after).toEqual([before[1], before[0], ...before.slice(2)]);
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
  });
});
