import { produce } from "immer";
import { useSyncExternalStore } from "react";
import { placeAll } from "../story/arrange";
import type { WorldKind } from "../story/create";
import type { Project } from "../story/model";

export type Selection =
  | { kind: "project" }
  /** The list of everything the checks found. */
  | { kind: "alerts" }
  /** What readers of the web page said. */
  | { kind: "readers" }
  /** The story as it was before. */
  | { kind: "versions" }
  | { kind: "numbers" }
  /** Find and replace. */
  | { kind: "replace" }
  | { kind: "translation"; language: string }
  | { kind: "scenes"; id: string }
  /** Two scenes or more, to change together. */
  | { kind: "several"; ids: string[] }
  | { kind: WorldKind; id: string };

/** Chooses what something refers to. Use this instead of a cast. The project is the only one, and has no ID. */
export function selectionOf({ kind, id }: { kind: "project" | "scenes" | "translation" | WorldKind; id: string }): Selection {
  if (kind === "project") return { kind };
  return kind === "translation" ? { kind, language: id } : { kind, id };
}

export interface Failure {
  kind: "changedOnDisk" | "other";
  message: string;
  files: { file: string; message: string }[];
}

export type SaveState =
  | { state: "saved" }
  | { state: "waiting" }
  | { state: "saving" }
  | { state: "failed"; failure: Failure };

/** A project as it was, and what was being looked at. */
interface Moment {
  project: Project;
  selection: Selection | null;
}

export interface EditorState {
  /** The project's folder. */
  path: string;
  project: Project | null;
  /** What was last written to disk. */
  saved: Project | null;
  save: SaveState;
  selection: Selection | null;
  /**
   * What the map points out: the last thing chosen that is not a scene. No
   * scene refers to a rule, so choosing one changes nothing.
   */
  highlight: { kind: WorldKind; id: string } | null;
  /** Something just made, whose name should be ready to type over. */
  naming: string | null;
  past: Moment[];
  future: Moment[];
  /** What the author wanted to close, and why the last changes could not be saved first. */
  closing: { what: "project" | "window"; why: string } | null;
}

export interface EditOptions {
  /**
   * Edits in a row with the same key become one step of undo, so that typing
   * a word does not take five.
   */
  merge?: string;
}

const mostSteps = 500;
const mergeWithin = 1000;

const empty: EditorState = {
  path: "",
  project: null,
  saved: null,
  save: { state: "saved" },
  selection: null,
  highlight: null,
  naming: null,
  past: [],
  future: [],
  closing: null,
};

/** The open project, everything done to it, and the way back. */
class Editor {
  #state = empty;
  #listeners = new Set<() => void>();
  #lastMerge: { key: string; at: number } | null = null;

  get state(): EditorState {
    return this.#state;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  open(path: string, opened: Project) {
    // Places on the map that had to be made up are only saved with an edit.
    const project = placeAll(opened);
    const start = project.settings.start;
    const selection: Selection =
      start && project.scenes[start] ? { kind: "scenes", id: start } : { kind: "project" };
    this.#lastMerge = null;
    this.#set({ ...empty, path, project, saved: project, selection });
  }

  close() {
    this.#lastMerge = null;
    this.#set(empty);
  }

  select(selection: Selection | null, { naming = false } = {}) {
    // A list can be behind the story, and still offer what was deleted.
    const { project } = this.#state;
    if (selection && !(project && exists(project, selection))) return;
    // Coming back to a field later starts a new step of undo.
    this.#lastMerge = null;
    const id = selection && "id" in selection ? selection.id : null;
    let { highlight } = this.#state;
    if (selection && "id" in selection && selection.kind !== "scenes" && selection.kind !== "rules") {
      highlight = selection;
    }
    this.#set({ ...this.#state, selection, highlight, naming: naming ? id : null });
  }

  /** Chooses any number of scenes. One is chosen like anything else. */
  selectScenes(ids: string[]) {
    const { project, selection } = this.#state;
    if (!project) return;
    const next = ofScenes(project, ids);
    const before = scenesIn(selection);
    const after = scenesIn(next);
    if (before.length > 0 && before.length === after.length && before.every((id, index) => id === after[index])) return;
    this.select(next);
  }

  clearHighlight() {
    this.#set({ ...this.#state, highlight: null });
  }

  /** Something new that is named, or written, where it is. */
  startNaming(id: string) {
    this.#set({ ...this.#state, naming: id });
  }

