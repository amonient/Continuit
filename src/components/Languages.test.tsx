import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { editor } from "../editor/editor";
import type { Project } from "../story/model";
import { blank, desktop, show } from "../test/desktop";

const story: Project = {
  ...blank,
  settings: { ...blank.settings, name: "Mill" },
  world: { ...blank.world, items: [{ id: "itm_gold", name: "Gold", max: 9 }] },
  scenes: {
    scn_first: {
      name: "Yard",
      blocks: [
        { type: "dialogue", id: "blk_a", speaker: "narrator", text: "You have {itm_gold} gold." },
        { type: "dialogue", id: "blk_b", speaker: "narrator", text: "Night falls." },
      ],
    },
  },
};

const panel = () => within(screen.getByRole("complementary", { name: "Inspector" }));
const texts = (language: string) => editor.state.project!.translations![language]!.texts;

async function addFrench() {
  show(story);
  const user = userEvent.setup({ applyAccept: false });
  await user.click(screen.getByTitle("Project settings"));
  await user.selectOptions(panel().getByLabelText("Translate into"), "French");
  return user;
}

const upload = (user: ReturnType<typeof userEvent.setup>, text: string) =>
  user.upload(panel().getByLabelText("Translated spreadsheet"), new File([text], "back.csv"));

test("a story is translated by hand, and says how far it is", async () => {
  const user = await addFrench();
  expect(panel().getByRole("heading", { name: "French" })).toBeTruthy();
  const field = () => panel().getByLabelText("French for You have {Gold} gold.");
  await user.click(field());
  await user.paste("Tu as {gold} pièces.");
  expect(texts("fr").blk_a).toEqual({ from: "You have {itm_gold} gold.", to: "Tu as {itm_gold} pièces." });
  // It stays in view, though it is done.
  expect((field() as HTMLTextAreaElement).value).toBe("Tu as {Gold} pièces.");
  await user.clear(field());
  expect(texts("fr")).toEqual({});
  await user.click(field());
  await user.paste("Tu as de l’or.");
  expect(panel().getByText("What is in braces is not the same as above.")).toBeTruthy();

  await user.click(panel().getByRole("button", { name: "Project settings" }));
  const list = within(panel().getByRole("list", { name: "Translations" }));
  expect(list.getByRole("button").textContent).toMatch(/^French\d+ of \d+ to do$/);
  // The story cannot be translated into its own language.
  const own = panel().getByLabelText("Written in");
  expect(within(own).queryByRole("option", { name: "French" })).toBeNull();
  await user.selectOptions(own, "Dutch");
  expect(editor.state.project!.settings.language).toBe("nl");
  await user.selectOptions(panel().getByLabelText("Written in"), "English");
  expect(editor.state.project!.settings).not.toHaveProperty("language");
});

test("goes to a translator and comes back", async () => {
  const user = await addFrench();
  desktop.chosen = "C:\\Mill French.xlsx";
  await user.click(panel().getByRole("button", { name: "Export for the translator" }));
  expect(await panel().findByText("Exported")).toBeTruthy();
  expect(desktop.scripts[0]).toMatchObject({ kind: "xlsx", to: desktop.chosen });
  expect(JSON.stringify(desktop.scripts[0]!.parts)).toContain("French (fr)");

  const head = "ID,Text,French (fr)\n";
  await upload(user, `${head}blk_a,You have {Gold} gold.,Tu as {Gold} pièces.\nblk_b,Night fell.,La nuit est tombée.\nblk_x,Old,Vieux`);
  expect(await panel().findByText("2 translations loaded. 1 was for texts that are not in the story any more.")).toBeTruthy();
  expect(texts("fr").blk_a!.to).toBe("Tu as {itm_gold} pièces.");
  // The one that changed since is pointed out, until the author says it will do.
  expect(panel().getByText("Night fell.")).toBeTruthy();
  await user.click(panel().getByRole("button", { name: "Still right" }));
  expect(texts("fr").blk_b).toEqual({ from: "Night falls.", to: "La nuit est tombée." });

  await upload(user, `${head}blk_b,Night falls.,La nuit est tombée.`);
  expect(await panel().findByText("There is nothing new in this file.")).toBeTruthy();
  await upload(user, "ID,Text,German (de)\nblk_b,Night falls.,Es wird Nacht.");
  expect((await panel().findByRole("alert")).textContent).toBe("This file has a translation into German, not French.");
  await upload(user, "Name\nx");
  expect((await panel().findByRole("alert")).textContent).toContain("no column called ID");

  // Loading is one step to undo.
  editor.undo();
  editor.undo();
  expect(texts("fr")).toEqual({});
});

