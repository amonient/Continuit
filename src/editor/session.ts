import * as platform from "../platform";
import type { Project } from "../story/model";
import { editor } from "./editor";

/** How long a change waits, so that a burst of typing is one save. */
export const saveDelay = 1000;

let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<boolean> | null = null;

/** Saves the project soon after every change. Returns a way to stop. */
export function startAutosave(): () => void {
  let last = editor.state.project;
  const stop = editor.subscribe(() => {
    const { project, saved, save } = editor.state;
    if (project === last) return;
    last = project;
    // Only the author can settle a conflict, so asking again would nag.
    if (save.state === "failed" && save.failure.kind === "changedOnDisk") return;
    if (project && project !== saved) timer ??= setTimeout(() => void saveOnce(false), saveDelay);
  });
  return () => {
    stop();
    clearTimeout(timer);
    timer = undefined;
  };
}

/**
 * Saves until everything is on disk. Returns whether that worked. `overwrite`
 * replaces files that were edited outside Continuit.
 */
export async function save({ overwrite = false } = {}): Promise<boolean> {
  while (editor.state.project !== editor.state.saved || running) {
    if (!(await saveOnce(overwrite))) return false;
  }
  return true;
}

async function saveOnce(overwrite: boolean): Promise<boolean> {
  clearTimeout(timer);
  timer = undefined;
  // One at a time, so that an older version can never land last.
  while (running) await running;
  const { path, project, saved } = editor.state;
  if (!project || project === saved) return true;

  running = (async () => {
    editor.saving();
    try {
      await platform.saveProject(path, project, overwrite);
      editor.wasSaved(project);
      return true;
    } catch (error) {
      editor.saveFailed(platform.asFailure(error));
      return false;
    } finally {
      running = null;
    }
  })();
  return running;
}

export async function open(path: string) {
  if (!(await save())) return;
  const opened = await platform.openProject(path);
  editor.open(opened.path, opened.project);
  remember(opened.path, opened.project.settings.name);
}

export async function create(parent: string, name: string) {
  if (!(await save())) return;
  const opened = await platform.createProject(parent, name);
  editor.open(opened.path, opened.project);
  remember(opened.path, opened.project.settings.name);
}

/** Makes a new project out of a story that was written elsewhere. */
export async function createFrom(parent: string, project: Project) {
  if (!(await save())) return;
  const { path, project: made } = await platform.createProject(parent, project.settings.name);
  const { format, name } = made.settings;
  const filled = { ...project, settings: { ...project.settings, format, name } };
  await platform.saveProject(path, filled, false);
  editor.open(path, filled);
  remember(path, name);
}

/** Goes back to the start screen, unless the last changes cannot be saved. */
export async function close() {
  if (await save()) {
    const { path, project } = editor.state;
    if (project) remember(path, project.settings.name);
    editor.close();
  }
}

/** Gives up unsaved changes for what is on disk. */
export async function reload() {
  const opened = await platform.openProject(editor.state.path);
  editor.open(opened.path, opened.project);
}

// ---- Recent projects ----

export interface Recent {
  path: string;
  name: string;
}

const recentKey = "continuit.recent";

export function recentProjects(): Recent[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(recentKey) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function remember(path: string, name: string) {
  forget(path);
  const list = [{ path, name }, ...recentProjects()].slice(0, 8);
  localStorage.setItem(recentKey, JSON.stringify(list));
}

export function forget(path: string) {
  const list = recentProjects().filter((recent) => recent.path !== path);
  localStorage.setItem(recentKey, JSON.stringify(list));
}
