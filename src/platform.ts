/** Everything the interface asks of the desktop app. */

import { invoke } from "@tauri-apps/api/core";
import { documentDir } from "@tauri-apps/api/path";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { Alert, NotProven, Route } from "./alerts/model";
import type { Failure } from "./editor/editor";
import { pack } from "./pack";
import type { Played, Playthrough, Replay } from "./simulator/model";
import type { QuestEffect } from "./lanes/effects";
import type { Project } from "./story/model";

export interface Opened {
  path: string;
  project: Project;
}

export function createProject(parent: string, name: string): Promise<Opened> {
  return invoke("create_project", { parent, name });
}

export function openProject(path: string): Promise<Opened> {
  return invoke("open_project", { path });
}

export function saveProject(path: string, project: Project, overwrite: boolean): Promise<void> {
  return invoke("save_project", pack({ path, overwrite }, project));
}

/** Writes the whole story to one file for a game. `path` is the project's own folder. */
export function exportStory(path: string, to: string, project: Project): Promise<void> {
  return invoke("export_story", pack({ path, to }, project));
}

/** The Unity project an export goes into, when it cannot play stories yet. */
export function gameWithoutPlayer(file: string): Promise<string | null> {
  return invoke("game_without_player", { file });
}

export function addPlayer(game: string): Promise<void> {
  return invoke("add_player", { game });
}

/** Makes a copy of a sample to play with, unless there is one. Gives its folder. */
export function copySample(sample: string, parent: string): Promise<string> {
  return invoke("copy_sample", { sample, parent });
}

export function showGuide(): Promise<void> {
  return invoke("show_guide");
}

/** Checks a draft, and stops trying routes for the one before. */
export function checkStory(project: Project): Promise<{ number: number; alerts: Alert[] }> {
  return invoke("check_story", pack({}, project));
}

/** Tries every route through a draft. Gives `null` once there is a newer one. */
export function checkRoutes(
  number: number,
): Promise<{ alerts: Alert[]; notProven: NotProven } | null> {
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

/** Asks where to put an export. Returns `null` when the author changes their mind. */
export function chooseExport(suggested: string): Promise<string | null> {
  return save({
    title: "Where to put the story",
    defaultPath: suggested,
    filters: [{ name: "Story", extensions: ["json"] }],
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
