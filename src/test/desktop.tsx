import type { Channel } from "@tauri-apps/api/core";
import { mockIPC } from "@tauri-apps/api/mocks";
import { act, render } from "@testing-library/react";
import { beforeEach } from "vitest";
import type { Alert, NotProven, Route, RuleResult } from "../alerts/model";
import { App } from "../App";
import { editor } from "../editor/editor";
import type { QuestEffect } from "../lanes/effects";
import type { Played, Playthrough, Replay } from "../simulator/model";
import type { FilePart } from "../script/script";
import type { Numbers } from "../numbers/model";
import type { Project } from "../story/model";
import type { Comparison, Version } from "../versions/model";

const proven: NotProven = { softLocks: false, unreached: [], speakers: [], rules: [] };

/** Stands in for the desktop app. */
export const desktop = {
  saves: [] as { path: string; project: Project; overwrite: boolean }[],
  /** The stories that became projects. */
  imports: [] as Project[],
  /** What was asked of the guide, the samples and the player. */
  asked: [] as string[],
  /** A game that has no player yet. */
  game: null as { engine: string; folder: string } | null,
  exports: [] as { to: string; project: Project }[],
  pages: [] as { to: string; page: string; project: Project }[],
  /** The pictures in the project, by file. */
  pictures: {} as Record<string, string>,
  /** What the engine says about the length of the story, and the stories it was asked about. */
  numbers: {} as Numbers,
  counted: [] as Project[],
  /** The sounds in the project, by file. */
  sounds: {} as Record<string, string>,
  scripts: [] as { to: string; kind: string; parts: FilePart[] }[],
  /** Where the author chooses to put an export. */
  chosen: null as string | null,
  /** What saving and exporting fail with, unless it overwrites. */
  failure: null as object | null,
  disk: null as Project | null,
  /** What the checks find. */
  instant: [] as Alert[],
  tried: { alerts: [] as Alert[], rules: [] as RuleResult[], notProven: proven },
  route: null as Route | null,
  /** What the quests mean for the endings. */
  effects: [] as QuestEffect[],
  checks: [] as Project[],
  replay: null as Replay | null,
  /** What was kept of the project, newest first. */
  versions: [] as (Version & { project: Project })[],
  /** Downloads an update. Gives `false` when it was stopped. */
  update: (async () => false) as (progress: (percent: number) => void) => Promise<boolean>,
  /** Commands that fail, or that give no answer. */
  faults: {} as Record<string, "fails" | "no answer">,
  /** What the engine makes of a playthrough. */
  play: (() => null) as (playthrough: Playthrough) => Played | null,
};

