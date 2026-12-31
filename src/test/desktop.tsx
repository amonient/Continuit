import { mockIPC } from "@tauri-apps/api/mocks";
import { act, render } from "@testing-library/react";
import { beforeEach } from "vitest";
import { App } from "../App";
import { editor } from "../editor/editor";
import type { Project } from "../story/model";

/** Stands in for the desktop app. */
export const desktop = {
  saves: [] as { path: string; project: Project; overwrite: boolean }[],
  /** What saving fails with, unless it overwrites. */
  failure: null as object | null,
  disk: null as Project | null,
};

export const blank: Project = {
  settings: { format: 1, name: "New", start: "scn_first" },
  world: {
    chapters: [],
    quests: [],
    npcs: [],
    items: [],
    factions: [],
    stats: [],
    areas: [],
    flags: [],
  },
  scenes: { scn_first: { name: "Opening", blocks: [] } },
  layout: { scenes: {} },
};

export function show(project: Project) {
  desktop.disk = project;
  render(<App />);
  act(() => editor.open("C:\\Stories\\Test", project));
}

beforeEach(() => {
  editor.close();
  localStorage.clear();
  desktop.saves = [];
  desktop.failure = null;
  desktop.disk = null;
  mockIPC((command, payload) => {
    const args = payload as { path: string; project: Project; overwrite: boolean; name: string };
    switch (command) {
      case "engine_info":
        return { version: "9.9.9" };
      case "plugin:path|resolve_directory":
        return "C:\\Documents";
      case "create_project":
        return {
          path: `C:\\Documents\\${args.name}`,
          project: { ...blank, settings: { ...blank.settings, name: args.name } },
        };
      case "open_project":
        if (!desktop.disk) throw { kind: "other", message: "Not a project.", files: [] };
        return { path: args.path, project: desktop.disk };
      case "save_project":
        if (desktop.failure && !args.overwrite) throw desktop.failure;
        desktop.saves.push(args);
        return null;
      default:
        throw new Error(`Unexpected command: ${command}`);
    }
  });
});
