import { useRef, useState } from "react";
import { editor } from "../editor/editor";
import { asFailure } from "../platform";
import { importSound, soundKinds, useSound } from "../sounds";
import type { DialogueBlock, Music } from "../story/model";
import { AddButton, Button, IconButton, Select, Titled, type Change } from "./fields";

/** What a scene sounds like from its beginning. */
export function MusicField({ value, onChange }: { value: Music | undefined; onChange: Change<Music | undefined> }) {
  const file = typeof value === "object" ? value.file : undefined;
  const choice = useChoice("Music", (file) => onChange({ file }));
  const sound = useSound(file);
  const options: ["keep" | "silence" | "file", string][] = [
    ["keep", "Keep what is playing"],
    ["silence", "Silence"],
  ];
  if (file) options.push(["file", file]);
  return (
    <Titled title="Music">
      <Select
        label="Music"
        value={file ? "file" : value === "silence" ? "silence" : "keep"}
        options={options}
        onChange={(kind) => kind !== "file" && onChange(kind === "silence" ? "silence" : undefined)}
      />
      <div className="mt-2 flex items-center gap-2">
        {file && <Button onClick={sound.toggle}>{sound.isPlaying ? "Stop" : "Play"}</Button>}
        <Button disabled={choice.isBusy} onClick={choice.open}>
          {file ? "Replace" : "Choose music"}
        </Button>
        {!file && <p className="text-muted">Plays on the web page from this scene on.</p>}
      </div>
      {choice.input}
      <Problem text={choice.problem || sound.problem} />
    </Titled>
  );
}

/** What is played once with a line, such as the line itself. */
export function LineSound({ block, onChange }: { block: DialogueBlock; onChange: Change<DialogueBlock> }) {
  const sound = useSound(block.sound);
  const choice = useChoice("Sound", (file) =>
    // Copying a file takes a moment, in which the line can change or move.
    editor.edit((p) => {
      for (const { blocks } of Object.values(p.scenes)) {
        const line = blocks.find((b) => b.id === block.id);
        if (line?.type === "dialogue") line.sound = file;
      }
    }),
  );
  return (
    <div>
      {block.sound ? (
        <Titled title="Sound">
          <div className="flex items-center gap-2">
            <Button onClick={sound.toggle}>{sound.isPlaying ? "Stop" : "Play"}</Button>
            <p className="min-w-0 flex-1 truncate" title={block.sound}>
              {block.sound}
            </p>
            <IconButton icon="delete" label="Remove sound" onClick={() => onChange({ ...block, sound: undefined })} />
          </div>
        </Titled>
      ) : (
        <AddButton disabled={choice.isBusy} onClick={choice.open}>
          Add a sound for the web page
        </AddButton>
      )}
      {choice.input}
      <Problem text={choice.problem || sound.problem} />
    </div>
  );
}

function Problem({ text }: { text: string }) {
  return (
    text && (
      <p role="alert" className="mt-1 text-broken">
        {text}
      </p>
    )
  );
}

/** Lets the author pick a file, and copies it into the project. */
function useChoice(title: string, onChosen: (file: string) => void) {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  async function add(source: File) {
    const { path } = editor.state;
    setIsBusy(true);
    setProblem("");
    try {
      const file = await importSound(source);
      if (editor.state.path === path) onChosen(file);
    } catch (error) {
      setProblem(asFailure(error).message);
    }
    setIsBusy(false);
  }

  return {
    problem,
    isBusy,
    open: () => input.current?.click(),
    input: (
      <input
        ref={input}
        type="file"
        accept={soundKinds}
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
  };
}