export const blank: Project = {
  settings: { format: 8, name: "New", start: "scn_first" },
  world: {
    chapters: [],
    quests: [],
    npcs: [],
    items: [],
    factions: [],
    stats: [],
    areas: [],
    flags: [],
    rules: [], wordings: [], answers: [], tags: [],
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
  desktop.imports = [];
  desktop.exports = [];
  desktop.pages = [];
  desktop.scripts = [];
  desktop.pictures = {};
  desktop.sounds = {};
  desktop.counted = [];
  desktop.asked = [];
  desktop.game = null;
  desktop.chosen = null;
  desktop.failure = null;
  desktop.disk = null;
  desktop.instant = [];
  desktop.tried = { alerts: [], rules: [], notProven: proven };
  desktop.route = null;
  desktop.effects = [];
  desktop.checks = [];
  desktop.replay = null;
  desktop.faults = {};
  desktop.play = () => null;
  desktop.update = async () => false;
  desktop.versions = [];
  mockIPC((command, payload) => {
    if (desktop.faults[command] === "fails") throw { kind: "other", message: "It failed.", files: [] };
    if (desktop.faults[command]) return null;
    // Whole projects come as bytes.
    const sent: unknown = ArrayBuffer.isView(payload)
      ? JSON.parse(new TextDecoder().decode(payload))
      : payload;
    const args = sent as { path: string; to: string; project: Project; overwrite: boolean; name: string; sample: string; parent: string; game: string; engine: string; page: string; picture: string; sound: string };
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
      case "import_project":
        if (desktop.failure) throw desktop.failure;
        desktop.imports.push(args.project);
        return { path: `${args.parent}\\${args.project.settings.name}`, project: args.project };
      case "open_project":
        if (!desktop.disk) throw { kind: "other", message: "Not a project.", files: [] };
        return { path: args.path, project: desktop.disk };
      case "save_project":
        if (desktop.failure && !args.overwrite) throw desktop.failure;
        desktop.saves.push(args);
        return null;
      case "plugin:dialog|save":
        return desktop.chosen;
      case "export_story":
        if (desktop.failure) throw desktop.failure;
        desktop.exports.push(args);
        return null;
      case "export_page":
        if (desktop.failure) throw desktop.failure;
        desktop.pages.push(args);
        return null;
      case "add_picture":
        desktop.pictures[args.name] = args.picture;
        return args.name;
      case "read_picture":
        return desktop.pictures[(payload as { file: string }).file] ?? null;
      case "add_sound":
        desktop.sounds[args.name] = `data:audio/mpeg;base64,${args.sound}`;
        return args.name;
      case "read_sound":
        return desktop.sounds[(payload as { file: string }).file] ?? null;
      case "export_script":
        if (desktop.failure) throw desktop.failure;
        desktop.scripts.push(payload as (typeof desktop.scripts)[number]);
        return null;
      case "show_guide":
        desktop.asked.push("guide");
        return null;
      case "show_releases":
        if (desktop.failure) throw desktop.failure;
        desktop.asked.push("releases");
        return null;
      case "story_numbers":
        desktop.counted.push(args.project);
        return desktop.numbers;
      case "versions":
        return desktop.versions.map(({ project: _, ...version }) => version);
      case "keep_version": {
        if (desktop.failure) throw desktop.failure;
        const { label } = payload as { label: string };
        const project = desktop.saves.at(-1)?.project ?? desktop.disk!;
        const id = Math.floor(Date.now() / 1000) + desktop.versions.length;
        desktop.versions.unshift({ id, label, scenes: 1, words: 2, project });
        return id;
      }
      case "read_version": {
        const then = desktop.versions.find(({ id }) => id === (payload as { id: number }).id)!.project;
        const now = desktop.saves.at(-1)?.project ?? desktop.disk!;
        const isSame = (id: string) => JSON.stringify(then.scenes[id]) === JSON.stringify(now.scenes[id]);
        return {
          project: then,
          gone: Object.keys(then.scenes).filter((id) => !now.scenes[id]),
          changed: Object.keys(then.scenes).filter((id) => now.scenes[id] && !isSame(id)),
          added: Object.keys(now.scenes).filter((id) => !then.scenes[id]),
          others: JSON.stringify(then.world) === JSON.stringify(now.world) ? [] : ["npcs"],
        } satisfies Comparison;
      }
      case "update":
        return desktop.update((payload as { progress: Channel<number> }).progress.onmessage);
      case "stop_update":
        desktop.asked.push("stop update");
        return true;
      case "copy_sample":
        desktop.asked.push(args.sample);
        return `${args.parent}\\${args.sample}`;
      case "game_without_player":
        return desktop.game && desktop.game.engine === args.engine ? desktop.game.folder : null;
      case "add_player":
        if (desktop.failure) throw desktop.failure;
        desktop.asked.push(`${args.engine} ${args.game}`);
        return null;
      case "check_story":
        desktop.checks.push(args.project);
        return { number: desktop.checks.length, alerts: desktop.instant };
      case "check_routes":
        return desktop.tried;
      case "alert_route":
        return desktop.route;
      case "quest_effects":
        return desktop.effects;
      case "alert_replay":
        return desktop.replay;
      case "play":
        return desktop.play((payload as { playthrough: Playthrough }).playthrough);
      case "stop_checks":
        return null;
      default:
        throw new Error(`Unexpected command: ${command}`);
    }
  });
});
