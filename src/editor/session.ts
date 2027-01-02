import * as platform from "../platform";
import type { Project } from "../story/model";
import { editor } from "./editor";

/** How long a change waits, so that a burst of typing is one save. */
export const saveDelay = 1000;

/** How long to wait after a save that failed. Each time it is twice as long, up to the longest. */
const firstRetry = 2000;
const longestRetry = 60_000;

let timer: ReturnType<typeof setTimeout> | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryIn = firstRetry;
let isAutomatic = false;
let running: Promise<boolean> | null = null;

/** Saves the project soon after every change. Returns a way to stop. */
export function startAutosave(): () => void {
  isAutomatic = true;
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
    isAutomatic = false;
    forgetTimers();
  };
}

function forgetTimers() {
  clearTimeout(timer);
  clearTimeout(retryTimer);
  timer = retryTimer = undefined;
}

/** What was in the way may be gone in a while, such as another program that had a file open. */
function retryLater() {
  if (!isAutomatic) return;
  retryTimer = setTimeout(() => void saveOnce(false, true), retryIn);
  retryIn = Math.min(retryIn * 2, longestRetry);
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

/** A quiet one only tells the author when something is different from before. */
async function saveOnce(overwrite: boolean, isQuiet = false): Promise<boolean> {
  forgetTimers();
  // One at a time, so that an older version can never land last.
  while (running) await running;
  const { path, project, saved } = editor.state;
  if (!project || project === saved) return true;

  running = (async () => {
    const before = editor.state.save;
    if (!isQuiet) editor.saving();
    try {
      await platform.saveProject(path, project, overwrite);
      retryIn = firstRetry;
      editor.wasSaved(project);
      if (project.settings.name !== saved?.settings.name) remember(path, project.settings.name);
      return true;
    } catch (error) {
      const failure = platform.asFailure(error);
      const isKnown = isQuiet && before.state === "failed" && before.failure.message === failure.message;
      if (!isKnown) editor.saveFailed(failure);
      // Only the author can settle a conflict.
      if (failure.kind === "other") retryLater();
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
  const opened = await platform.importProject(parent, project);
  editor.open(opened.path, opened.project);
  remember(opened.path, opened.project.settings.name);
}

/** Goes back to the start screen. Asks first when the last changes cannot be saved. */
export async function close() {
  if (await save()) leave(editor.state.project);
  else editor.askToClose("project");
}

/** Goes back to the start screen without the last changes. */
export async function closeWithoutSaving() {
  forgetTimers();
  // It would otherwise report back about a project that is closed.
  while (running) await running;
  forgetTimers();
  leave(editor.state.saved);
}

function leave(saved: Project | null) {
  if (saved) remember(editor.state.path, saved.settings.name);
  retryIn = firstRetry;
  editor.close();
}

/** Gives up unsaved changes for what is on disk. */
export async function reload() {
  const opened = await platform.openProject(editor.state.path);
  editor.open(opened.path, opened.project);
  remember(opened.path, opened.project.settings.name);
}

// ---- Recent projects ----

export interface Recent {
  path: string;
  name: string;
}

const recentKey = "continuit.recent";

function isRecent(one: unknown): one is Recent {
  const { path, name } = (one ?? {}) as Partial<Recent>;
  return typeof path === "string" && typeof name === "string";
}

export function recentProjects(): Recent[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(recentKey) ?? "[]");
    return Array.isArray(list) ? list.filter(isRecent) : [];
  } catch {
    return [];
  }
}

function remember(path: string, name: string) {
  const others = recentProjects().filter((recent) => recent.path !== path);
  keepRecent([{ path, name }, ...others].slice(0, 8));
}

export function forget(path: string) {
  keepRecent(recentProjects().filter((recent) => recent.path !== path));
}

function keepRecent(list: Recent[]) {
  try {
    localStorage.setItem(recentKey, JSON.stringify(list));
  } catch {
    // Only the list on the start screen is out of date then.
  }
}
