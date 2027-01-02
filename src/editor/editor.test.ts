import { beforeEach, expect, test } from "vitest";
import { blank } from "../test/desktop";
import { editor, selectionOf, type Selection } from "./editor";

beforeEach(() => editor.open("C:\\Stories\\Test", { ...blank, translations: { fr: { texts: {} } } }));

test("only what is in the story can be chosen", () => {
  const chosen = { kind: "scenes", id: "scn_first" };
  const wrong = [
    { kind: "scenes", id: "scn_gone" },
    { kind: "scenes", id: "constructor" },
    { kind: "translation", language: "toString" },
    { kind: "translation", language: "de" },
    { kind: "quests", id: "qst_gone" },
    // What the types do not allow, but a cast would let through.
    { kind: "project", id: "project" },
    { kind: "settings", id: "settings" },
    { kind: "toString", id: "x" },
    { kind: "scenes" },
  ];
  for (const selection of wrong) {
    editor.select(selection as Selection);
    expect(editor.state.selection, JSON.stringify(selection)).toEqual(chosen);
  }
  editor.select(selectionOf({ kind: "project", id: "project" }));
  expect(editor.state.selection).toEqual({ kind: "project" });
  editor.select(selectionOf({ kind: "translation", id: "fr" }));
  expect(editor.state.selection).toEqual({ kind: "translation", language: "fr" });
});
