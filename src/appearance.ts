/** Whether the app is light or dark. It is kept on this computer, not in a project. */

import { useSyncExternalStore } from "react";
import { dressWindows } from "./platform";

export type Appearance = "system" | "light" | "dark";

const key = "continuit.appearance";
const listeners = new Set<() => void>();
let chosen: Appearance = "system";
let isDark = false;
let computer: MediaQueryList | undefined;

function apply() {
  isDark = chosen === "system" ? (computer?.matches ?? false) : chosen === "dark";
  document.documentElement.dataset.theme = isDark ? "dark" : "light";
  listeners.forEach((listener) => listener());
}

/** The title bars and the guide are not ours to draw. */
function dress() {
  // They can stay as they are where that does not work.
  dressWindows(chosen === "system" ? null : chosen).catch(() => {});
}

/** To call before anything is drawn. */
export function startAppearance() {
  const kept = localStorage.getItem(key);
  chosen = kept === "light" || kept === "dark" ? kept : "system";
  computer?.removeEventListener("change", apply);
  computer = window.matchMedia?.("(prefers-color-scheme: dark)");
  computer?.addEventListener("change", apply);
  apply();
  if (chosen !== "system") dress();
}

export function setAppearance(next: Appearance) {
  chosen = next;
  localStorage.setItem(key, next);
  apply();
  dress();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useAppearance = () => useSyncExternalStore(subscribe, () => chosen);

/** For what is drawn by hand, and so has to be drawn again. */
export const useIsDark = () => useSyncExternalStore(subscribe, () => isDark);
