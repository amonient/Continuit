/** Everything the interface asks of the desktop app. */

import { setTheme } from "@tauri-apps/api/app";
import { Channel, invoke } from "@tauri-apps/api/core";
import { documentDir } from "@tauri-apps/api/path";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { Alert, NotProven, Route, RuleResult } from "./alerts/model";
import type { Failure } from "./editor/editor";
import { pack } from "./pack";
import type { Played, Playthrough, Replay } from "./simulator/model";
import type { Numbers } from "./numbers/model";
import type { QuestEffect } from "./lanes/effects";
import { documentParts } from "./script/document";
import { spreadsheetParts } from "./script/spreadsheet";
import type { Project } from "./story/model";
import { forPlayers } from "./translate/texts";
import type { Comparison, Version } from "./versions/model";

export interface Opened {
  path: string;
  project: Project;
}

export function createProject(parent: string, name: string): Promise<Opened> {
  return invoke("create_project", { parent, name });
}

/** Makes a project with everything in it, or nothing at all. */
export function importProject(parent: string, project: Project): Promise<Opened> {
  return invoke("import_project", pack({ parent }, project));
}

export function openProject(path: string): Promise<Opened> {
  return invoke("open_project", { path });
}

export function saveProject(path: string, project: Project, overwrite: boolean): Promise<void> {
  return invoke("save_project", pack({ path, overwrite }, project));
}

/**
 * Says how long the story is, and where made-up players end up in it. Gives
 * `null` when it was stopped, as it is by asking again.
 */
export function storyNumbers(project: Project): Promise<Numbers | null> {
  return invoke("story_numbers", pack({}, project));
}

/** Lists what was kept of the project, newest first. */
export function listVersions(path: string): Promise<Version[]> {
  return invoke("versions", { path });
}

/** Keeps the project as it was last saved. Gives the version's ID. */
export function keepVersion(path: string, label: string): Promise<number> {
  return invoke("keep_version", { path, label });
}

/** Reads a version, and compares it with the project as it was last saved. */
export function readVersion(path: string, id: number): Promise<Comparison> {
  return invoke("read_version", { path, id });
}

/** Copies a picture, as a data URL, into the project. Gives its name there. */
export function addPicture(path: string, name: string, picture: string): Promise<string> {
  return invoke("add_picture", new TextEncoder().encode(JSON.stringify({ path, name, picture })));
}

/** Copies a sound, in base64, into the project. Gives its name there. */
export function addSound(path: string, name: string, sound: string): Promise<string> {
  return invoke("add_sound", new TextEncoder().encode(JSON.stringify({ path, name, sound })));
}

/** Reads a sound as a data URL. Gives `null` when it is gone. */
export function readSound(path: string, file: string): Promise<string | null> {
  return invoke("read_sound", { path, file });
}

/** Reads a picture as a data URL. Gives `null` when it is gone. */
export function readPicture(path: string, file: string): Promise<string | null> {
  return invoke("read_picture", { path, file });
}

/** Writes the whole story to one file for a game, with its sounds beside it. `path` is the project's own folder. */
export function exportStory(path: string, to: string, project: Project): Promise<void> {
  return invoke("export_story", pack({ path, to }, forPlayers(project)));
}

/** Writes a web page that plays the story. `path` is the project's own folder. */
export async function exportPage(path: string, to: string, project: Project): Promise<void> {
  // Has the whole engine in it, so it is only read when it is needed.
  const { default: page } = await import("virtual:story-page");
  return invoke("export_page", pack({ path, to, page }, forPlayers(project)));
}

/** Writes the script for people to read. `path` is the project's own folder. */
export function exportDocument(path: string, to: string, project: Project): Promise<void> {
  return invoke("export_script", { path, to, kind: "docx", parts: documentParts(project) });
}

/** Writes every text that players read into a spreadsheet, with room for a translation. */
export function exportSpreadsheet(
  path: string,
  to: string,
  project: Project,
  language?: string,
): Promise<void> {
  return invoke("export_script", { path, to, kind: "xlsx", parts: spreadsheetParts(project, language) });
}

