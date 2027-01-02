import { act } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { blank, desktop } from "../test/desktop";
import { editor } from "./editor";
import { recentProjects, startAutosave } from "./session";

const full = { kind: "other", message: "The disk is full.", files: [] };
const rename = (name: string) =>
  editor.edit((p) => {
    p.settings.name = name;
  });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

let stop: () => void;
/** How the last changes are doing, each time that changes. */
let states: string[];

beforeEach(() => {
  vi.useFakeTimers();
  stop = startAutosave();
  editor.open("C:\\Stories\\Test", blank);
  states = [];
  let last = editor.state.save;
  const stopWatching = editor.subscribe(() => {
    if (editor.state.save !== last) states.push((last = editor.state.save).state);
  });
  const stopSaving = stop;
  stop = () => {
    stopWatching();
    stopSaving();
  };
});

afterEach(() => {
  stop();
  vi.useRealTimers();
});

test("tries again by itself after a save that failed", async () => {
  desktop.failure = full;
  rename("Mine");
  await wait(1000);
  expect(editor.state.save.state).toBe("failed");
  states = [];
  await wait(60_000);
  // Nobody is told the same thing over and over.
  expect(states).toEqual([]);
  desktop.failure = null;
  await wait(60_000);
  expect(desktop.saves.map(({ project }) => project.settings.name)).toEqual(["Mine"]);
  expect(editor.state.save.state).toBe("saved");
});

test("saves an edit soon, also while waiting to try again", async () => {
  desktop.failure = full;
  rename("One");
  // Long enough to wait a minute each time.
  await wait(200_000);
  desktop.failure = null;
  rename("Two");
  await wait(1000);
  expect(desktop.saves.map(({ project }) => project.settings.name)).toEqual(["Two"]);
});

test("leaves a conflict to the author", async () => {
  desktop.failure = { kind: "changedOnDisk", message: "Files were changed.", files: [] };
  rename("Mine");
  await wait(1000);
  desktop.failure = null;
  await wait(200_000);
  expect(desktop.saves).toEqual([]);
});

test("a project is listed under its new name as soon as that is saved", async () => {
  localStorage.setItem("continuit.recent", JSON.stringify([null, { path: 3 }, { path: "C:\\Other", name: "Other" }, "x"]));
  expect(recentProjects()).toEqual([{ path: "C:\\Other", name: "Other" }]);
  rename("Renamed");
  await wait(1000);
  expect(recentProjects()).toEqual([{ path: "C:\\Stories\\Test", name: "Renamed" }, { path: "C:\\Other", name: "Other" }]);

  // A list that cannot be kept is no reason to say that the story was not saved.
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Full");
  });
  rename("Again");
  await wait(1000);
  expect(editor.state.save.state).toBe("saved");
  full.mockRestore();
});