  /** Whether this was just made. Only true the first time it is asked. */
  takeNaming(id: string): boolean {
    if (this.#state.naming !== id) return false;
    this.#state = { ...this.#state, naming: null };
    return true;
  }

  edit(recipe: (project: Project) => void, { merge }: EditOptions = {}) {
    const { project, selection, past } = this.#state;
    if (!project) return;
    const next = produce(project, (draft) => {
      recipe(draft);
    });
    if (next === project) return;

    const now = Date.now();
    const last = this.#lastMerge;
    const merges = merge !== undefined && last?.key === merge && now - last.at < mergeWithin;
    this.#lastMerge = merge === undefined ? null : { key: merge, at: now };
    this.#change({
      project: next,
      past: merges ? past : [...past, { project, selection }].slice(-mostSteps),
      future: [],
    });
  }

  /** Makes one step of undo of everything that `run` edits. */
  together(run: () => void) {
    const { project, selection, past } = this.#state;
    this.#lastMerge = null;
    run();
    this.#lastMerge = null;
    if (!project || this.#state.project === project) return;
    this.#set({ ...this.#state, past: [...past, { project, selection }].slice(-mostSteps) });
  }

  undo() {
    const { project, selection, past, future } = this.#state;
    const moment = past.at(-1);
    if (!project || !moment) return;
    this.#lastMerge = null;
    this.#change({
      ...moment,
      past: past.slice(0, -1),
      future: [...future, { project, selection }],
    });
  }

  redo() {
    const { project, selection, past, future } = this.#state;
    const moment = future.at(-1);
    if (!project || !moment) return;
    this.#lastMerge = null;
    this.#change({
      ...moment,
      past: [...past, { project, selection }],
      future: future.slice(0, -1),
    });
  }

  saving() {
    this.#set({ ...this.#state, save: { state: "saving" } });
  }

  /** `project` is what was written, which may be behind what is on screen. */
  wasSaved(project: Project) {
    const save: SaveState = { state: project === this.#state.project ? "saved" : "waiting" };
    // Once all is saved there is nothing left to ask about.
    const closing = save.state === "saved" ? null : this.#state.closing;
    this.#set({ ...this.#state, saved: project, save, closing });
  }

  saveFailed(failure: Failure) {
    this.#set({ ...this.#state, save: { state: "failed", failure } });
  }

  /** Asks what to do when something cannot be closed without losing changes. */
  askToClose(what: "project" | "window") {
    const { save } = this.#state;
    this.#set({ ...this.#state, closing: { what, why: save.state === "failed" ? save.failure.message : "" } });
  }

  stayOpen() {
    this.#set({ ...this.#state, closing: null });
  }

  #change(change: Partial<EditorState> & { project: Project }) {
    const state = { ...this.#state, ...change };
    if (state.selection?.kind === "several" && !exists(state.project!, state.selection)) {
      state.selection = ofScenes(state.project!, state.selection.ids);
    }
    // Undoing what made a thing leaves nothing of it to look at.
    if (state.selection && !exists(state.project!, state.selection)) state.selection = null;
    if (state.highlight && !exists(state.project!, state.highlight)) state.highlight = null;
    // A failed save stays on show until one works.
    if (state.save.state === "saved" || state.save.state === "waiting") {
      state.save = { state: state.project === state.saved ? "saved" : "waiting" };
    }
    this.#set(state);
  }

  #set(state: EditorState) {
    this.#state = state;
    this.#listeners.forEach((listener) => listener());
  }
}

/** The scenes that are chosen. */
export function scenesIn(selection: Selection | null): string[] {
  if (selection?.kind === "several") return selection.ids;
  return selection?.kind === "scenes" ? [selection.id] : [];
}

/** The selection of those of the scenes that there are. */
function ofScenes(project: Project, ids: string[]): Selection | null {
  const there = [...new Set(ids)].filter((id) => Object.hasOwn(project.scenes, id));
  if (there.length > 1) return { kind: "several", ids: there };
  return there.length === 1 ? { kind: "scenes", id: there[0]! } : null;
}

/**
 * Whether there is such a thing. Casts can hide that a selection is made wrongly, and showing one
 * that is fails, so this does not count on the types.
 */
export function exists(project: Project, selection: Selection): boolean {
  switch (selection.kind) {
    case "project":
    case "alerts":
    case "readers":
    case "versions":
    case "numbers":
    case "replace":
      // These are the only ones of their kind. With an ID, something else was meant.
      return !("id" in selection);
    case "translation":
      return Object.hasOwn(project.translations ?? {}, selection.language);
    case "scenes":
      return Object.hasOwn(project.scenes, selection.id);
    case "several":
      return selection.ids.length > 1 && selection.ids.every((id) => Object.hasOwn(project.scenes, id));
    default:
      return Object.hasOwn(project.world, selection.kind) && project.world[selection.kind].some(({ id }) => id === selection.id);
  }
}

export const editor = new Editor();

/** Reads the editor. The selector must return part of the state, not a copy. */
export function useEditor<T>(selector: (state: EditorState) => T): T {
  return useSyncExternalStore(editor.subscribe, () => selector(editor.state));
}

/** Reads the open project. Only for use while one is open. */
export function useProject<T>(selector: (project: Project) => T): T {
  return useEditor((state) => selector(state.project!));
}
