import { useSyncExternalStore } from "react";
import { editor } from "../editor/editor";
import * as platform from "../platform";
import type { Replay } from "../simulator/model";
import type { Project } from "../story/model";
import type { Alert, Found, NotProven, Route, RuleResult, Severity } from "./model";
import { stillThere } from "./words";

/** The way to an alert, as shown on the map. */
export interface Way {
  alert: Found;
  /** `null` until the engine has answered. */
  route: Route | null;
  /** Set when the engine has no answer. */
  hasFailed?: true;
}

export interface AlertState {
  /** "checking" only shows once it takes long enough to notice. */
  status: "waiting" | "checking" | "checked" | "unavailable";
  alerts: readonly Alert[];
  /**
   * The same alerts by the ID of their scene or entity. A list stays the same
   * object while its contents do, so that only what changed is drawn again.
   */
  byId: ReadonlyMap<string, readonly Alert[]>;
  /** What became of each rule, by its ID. */
  rules: ReadonlyMap<string, RuleResult>;
  notProven: NotProven;
  /** The IDs that `notProven` is about. */
  unproven: ReadonlySet<string>;
  way: Way | null;
  /** The last draft that had every route tried, or 0. */
  tried: number;
}

const proven: NotProven = { softLocks: false, unreached: [], speakers: [], rules: [] };
const none: ReadonlySet<string> = new Set();

const empty: AlertState = {
  status: "waiting",
  alerts: [],
  byId: new Map(),
  rules: new Map(),
  notProven: proven,
  unproven: none,
  way: null,
  tried: 0,
};

let state = empty;
const listeners = new Set<() => void>();

function set(change: Partial<AlertState>) {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Whether an alert is about one of the ways out of its scene. */
export function isAbout({ place }: Alert, exit: string): boolean {
  return (place.part ?? place.block) === exit;
}

/** Reads the alerts. The selector must return part of the state, not a copy. */
export function useAlerts<T>(selector: (state: AlertState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state));
}

export function worst(alerts: readonly Alert[] | undefined): Severity | null {
  if (!alerts?.length) return null;
  return alerts.some((alert) => alert.severity === "broken") ? "broken" : "warning";
}

export type Marks = ReadonlyMap<string, Severity>;

/** The blocks, options and branches that the alerts in a scene are about. */
export function marksOf(alerts: readonly Alert[] | undefined): Marks {
  const marks = new Map<string, Severity>();
  for (const { place, severity } of alerts ?? []) {
    for (const id of [place.block, place.part]) {
      if (id && marks.get(id) !== "broken") marks.set(id, severity);
    }
  }
  return marks;
}

/** Tells alerts apart, and stays the same when the checks run again. */
export function keyOf({ place, problem }: Found): string {
  return JSON.stringify([place, problem]);
}

/** Shows a rule that holds as if it were an alert, for the way there. */
export function asFound({ rule, route }: RuleResult): Found {
  return { place: { kind: "rules", id: rule }, severity: "fine", problem: { type: "ruleHolds" }, route };
}

// ---- Checking ----

/** How long to wait for a pause in the editing, and at most. */
const pause = 300;
const longest = 2000;
/** How long the routes can take before saying so. */
const patience = 400;

let timer: ReturnType<typeof setTimeout> | undefined;
let waitingSince = 0;
/** Whether the engine has yet to be sent the story as it is now. */
let isBehind = false;
let sending: Promise<void> | null = null;
/** Whether the engine is being given a draft right now. */
let isAsking = false;
/** Whether the engine could not take the last draft. */
let hasFailed = false;
/** Told each time the engine has a new draft. */
let onDraft = () => {};
/** Grows when another project is opened, so that old answers are ignored. */
let session = 0;

/** What each check said last. The routes can be a draft behind. */
let instant: readonly Alert[] = [];
let tried: { number: number; alerts: readonly Alert[]; rules: readonly RuleResult[] } = {
  number: 0,
  alerts: [],
  rules: [],
};
let trying = 0;

/**
 * Checks the story after every change to it. `whenSent` runs each time the
 * engine has caught up with the story. Returns a way to stop.
 */
export function startChecks(whenSent: () => void): () => void {
  onDraft = whenSent;
  let path = "";
  let last: Project | null = null;
  let highlight = editor.state.highlight;

  function onChange() {
    const now = editor.state;
    // The map can only point out one thing at a time.
    if (now.highlight !== highlight) {
      highlight = now.highlight;
      if (highlight) hideWay();
    }
    const { project } = now;
    if (project === last) return;
    const isOther = now.path !== path || !project || !last;
    // Moving a scene on the map changes nothing in the story.
    const isSame =
      project &&
      last &&
      project.settings === last.settings &&
      project.world === last.world &&
      project.scenes === last.scenes;
    [path, last] = [now.path, project];
    if (isOther) {
      forget();
      isBehind = project !== null;
      if (project) void send();
      else platform.stopChecks().catch(() => {});
    } else if (!isSame) {
      isBehind = true;
      waitingSince ||= Date.now();
      clearTimeout(timer);
      const wait = Math.min(pause, waitingSince + longest - Date.now());
      timer = setTimeout(() => void send(), Math.max(0, wait));
    }
  }

  const stop = editor.subscribe(onChange);
  onChange();
  return () => {
    stop();
    forget();
  };
}

