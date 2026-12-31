import { mockIPC } from "@tauri-apps/api/mocks";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "./App";

describe("App shell", () => {
  beforeEach(() => {
    mockIPC((command) => {
      if (command === "engine_info") return { version: "9.9.9" };
      throw new Error(`Unexpected command: ${command}`);
    });
  });

  it("shows the drawer, map and inspector", async () => {
    render(<App />);
    expect(screen.getByRole("navigation", { name: "Project and world" })).toBeTruthy();
    expect(screen.getByRole("main")).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Inspector" })).toBeTruthy();
    await screen.findByText("Story engine 9.9.9 ready");
  });

  it("shows the selected world section in the inspector", async () => {
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "NPCs" }));
    const inspector = screen.getByRole("complementary", { name: "Inspector" });
    expect(within(inspector).getByRole("heading", { name: "NPCs" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "NPCs" }).getAttribute("aria-current")).toBe("true");
  });

  it("switches between the two map views", async () => {
    render(<App />);
    await userEvent.click(screen.getByRole("button", { name: "Quest lanes" }));
    expect(screen.getByRole("heading", { name: "Quest lanes" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Story map" })).toBeNull();
  });

  it("says so when the story engine does not answer", async () => {
    mockIPC(() => {
      throw new Error("no engine");
    });
    render(<App />);
    await screen.findByText("Story engine unavailable. Restart Continuit.");
  });
});
