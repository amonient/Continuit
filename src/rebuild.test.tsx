import { act } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { save } from "./editor/session";
import { blank, desktop, show } from "./test/desktop";
import { rebuild, withOriginalIds } from "./test/rebuild";
import { readProject, samples, tidy } from "./test/samples";

describe("Rebuilding a sample on screen", () => {
  for (const [name, folder] of Object.entries(samples)) {
    it(`matches the original: ${name}`, { timeout: 60_000 }, async () => {
      const original = readProject(folder);
      show(blank);
      await act(() => rebuild(original, () => act(async () => {})));
      await act(async () => void (await save()));
      const made = desktop.saves.at(-1)!.project;
      const { settings, world, scenes } = original;
      expect(tidy(withOriginalIds(original, made))).toEqual({ settings, world, scenes });
    });
  }
});