function forget() {
  session += 1;
  clearTimeout(timer);
  waitingSince = 0;
  instant = [];
  tried = { number: 0, alerts: [], rules: [] };
  trying = 0;
  set(empty);
}

/** Waits until the engine has the story as it is now, if that works. */
export async function storyInEngine(): Promise<boolean> {
  // What failed before can work by now.
  if (hasFailed) isBehind = true;
  if (isBehind || sending) await send();
  return !hasFailed;
}

/** Sends the story to be checked, one draft at a time. */
function send(): Promise<void> {
  clearTimeout(timer);
  waitingSince = 0;
  sending ??= sendAll().finally(() => {
    sending = null;
  });
  return sending;
}

async function sendAll() {
  while (isBehind) {
    isBehind = false;
    const { project } = editor.state;
    if (!project) return;
    const current = session;
    isAsking = true;
    try {
      const { number, alerts } = await platform.checkStory(project).finally(() => {
        isAsking = false;
      });
      hasFailed = false;
      if (current !== session) continue;
      instant = alerts;
      combine();
      void tryRoutes(number);
      if (!isBehind) onDraft();
    } catch {
      hasFailed = true;
      if (current === session) set({ status: "unavailable" });
    }
  }
}

async function tryRoutes(number: number) {
  // Only words have changed, so the answer is known or on its way.
  if (number === trying) {
    if (tried.number === number) set({ status: "checked" });
    return;
  }
  trying = number;
  const current = session;
  const isCurrent = () => trying === number && current === session;
  const slow = setTimeout(() => isCurrent() && set({ status: "checking" }), patience);
  try {
    const result = await platform.checkRoutes(number);
    if (!isCurrent()) return;
    if (!result) {
      // The engine no longer has this draft. The next one is tried, even if only words have changed.
      trying = 0;
      if (!isAsking && !isBehind) set({ status: "unavailable" });
      return;
    }
    const { notProven, ...found } = result;
    tried = { number, ...found };
    const rules = new Map(found.rules.map((result) => [result.rule, result]));
    const unproven = [...notProven.unreached, ...notProven.speakers].map((spot) => spot.id);
    set({ status: "checked", tried: number, rules, notProven, unproven: unproven.length ? new Set(unproven) : none });
    combine();
    refreshWay();
  } catch {
    if (!isCurrent()) return;
    trying = 0;
    set({ status: "unavailable" });
  } finally {
    clearTimeout(slow);
  }
}

function combine() {
  const { project } = editor.state;
  // The routes can still be about something that was deleted since.
  const alerts = [...instant, ...tried.alerts].filter(
    ({ place }) => project && stillThere(place, project),
  );
  const grouped = new Map<string, Alert[]>();
  for (const alert of alerts) {
    const group = grouped.get(alert.place.id);
    if (group) group.push(alert);
    else grouped.set(alert.place.id, [alert]);
  }
  const byId = new Map<string, readonly Alert[]>();
  for (const [id, group] of grouped) {
    const before = state.byId.get(id);
    const isSame = before && JSON.stringify(before) === JSON.stringify(group);
    byId.set(id, isSame ? before : group);
  }
  set({ alerts, byId });
}

// ---- The way to an alert ----

/** Shows on the map how play gets to an alert, if it has a way there. */
export function showWay(alert: Found) {
  if (alert.route === null) return hideWay();
  set({ way: { alert, route: null } });
  void fetchWay(alert);
}

export function hideWay() {
  if (state.way) set({ way: null });
}

async function fetchWay(alert: Found) {
  const { number } = tried;
  const route = await platform.alertRoute(number, alert.route!).catch(() => null);
  // Another alert may have been chosen meanwhile, or the story changed.
  if (state.way?.alert !== alert) return;
  // When the routes have been tried again, it is asked for once more.
  set({ way: route ? { alert, route } : { alert, route, hasFailed: true } });
}

/** How to play to an alert, unless the story has changed since. */
export async function replayOf(alert: Found): Promise<Replay | null> {
  if (alert.route === null) return null;
  return platform.alertReplay(tried.number, alert.route).catch(() => null);
}

/** Follows the story: a fault that is fixed has no way there any more. */
function refreshWay() {
  const { way } = state;
  if (!way) return;
  const key = keyOf(way.alert);
  const holding = tried.rules.filter(({ verdict }) => verdict === "holds").map(asFound);
  const now = [...tried.alerts, ...holding].find((found) => keyOf(found) === key);
  if (!now || now.route === null) return hideWay();
  // The old way stays on show until the new one is here.
  set({ way: { alert: now, route: way.route } });
  void fetchWay(now);
}
