import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { editor } from "../editor/editor";
import { desktop, show } from "../test/desktop";
import { readProject, samples } from "../test/samples";

/** What fails to draw. */
const broken = vi.hoisted(() => ({ versions: false, topBar: false }));

vi.mock("../versions/Versions", async (original) => {
  const real = await original<typeof import("../versions/Versions")>();
  return {
    ...real,
    Versions: () => {
      if (broken.versions) throw new Error("Versions broke.");
      return <p>The versions</p>;
    },
  };
});
vi.mock("./TopBar", async (original) => {
  const real = await original<typeof import("./TopBar")>();
  const { useEditor } = await import("../editor/editor");
  return {
    ...real,
    TopBar: () => {
      // Drawn again with every change, and so broken by one.
      useEditor((s) => s);
      if (broken.topBar) throw new Error("The top broke.");
      return <real.TopBar />;
    },
  };
});

const linear = readProject(samples.linear);
const start = linear.settings.start!;
const inspector = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const rename = (name: string) =>
  act(() =>
    editor.edit((p) => {
      p.settings.name = name;
    }),
  );

beforeEach(() => {
  broken.versions = broken.topBar = false;
  // React reports what it caught.
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("When a part of the app fails", () => {
  it("keeps the rest, and goes on with something else", async () => {
    show(linear);
    broken.versions = true;
    act(() => editor.select({ kind: "versions" }));
    expect(screen.getByRole("alert").textContent).toContain("Versions broke.");
    expect(screen.getByRole("button", { name: "Close project" })).toBeTruthy();

    act(() => editor.select({ kind: "scenes", id: start }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(inspector().getByRole("region", { name: "Leads here" })).toBeTruthy();
  });

  it("goes back to nothing chosen when trying again", async () => {
    show(linear);
    broken.versions = true;
    act(() => editor.select({ kind: "versions" }));
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(editor.state.selection).toBeNull();
    expect(inspector().getByText(/Choose something/)).toBeTruthy();
  });

  it("still saves the last changes", async () => {
    show(linear);
    rename("Edited");
    broken.topBar = true;
    act(() => editor.select({ kind: "versions" }));
    rename("Edited again");
    expect(screen.getByRole("alert").textContent).toContain("The top broke.");
    await waitFor(() => expect(desktop.saves.at(-1)?.project.settings.name).toBe("Edited again"), {
      timeout: 3000,
    });
  });

  it("can close the project, and says why when that fails", async () => {
    show(linear);
    broken.topBar = true;
    rename("Edited");
    desktop.failure = { kind: "other", message: "The disk is full.", files: [] };
    await userEvent.click(screen.getByRole("button", { name: "Close project" }));
    expect(screen.getByRole("alert").textContent).toContain("The disk is full.");
    expect(editor.state.project).not.toBeNull();

    desktop.failure = null;
    broken.topBar = false;
    await userEvent.click(screen.getByRole("button", { name: "Close project" }));
    expect(editor.state.project).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
