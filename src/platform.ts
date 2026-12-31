/** Everything the interface asks of the desktop app. */

import { invoke } from "@tauri-apps/api/core";
import { documentDir } from "@tauri-apps/api/path";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import type { Failure } from "./editor/editor";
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
  return invoke("save_project", { path, project, overwrite });
}

export function documentsFolder(): Promise<string> {
  return documentDir();
}

/** Returns `null` when the author changes their mind. */
export function chooseFolder(title: string, from?: string): Promise<string | null> {
  return open({ directory: true, title, defaultPath: from });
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