test("asks where the translation is when the file does not say", async () => {
  const user = await addFrench();
  await upload(user, "ID,Text,Comment,Traduction\nblk_b,Night falls.,ok,La nuit tombe.");
  const dialog = within(await screen.findByRole("dialog", { name: "Load French" }));
  expect((dialog.getByRole("combobox") as HTMLSelectElement).selectedOptions[0]!.textContent).toBe("Traduction");
  await user.click(dialog.getByRole("button", { name: "Load" }));
  expect(await panel().findByText("1 translation loaded.")).toBeTruthy();
  expect(texts("fr").blk_b!.to).toBe("La nuit tombe.");
});

test("finds a text, and the scene it is in", async () => {
  const user = await addFrench();
  const list = () => within(panel().getByRole("list", { name: "Texts" })).getAllByRole("listitem");
  const all = list().length;
  await user.type(panel().getByLabelText("Search the texts"), "night");
  expect(all).toBeGreaterThan(2);
  expect(list()).toHaveLength(1);
  await user.click(panel().getByRole("button", { name: "Yard" }));
  expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_first" });
});

test("an export says which translations have gaps", async () => {
  const user = await addFrench();
  await user.click(screen.getByRole("button", { name: "Export" }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText("French is not finished. What is missing shows in English.")).toBeTruthy();
  await user.click(dialog.getByRole("button", { name: "Close" }));

  await user.click(panel().getByRole("button", { name: "Remove French" }));
  expect(editor.state.project).not.toHaveProperty("translations");
  editor.undo();
  expect(texts("fr")).toEqual({});
});

test("says when a text is too long for a spreadsheet", async () => {
  const long = { type: "dialogue" as const, id: "blk_long", speaker: "narrator" as const, text: "a".repeat(40_000) };
  show({ ...blank, scenes: { scn_first: { name: "Opening", blocks: [long] } } });
  await userEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(screen.queryByText(/too long for a cell/)).toBeNull();
  await userEvent.click(screen.getByRole("radio", { name: "Spreadsheet" }));
  expect(screen.getByText(/^One text is too long for a cell in Excel/)).toBeTruthy();
});

test("a scene without a name can still be gone to", async () => {
  const say = (id: string) => ({ type: "dialogue" as const, id, speaker: "narrator" as const, text: `Line ${id}` });
  const scenes = { scn_first: { name: "", blocks: [say("blk_a")] }, scn_b: { name: "  ", blocks: [say("blk_b")] } };
  show({ ...blank, scenes, translations: { fr: { texts: {} } } });
  act(() => editor.select({ kind: "translation", language: "fr" }));
  const untitled = panel().getAllByRole("button", { name: "Untitled" });
  expect(untitled).toHaveLength(2);
  await userEvent.click(untitled[1]!);
  expect(editor.state.selection).toEqual({ kind: "scenes", id: "scn_b" });
});

test("a file that is still being read does not end up in another project", async () => {
  const user = await addFrench();
  const file = new File(["ID,Text,French (fr)\nblk_b,Night falls.,La nuit tombe."], "back.csv");
  const whole = await file.arrayBuffer();
  let finish = () => {};
  file.arrayBuffer = () => new Promise((done) => (finish = () => done(whole)));
  await user.upload(panel().getByLabelText("Translated spreadsheet"), file);
  act(() => {
    editor.open("C:\\Stories\\Copy", { ...story, translations: { fr: { texts: {} } } });
    editor.select({ kind: "translation", language: "fr" });
  });
  await act(async () => finish());
  await act(() => new Promise((done) => setTimeout(done, 20)));
  expect(texts("fr")).toEqual({});
});
