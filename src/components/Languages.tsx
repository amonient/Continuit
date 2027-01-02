import { useDeferredValue, useMemo, useRef, useState } from "react";
import { editor, useEditor, useProject, type Failure } from "../editor/editor";
import { asFailure, chooseExport, exportSpreadsheet } from "../platform";
import { countCut } from "../script/spreadsheet";
import { kindOf } from "../story/create";
import type { Project } from "../story/model";
import { withNames } from "../story/text";
import { languageName, languages, usual } from "../translate/languages";
import { load, look, type Returned } from "../translate/load";
import { readTables } from "../translate/table";
import { countStates, originals, stateOf, type Original } from "../translate/texts";
import { AddButton, Button, Dialog, Field, PrimaryButton, Select, TextInput } from "./fields";
import { Writing } from "./Writing";

/** Lists what the story is translated into, in the project settings. */
export function LanguageList() {
  const project = useProject((p) => p);
  const own = project.settings.language ?? usual;
  const translated = Object.keys(project.translations ?? {}).sort(byName);
  // One that is not on the list can still be in the project's files.
  const all = languages.some(([code]) => code === own) ? languages : [...languages, [own, languageName(own)] as const];
  return (
    <section aria-label="Languages" className="space-y-3 border-t border-line pt-4">
      <div>
        <h3 className="text-lg font-semibold">Languages</h3>
        <p className="text-muted">Players of the web page can pick one. In Unity and Godot, your game does.</p>
      </div>
      <Field label="Written in">
        <Select
          value={own}
          options={all.filter(([code]) => !translated.includes(code))}
          onChange={(language) =>
            editor.edit((p) => {
              if (language === usual) delete p.settings.language;
              else p.settings.language = language;
            })
          }
        />
      </Field>
      {translated.length > 0 && (
        <ul aria-label="Translations" className="divide-y divide-line border-y border-line">
          {translated.map((language) => (
            <li key={language}>
              <button
                type="button"
                className="flex min-h-10 w-full items-center justify-between gap-3 px-1 text-left font-medium text-story hover:bg-field"
                onClick={() => editor.select({ kind: "translation", language })}
              >
                {languageName(language)}
                <span className="font-normal text-muted">{progress(project, language)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Select
        label="Translate into"
        value=""
        options={[["", "Translate into…"], ...languages.filter(([code]) => code !== own && !translated.includes(code))]}
        onChange={(language) => {
          if (!language) return;
          editor.edit((p) => {
            p.translations = { ...p.translations, [language]: { texts: {} } };
          });
          editor.select({ kind: "translation", language });
        }}
      />
    </section>
  );
}

const byName = (a: string, b: string) => languageName(a).localeCompare(languageName(b), "en");

function progress(project: Project, language: string): string {
  const { done, ...rest } = countStates(project, language);
  const left = Object.values(rest).reduce((sum, count) => sum + count);
  return left === 0 ? "Done" : `${left.toLocaleString("en")} of ${(left + done).toLocaleString("en")} to do`;
}

/** How many texts are shown at first, so that a long story opens at once. */
const page = 50;

/** One translation: its way to a translator and back, and each text in it. */
export function TranslationEditor({ language }: { language: string }) {
  const project = useProject((p) => p);
  const name = languageName(language);
  const [filter, setFilter] = useState<"left" | "all">("left");
  const [search, setSearch] = useState("");
  const [loads, setLoads] = useState(0);
  const [most, setMost] = useState(page);
  const texts = project.translations![language]!.texts;
  const all = originals(project);
  const count = countStates(project, language);
  const left = all.length - count.done;

  const wanted = useDeferredValue(search.trim().toLowerCase());
  // Something that is done stays on the list, or it would go while it is typed.
  const listed = useMemo(() => {
    const { texts } = editor.state.project!.translations![language]!;
    return all.filter((original) => {
      const translated = texts[original.key];
      if (wanted) {
        const words = [original.text, translated?.to ?? "", original.scene?.name ?? "", original.speaker];
        return words.some((text) => text.toLowerCase().includes(wanted));
      }
      return filter === "all" || stateOf(original, translated) !== "done";
    });
  }, [all, language, filter, wanted, loads]);

  return (
    <div className="space-y-4">
      <div>
        <AddButton icon="left" onClick={() => editor.select({ kind: "project" })}>
          Project settings
        </AddButton>
        <h2 className="mt-1 text-xl font-semibold">{name}</h2>
        <p className="text-muted">
          {left === 0
            ? "Everything is translated."
            : [
                `${(count.done + count.changed + count.values).toLocaleString("en")} of ${all.length.toLocaleString("en")} texts are translated.`,
                count.changed > 0 && `${count.changed.toLocaleString("en")} changed since.`,
                count.values > 0 && `${count.values.toLocaleString("en")} with other values in braces.`,
              ]
                .filter(Boolean)
                .join(" ")}{" "}
          {count.missing > 0 && `What is missing shows in ${languageName(project.settings.language ?? usual)}.`}
        </p>
      </div>
      <Exchange language={language} onLoad={() => setLoads(loads + 1)} />
      <div className="flex gap-2 border-t border-line pt-4">
        <Select
          label="Show"
          className="w-44 shrink-0"
          value={filter}
          options={[
            ["left", "Still to do"],
            ["all", "All texts"],
          ]}
          onChange={(next) => {
            setFilter(next);
            setMost(page);
            // Choosing it again is how the list is brought up to date.
            setLoads(loads + 1);
          }}
        />
        <TextInput label="Search the texts" placeholder="Search" value={search} onChange={setSearch} />
      </div>
      {listed.length === 0 ? (
        <p className="text-muted">{wanted ? "Nothing has that in it." : "Nothing is left to do."}</p>
      ) : (
        <ul aria-label="Texts" className="space-y-5">
          {listed.slice(0, most).map((original) => (
            <li key={original.key}>
              <Text original={original} language={language} translated={texts[original.key]} />
            </li>
          ))}
        </ul>
      )}
      {listed.length > most && (
        <Button onClick={() => setMost(most + page * 2)}>
          Show more ({(listed.length - most).toLocaleString("en")})
        </Button>
      )}
      <div className="border-t border-line pt-4">
        <Button
          onClick={() => {
            editor.edit((p) => {
              delete p.translations![language];
              if (Object.keys(p.translations!).length === 0) delete p.translations;
            });
            editor.select({ kind: "project" });
          }}
        >
          Remove {name}
        </Button>
      </div>
    </div>
  );
}

interface TextProps {
  original: Original;
  language: string;
  translated: { from: string; to: string } | undefined;
}

function Text({ original, language, translated }: TextProps) {
  const world = useProject((p) => p.world);
  const { key, text, isScript, scene, speaker, emotion, type, onlyIf, isTurn } = original;
  const names = (text: string) => (isScript ? withNames(text, world) : text);
  const state = stateOf(original, translated);
  const label = `${languageName(language)} for ${names(text)}`;
  const about = [type === "Line" ? speaker : type, emotion, isTurn ? onlyIf : onlyIf && `only if ${onlyIf}`].filter(Boolean).join(", ");

  const change = (to: string, merge?: string) =>
    editor.edit(
      (p) => {
        const { texts } = p.translations![language]!;
        if (to.trim()) texts[key] = { from: text, to };
        else delete texts[key];
      },
      { merge },
    );

  return (
    <div className="space-y-1">
      <p className="text-muted">
        {scene && (
          <>
            <button
              type="button"
              className="font-medium text-story hover:underline"
              onClick={() => editor.select({ kind: kindOf(scene.id) ?? "scenes", id: scene.id })}
            >
              {scene.name}
            </button>
            {": "}
          </>
        )}
        {about}
      </p>
      <p dir="auto" className="whitespace-pre-line select-text wrap-anywhere">
        {names(text)}
      </p>
      {state === "changed" && (
        <div className="flex items-center gap-3 border-l-3 border-control pl-2.5">
          <p className="flex-1 select-text wrap-anywhere">
            <span className="text-muted">This was translated from:</span> {names(translated!.from)}
          </p>
          <Button onClick={() => change(translated!.to)}>Still right</Button>
        </div>
      )}
      {state === "values" && (
        <p className="border-l-3 border-control pl-2.5 text-muted">
          What is in braces is not the same as above.
        </p>
      )}
      {isScript ? (
        <Writing label={label} value={translated?.to ?? ""} onChange={change} />
      ) : (
        <TextInput label={label} value={translated?.to ?? ""} onChange={change} />
      )}
    </div>
  );
}

/** Says that a spreadsheet does not have everything. */
export function sayCut(count: number): string {
  return count === 1
    ? "One text is too long for a cell in Excel, so only the start of it is in the file."
    : `${count.toLocaleString("en")} texts are too long for a cell in Excel, so only the start of them is in the file.`;
}

/** Where the last spreadsheet went, by project and language. */
const placesKey = "continuit.translations";

function places(): Record<string, string> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(placesKey) ?? "{}");
    return typeof kept === "object" && kept !== null ? (kept as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** Sends the texts to a translator, and takes them back. */
function Exchange({ language, onLoad }: { language: string; onLoad: () => void }) {
  const path = useEditor((s) => s.path);
  const name = languageName(language);
  const file = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [asking, setAsking] = useState<Returned | null>(null);

  async function attempt(run: () => Promise<void>) {
    setSaid("");
    setFailure(null);
    try {
      await run();
    } catch (error) {
      setFailure(asFailure(error));
    }
  }

  async function send() {
    const project = editor.state.project!;
    const place = `${path}|${language}`;
    const title = project.settings.name.replace(/[<>:"/\\|?*]/g, "").trim() || "Story";
    const to = await chooseExport(places()[place] ?? `${title} ${name}.xlsx`, "xlsx");
    if (!to) return;
    await exportSpreadsheet(path, to, project, language);
    localStorage.setItem(placesKey, JSON.stringify({ ...places(), [place]: to }));
    const cut = countCut(project, language);
    setSaid(cut > 0 ? `Exported. ${sayCut(cut)}` : "Exported");
  }

  async function read(chosen: File) {
    const returned = look(await readTables(new Uint8Array(await chosen.arrayBuffer())), language);
    if (returned.other) {
      throw new Error(`This file has a translation into ${languageName(returned.other)}, not ${name}.`);
    }
    if (returned.column === undefined) setAsking(returned);
    else take(returned, returned.column);
  }

  function take(returned: Returned, column: number) {
    // While the file was read, another project can have been opened, or the language removed.
    const { project } = editor.state;
    const before = project?.translations?.[language]?.texts;
    if (editor.state.path !== path || !project || !before) return;
    const { texts, gone, cut } = load(project, returned, column);
    const isNew = ([key, { from, to }]: [string, { from: string; to: string }]) =>
      before[key]?.to !== to || before[key].from !== from;
    const fresh = Object.entries(texts).filter(isNew);
    editor.edit((p) => {
      Object.assign(p.translations?.[language]?.texts ?? {}, Object.fromEntries(fresh));
    });
    const were = (count: number) => (count === 1 ? "was" : "were");
    setSaid(
      [
        fresh.length === 0
          ? "There is nothing new in this file."
          : `${fresh.length.toLocaleString("en")} ${fresh.length === 1 ? "translation" : "translations"} loaded.`,
        gone > 0 && `${gone.toLocaleString("en")} ${were(gone)} for texts that are not in the story any more.`,
        cut > 0 && `${cut.toLocaleString("en")} ${were(cut)} left out, as the end may be missing: a cell in Excel was full. Write ${cut === 1 ? "it" : "them"} below.`,
      ]
        .filter(Boolean)
        .join(" "),
    );
    onLoad();
  }

  return (
    <div className="space-y-3">
      <p>
        Export a spreadsheet for your translator, who fills in the column for {name}. Then load it here.
        You can also write the translation below.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void attempt(send)}>Export for the translator</Button>
        <input
          ref={file}
          type="file"
          accept=".xlsx,.xlsm,.csv,.tsv,.txt"
          hidden
          aria-label="Translated spreadsheet"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            // The same file can be chosen again later.
            event.target.value = "";
            if (chosen) void attempt(() => read(chosen));
          }}
        />
        <Button onClick={() => file.current?.click()}>Load a translation</Button>
      </div>
      <p role="status" className="empty:hidden">
        {said}
      </p>
      {failure && (
        <p role="alert" className="text-broken">
          {failure.message}
        </p>
      )}
      {asking && (
        <ColumnDialog
          name={name}
          returned={asking}
          onClose={() => setAsking(null)}
          onChoose={(column) => {
            setAsking(null);
            void attempt(async () => take(asking, column));
          }}
        />
      )}
    </div>
  );
}

interface ColumnDialogProps {
  name: string;
  returned: Returned;
  onClose: () => void;
  onChoose: (column: number) => void;
}

/** For a file that does not say where the translation is. */
function ColumnDialog({ name, returned: { columns, text }, onClose, onChoose }: ColumnDialogProps) {
  const [column, setColumn] = useState(String(columns.at(-1)?.index ?? text ?? 0));
  return (
    <Dialog title={`Load ${name}`} onClose={onClose}>
      <div className="mt-3">
        <Field label={`Which column has the ${name} in it?`}>
          <Select
            value={column}
            options={columns.map(({ index, name }) => [String(index), name])}
            onChange={setColumn}
          />
        </Field>
        <p className="mt-2 text-muted">
          Pick Text if the translator typed over the original.
        </p>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <PrimaryButton onClick={() => onChoose(Number(column))}>Load</PrimaryButton>
      </div>
    </Dialog>
  );
}
