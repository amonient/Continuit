import { useRef, useState } from "react";
import { editor, useProject } from "../editor/editor";
import { coloursOf, fonts } from "../page/look";
import { importPicture, usePicture } from "../pictures";
import { asFailure } from "../platform";
import { NotesToggle } from "../readers/ReaderNotes";
import type { Lettering, PageLook, Picture, Theme } from "../story/model";
import { Button, Field, Select, TextInput, Titled, Toggle, type Change } from "./fields";

const themeNames: [Theme, string][] = [
  ["auto", "Light or dark, like the reader's computer"],
  ["light", "Light"],
  ["dark", "Dark"],
  ["parchment", "Parchment"],
  ["forest", "Forest"],
  ["midnight", "Midnight"],
  ["rose", "Rose"],
];

const letteringNames: [Lettering, string][] = [
  ["book", "Like a book"],
  ["plain", "Plain"],
  ["typewriter", "Typewriter"],
];

/** Edits what the story looks like as a web page. */
export function PageLookEditor() {
  const look = useProject((p) => p.settings.page) ?? {};
  const change = (next: Partial<PageLook>, merge?: string) =>
    editor.edit(
      (p) => {
        p.settings.page = { ...p.settings.page, ...next };
      },
      { merge },
    );
  const { accent } = look;
  return (
    <section aria-label="Web page" className="space-y-3 border-t border-line pt-4">
      <div>
        <h3 className="text-lg font-semibold">Web page</h3>
        <p className="text-muted">How the story looks when you share it as a web page.</p>
      </div>
      <Field label="Colours">
        <Select value={look.theme ?? "auto"} options={themeNames} onChange={(theme) => change({ theme })} />
      </Field>
      <Field label="Lettering">
        <Select
          value={look.lettering ?? "book"}
          options={letteringNames}
          onChange={(lettering) => change({ lettering })}
        />
      </Field>
      <Titled title="Accent">
        <div className="flex items-center gap-3">
          <input
            type="color"
            aria-label="Accent"
            className="h-9 w-14 rounded-[3px] bg-field p-1"
            value={accent ?? coloursOf(look, false).accent}
            onChange={(event) => change({ accent: event.target.value }, "accent")}
          />
          {accent ? (
            <Button onClick={() => change({ accent: undefined })}>Use the usual one</Button>
          ) : (
            <p className="text-muted">Colours names and lines.</p>
          )}
        </div>
      </Titled>
      <PictureField
        title="Cover"
        hint="Shown above the first scene."
        value={look.cover}
        onChange={(cover, merge) => change({ cover }, merge)}
      />
      <div>
        <Toggle checked={look.status ?? false} onChange={(on) => change({ status: on || undefined })}>
          Show readers what they have
        </Toggle>
        <p className="text-muted">
          They can look up their items, stats and factions. You can keep any of those hidden where you edit it.
        </p>
      </div>
      <div>
        <Toggle checked={look.endings ?? false} onChange={(on) => change({ endings: on || undefined })}>
          Count the endings they find
        </Toggle>
        <p className="text-muted">
          At each ending, readers see how many they have found and how many there are.
        </p>
      </div>
      <NotesToggle />
      <Titled title="Preview">
        <Preview look={look} />
      </Titled>
    </section>
  );
}

function Preview({ look }: { look: PageLook }) {
  const name = useProject((p) => p.settings.name);
  const looks = look.theme && look.theme !== "auto" ? [false] : [false, true];
  return (
    <div className="flex gap-2">
      {looks.map((isDark) => {
        const { paper, ink, muted, line, accent, button } = coloursOf(look, isDark);
        return (
          <div
            key={String(isDark)}
            className="min-w-0 flex-1 rounded-[3px] border p-3"
            style={{ background: paper, color: ink, borderColor: line, fontFamily: fonts[look.lettering ?? "book"] }}
          >
            <p className="truncate font-semibold">{name || "Untitled"}</p>
            <p className="mt-2" style={{ color: accent, fontWeight: 600 }}>
              Mara <span style={{ color: muted, fontWeight: 400, fontStyle: "italic" }}>tired</span>
            </p>
            <p>You made it.</p>
            <p className="mt-2 rounded-[4px] border px-2 py-1" style={{ background: button, borderColor: line }}>
              Just about.
            </p>
          </div>
        );
      })}
    </div>
  );
}

interface PictureFieldProps {
  title: string;
  hint: string;
  value: Picture | undefined;
  onChange: Change<Picture | undefined>;
}

/** Copies a picture that the author chooses into the project. */
export function usePictureInput(title: string, onPick: (file: string) => void) {
  const field = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  async function add(source: File) {
    const { path } = editor.state;
    setIsBusy(true);
    setProblem("");
    try {
      const file = await importPicture(source);
      if (editor.state.path === path) onPick(file);
    } catch (error) {
      setProblem(asFailure(error).message);
    }
    setIsBusy(false);
  }

  return {
    input: (
      <input
        ref={field}
        type="file"
        accept="image/*"
        hidden
        aria-label={`${title}: file`}
        onChange={(event) => {
          const [file] = event.target.files ?? [];
          // The same file can be chosen again later.
          event.target.value = "";
          if (file) void add(file);
        }}
      />
    ),
    open: () => field.current?.click(),
    isBusy,
    problem: problem && (
      <p role="alert" className="mt-1 text-broken">
        {problem}
      </p>
    ),
  };
}

export function PictureField({ title, hint, value, onChange }: PictureFieldProps) {
  const url = usePicture(value?.file);
  const { input, open, problem, isBusy } = usePictureInput(title, (file) => onChange({ file }));
  return (
    <Titled title={title}>
      {input}
      {value && (
        <div className="mb-2 space-y-2">
          {url && (
            <img src={url} alt={value.description ?? ""} className="max-h-44 max-w-full rounded-[3px]" />
          )}
          {url === null && (
            <p className="text-broken">
              {value.file} is gone from the project’s pictures folder. Put it back, or choose another.
            </p>
          )}
          <TextInput
            label={`${title}: description`}
            placeholder="What it shows, for players who cannot see it"
            value={value.description ?? ""}
            onChange={(description, merge) => onChange({ ...value, description }, merge)}
          />
        </div>
      )}
      <div className="flex items-center gap-2">
        <Button disabled={isBusy} onClick={open}>
          {value ? "Replace" : "Choose a picture"}
        </Button>
        {value && <Button onClick={() => onChange(undefined)}>Remove</Button>}
        {!value && <p className="text-muted">{hint}</p>}
      </div>
      {problem}
    </Titled>
  );
}
