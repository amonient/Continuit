import { useSyncExternalStore } from "react";
import { editor } from "../editor/editor";
import * as platform from "../platform";
import type { Project } from "../story/model";
import type { Alert, NotProven, Route, Severity } from "./model";
import { stillThere } from "./words";

/** The way to an alert, as shown on the map. */
export interface Way {
  alert: Alert;
  /** `null` until the engine has answered. */
  route: Route | null;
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
  notProven: NotProven;
  /** The IDs that `notProven` is about. */
  unproven: ReadonlySet<string>;
  way: Way | null;
}

const proven: NotProven = { softLocks: false, unreached: [], speakers: [] };
const none: ReadonlySet<string> = new Set();

const empty: AlertState = {
  status: "waiting",
  alerts: [],
  byId: new Map(),
  notProven: proven,
  unproven: none,
  way: null,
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
export function keyOf({ place, problem }: Alert): string {
  return JSON.stringify([place, problem]);
}

// ---- Checking ----

/** How long to wait for a pause in the editing, and at most. */
const pause = 300;
const longest = 2000;
/** How long the routes can take before saying so. */
const patience = 400;

let timer: ReturnType<typeof setTimeout> | undefined;
let waitingSince = 0;
let sending = false;
let sendAgain = false;
/** Grows when another project is opened, so that old answers are ignored. */
let session = 0;

/** What each check said last. The routes can be a draft behind. */
let instant: readonly Alert[] = [];
let tried: { number: number; alerts: readonly Alert[] } = { number: 0, alerts: [] };
let trying = 0;

/** Checks the story after every change to it. Returns a way to stop. */
export function startChecks(): () => void {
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
      if (project) void send();
      else platform.stopChecks().catch(() => {});
    } else if (!isSame) {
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
  tried = { number: 0, alerts: [] };
  trying = 0;
  set(empty);
}

/** Sends the story to be checked, one draft at a time. */
async function send() {
  clearTimeout(timer);
  waitingSince = 0;
  if (sending) {
    sendAgain = true;
    return;
  }
  sending = true;
  const { project } = editor.state;
  const current = session;
  try {
    if (project) {
      const { number, alerts } = await platform.checkStory(project);
      if (current === session) {
        instant = alerts;
        combine();
        void tryRoutes(number);
      }
    }
  } catch {
    if (current === session) set({ status: "unavailable" });
  } finally {
    sending = false;
    if (sendAgain) {
      sendAgain = false;
      void send();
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
    if (!result || !isCurrent()) return;
    tried = { number, alerts: result.alerts };
    const { notProven } = result;
    const unproven = [...notProven.unreached, ...notProven.speakers].map((spot) => spot.id);
    set({ status: "checked", notProven, unproven: unproven.length ? new Set(unproven) : none });
    combine();
    refreshWay();
  } catch {
    if (isCurrent()) set({ status: "unavailable" });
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
export function showWay(alert: Alert) {
  if (alert.route === null) return hideWay();
  set({ way: { alert, route: null } });
  void fetchWay(alert);
}

export function hideWay() {
  if (state.way) set({ way: null });
}

async function fetchWay(alert: Alert) {
  const { number } = tried;
  const route = await platform.alertRoute(number, alert.route!).catch(() => null);
  // Another alert may have been chosen meanwhile, or the story changed.
  if (route && state.way?.alert === alert) set({ way: { alert, route } });
}

/** Follows the story: a fault that is fixed has no way there any more. */
function refreshWay() {
  const { way } = state;
  if (!way) return;
  const key = keyOf(way.alert);
  const now = tried.alerts.find((alert) => keyOf(alert) === key);
  if (!now) return hideWay();
  // The old way stays on show until the new one is here.
  set({ way: { alert: now, route: way.route } });
  void fetchWay(now);
}
