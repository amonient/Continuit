import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "./App";
import { startAppearance } from "./appearance";
import { contrast } from "./page/look";
import { readFileSync } from "node:fs";

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  startAppearance();
});

const now = () => document.documentElement.dataset.theme;

test("the app is as dark as the computer, until the author chooses", async () => {
  const listeners = new Set<() => void>();
  const computer = {
    matches: true,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal("matchMedia", () => computer);
  startAppearance();
  render(<App />);
  expect(now()).toBe("dark");
  computer.matches = false;
  act(() => listeners.forEach((listener) => listener()));
  expect(now()).toBe("light");

  const field = screen.getByRole<HTMLSelectElement>("combobox", { name: "Colours of the app" });
  expect(field.value).toBe("system");
  await userEvent.selectOptions(field, "Dark");
  expect(now()).toBe("dark");
  // It is still so the next time.
  act(startAppearance);
  expect(now()).toBe("dark");
  expect(listeners.size).toBe(1);
  await userEvent.selectOptions(field, "Same as computer");
  expect(now()).toBe("light");
});

test("everything can be read in both", () => {
  // Importing it gives nothing in a test.
  const theme = readFileSync("src/theme.css", "utf8");
  const [light, dark] = theme.split('[data-theme="dark"] {').map((part) =>
    Object.fromEntries([...part.matchAll(/--color-([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, color]) => [name, color!])),
  ) as [Record<string, string>, Record<string, string>];
  // What is not there in the dark was forgotten.
  expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  const poor: string[] = [];
  for (const [name, colors] of Object.entries({ light, dark })) {
    const check = (text: string, on: string, least: number) => {
      const found = contrast(colors[text] ?? text, colors[on]!);
      if (found < least) poor.push(`${name}: ${text} on ${on} is ${found.toFixed(2)}`);
    };
    for (const text of ["ink", "muted", "story", "warning-ink"]) {
      for (const on of ["paper", "field", "warning-tint", "broken-tint"]) check(text, on, 4.5);
    }
    for (const on of ["navy", "navy-hover", ...Object.keys(colors).filter((c) => c.startsWith("tag-"))]) check("#ffffff", on, 4.5);
    for (const shape of ["mark", "story", "quest", "warning", "broken"]) check(shape, "paper", 3);
    for (const tag of Object.keys(colors).filter((c) => c.startsWith("tag-"))) check(tag, "paper", 3);
  }
  expect(poor).toEqual([]);
});