/** The Unity project an export goes into, when it cannot play stories yet. */
/** The game engines that there is a player for. */
export type GameEngine = "unity" | "godot";

export function gameWithoutPlayer(engine: GameEngine, file: string): Promise<string | null> {
  return invoke("game_without_player", { engine, file });
}

export function addPlayer(engine: GameEngine, game: string): Promise<void> {
  return invoke("add_player", { engine, game });
}

/** Makes a copy of a sample to play with, unless there is one. Gives its folder. */
export function copySample(sample: string, parent: string): Promise<string> {
  return invoke("copy_sample", { sample, parent });
}

/** Makes every window of the app light or dark, or like the computer. */
export function dressWindows(theme: "light" | "dark" | null): Promise<void> {
  return setTheme(theme);
}

export function showGuide(): Promise<void> {
  return invoke("show_guide");
}

/** Opens the page with the newest version, in the browser. */
export function showReleases(): Promise<void> {
  return invoke("show_releases");
}

/**
 * Puts the newest version in place of this one and opens it, which ends this
 * one. So it only gives something, `false`, when the update was stopped.
 */
export function update(onProgress: (percent: number) => void): Promise<boolean> {
  return invoke("update", { progress: new Channel(onProgress) });
}

/** Gives `false` when it can no longer be stopped. */
export function stopUpdate(): Promise<boolean> {
  return invoke("stop_update");
}

/** Checks a draft, and stops trying routes for the one before. */
export function checkStory(project: Project): Promise<{ number: number; alerts: Alert[] }> {
  // What a translation or a reader says changes nothing about where a story can go.
  const { translations: _, readerNotes: _notes, ...story } = project;
  return invoke("check_story", pack({}, story));
}

/** Tries every route through a draft. Gives `null` once there is a newer one. */
export function checkRoutes(
  number: number,
): Promise<{ alerts: Alert[]; rules: RuleResult[]; notProven: NotProven } | null> {
  return invoke("check_routes", { number });
}

/** The way to an alert that `checkRoutes` gave for the same draft. */
export function alertRoute(number: number, route: number): Promise<Route | null> {
  return invoke("alert_route", { number, route });
}

/** The moves that lead to an alert, for the simulator. */
export function alertReplay(number: number, route: number): Promise<Replay | null> {
  return invoke("alert_replay", { number, route });
}

/** Plays the last draft that was checked. */
export function play(playthrough: Playthrough): Promise<Played | null> {
  return invoke("play", { playthrough });
}

/** What each quest means for each ending. Nothing when there is a newer draft. */
export function questEffects(number: number): Promise<QuestEffect[] | null> {
  return invoke("quest_effects", { number });
}

export async function stopChecks(): Promise<void> {
  return invoke("stop_checks");
}

export function documentsFolder(): Promise<string> {
  return documentDir();
}

/** Returns `null` when the author changes their mind. */
export function chooseFolder(title: string, from?: string): Promise<string | null> {
  return open({ directory: true, title, defaultPath: from });
}

const files = { json: "Story", html: "Web page", docx: "Word document", xlsx: "Excel workbook" };

/** Asks where to put an export. Returns `null` when the author changes their mind. */
export function chooseExport(suggested: string, kind: keyof typeof files): Promise<string | null> {
  return save({
    title: "Where to put the story",
    defaultPath: suggested,
    filters: [{ name: files[kind], extensions: [kind] }],
  });
}

/** Asks before the window closes. It only closes when the answer is yes. */
export async function beforeClosing(mayClose: () => Promise<boolean>): Promise<() => void> {
  return getCurrentWindow().onCloseRequested(async (event) => {
    if (!(await mayClose())) event.preventDefault();
  });
}

export function closeWindow(): Promise<void> {
  return getCurrentWindow().destroy();
}

/** Commands fail with a `Failure`, and the desktop app itself with a string. */
export function asFailure(error: unknown): Failure {
  if (typeof error === "object" && error !== null && "files" in error) return error as Failure;
  const message = error instanceof Error ? error.message : String(error);
  return { kind: "other", message, files: [] };
}
