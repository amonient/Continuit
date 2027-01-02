import {
  memo,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { scrollToBlock } from "../alerts/AlertList";
import { AddButton, type Change } from "../components/fields";
import { SpeakerPicker } from "../components/references";
import { Writing, WritingTools } from "../components/Writing";
import { editor, useEditor, useProject } from "../editor/editor";
import { useShape } from "../lanes/useLanes";
import { FindBar } from "../map/FindBar";
import { sceneNow, useSimulator } from "../simulator/simulator";
import { newBlock } from "../story/create";
import type { Block, DialogueBlock, Project, Scene } from "../story/model";
import { withNames } from "../story/text";
import { inOrder, readScene, type Place, type Row } from "./script";

interface Props {
  /** The scene that was last looked at here, for when the author comes back. */
  left: RefObject<string | null>;
  /** What changes to another view. */
  children: ReactNode;
}

/** The words of the whole story on one page, to read and to write in. */
export function ScriptView({ left, children }: Props) {
  const shape = useShape(useProject((p) => p));
  const parts = useMemo(() => inOrder(shape), [shape]);
  const selected = useEditor((s) => (s.selection?.kind === "scenes" ? s.selection.id : null));
  const playing = useSimulator((s) => (s.mode === "play" ? sceneNow(s) : null));
  const page = useRef<HTMLDivElement>(null);
  /** The scene that was chosen by writing in it, which is on the screen already. */
  const own = useRef<string | null>(null);
  /** The text that was last written in. */
  const [field, setField] = useState<HTMLInputElement | HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    if (selected && own.current !== selected) reveal(page.current!, selected);
    own.current = null;
    left.current = selected ?? left.current;
  }, [selected]);
  useLayoutEffect(() => {
    if (playing) reveal(page.current!, playing);
  }, [playing]);
  useLayoutEffect(() => {
    if (!selected && !playing && left.current) reveal(page.current!, left.current);
  }, []);

  function choose(id: string) {
    if (id === selected) return;
    own.current = id;
    editor.select({ kind: "scenes", id });
  }

  const search = useSearch((scene, text) => {
    choose(scene);
    reveal(page.current!, scene, text);
  });

  return (
    <section aria-label="The whole script" className="flex h-full min-h-0 flex-col bg-paper">
      <div className="z-20 flex flex-wrap items-start justify-between gap-2 border-b border-line p-[15px]">
        {search.bar}
        {children}
        {field?.isConnected && (
          <div className="w-full">
            <WritingTools field={field} />
          </div>
        )}
      </div>
      <div
        ref={page}
        className="@container relative min-h-0 flex-1 overflow-y-auto px-5 [overflow-anchor:none]"
        onFocus={({ target }) => {
          if (target.matches("[data-writing]")) setField(target as unknown as HTMLInputElement);
          const scene = target.closest<HTMLElement>("[data-scene]")?.dataset.scene;
          if (!scene) return;
          choose(scene);
          // The rest of the block, such as its conditions, is on the right.
          const block = target.closest<HTMLElement>("[data-of]")?.dataset.of;
          if (block) requestAnimationFrame(() => scrollToBlock(block));
        }}
      >
        <div className="mx-auto max-w-3xl pb-[40vh]">
          {parts.length === 0 && <p className="pt-5 text-muted">There are no scenes yet.</p>}
          <Parts parts={parts} selected={selected} found={search.current} />
        </div>
      </div>
    </section>
  );
}

interface PartsProps {
  parts: ReturnType<typeof inOrder>;
  selected: string | null;
  /** The text that the search is at. */
  found: Found | null;
}

/** Each scene looks after itself, so that typing in one does not go over all of them. */
const Parts = memo(function Parts({ parts, selected, found }: PartsProps) {
  return parts.map((part, index) => (
    // Two chapters can have the same name.
    <div key={index}>
      {part.title !== null && <h2 className="pt-7 text-2xl font-semibold">{part.title}</h2>}
      {part.ids.map((id) => (
        <SceneScript key={id} id={id} isSelected={id === selected} found={found?.scene === id ? found.text : null} />
      ))}
    </div>
  ));
});

/** Scrolls to a scene, or to one of its texts. */
function reveal(page: HTMLElement, scene: string, text?: string) {
  const go = (framesLeft: number) => {
    const at = page.querySelector<HTMLElement>(`[data-scene="${CSS.escape(scene)}"]`);
    if (!at) return;
    const row = text && at.querySelector(`[data-text="${CSS.escape(text)}"]`);
    const to = (row || at).getBoundingClientRect();
    const { top, height } = page.getBoundingClientRect();
    page.scrollTop += to.top - top - (row ? (height - to.height) / 2 : 0);
    // Far off it is an empty space at first. Once it is drawn, the author can scroll on from there.
    if (!at.dataset.drawn && framesLeft > 0) requestAnimationFrame(() => go(framesLeft - 1));
  };
  go(30);
}

// ---- Search ----

interface Found {
  scene: string;
  text: string;
}

/** Finds the texts that have some words in them, and steps through them in reading order. */
function useSearch(onGo: (scene: string, text: string) => void) {
  const input = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [current, setCurrent] = useState<Found | null>(null);
  const wanted = useDeferredValue(search.trim().toLowerCase());
  const project = useDeferredValue(useProject((p) => p));
  const found = useMemo(() => (wanted ? findTexts(project, wanted) : []), [project, wanted]);

  useEffect(() => {
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      input.current?.focus();
      input.current?.select();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function step(by: 1 | -1) {
    if (found.length === 0) return;
    const at = found.findIndex(({ text }) => text === current?.text);
    const next = found[at < 0 ? (by > 0 ? 0 : found.length - 1) : (at + by + found.length) % found.length]!;
    setCurrent(next);
    onGo(next.scene, next.text);
  }

  const bar = (
    <FindBar
      input={input}
      label="Search the script"
      placeholder="Search the script"
      steps="text"
      search={search}
      onSearch={(next) => {
        setSearch(next);
        setCurrent(null);
      }}
      found={wanted && `${found.length.toLocaleString()} ${found.length === 1 ? "text" : "texts"}`}
      count={found.length}
      onStep={step}
      onClear={() => {
        setSearch("");
        setCurrent(null);
      }}
    />
  );
  return { bar, current };
}

function findTexts(project: Project, wanted: string): Found[] {
  const has = (text = "") => withNames(text, project.world).toLowerCase().includes(wanted);
  return inOrder(project).flatMap(({ ids }) =>
    ids.flatMap((scene) =>
      project.scenes[scene]!.blocks.flatMap((block) => {
        if (block.type === "dialogue") return has(block.text) ? [{ scene, text: block.id }] : [];
        if (block.type !== "choice") return [];
        return [
          ...(has(block.prompt) ? [{ scene, text: block.id }] : []),
          ...block.options.filter((o) => !o.anyOther && has(o.text)).map(({ id }) => ({ scene, text: id })),
        ];
      }),
    ),
  );
}

// ---- A scene ----

interface SceneProps {
  id: string;
  isSelected: boolean;
  /** The text that the search is at. */
  found: string | null;
}

/** Only drawn in full near the screen, as a long story has tens of thousands of texts. */
const SceneScript = memo(function SceneScript({ id, isSelected, found }: SceneProps) {
  const scene = useProject((p) => p.scenes[id]);
  const element = useRef<HTMLElement>(null);
  const height = useRef<number | null>(null);
  const isNear = useNear(element, height);
  // It is gone, which the list hears of next.
  if (!scene) return null;
  const name = scene.name.trim() || "Untitled";
  return (
    <section
      ref={element}
      data-scene={id}
      data-drawn={isNear || undefined}
      aria-label={name}
      className="pt-5"
      // What is far off is not laid out again with every letter typed.
      style={isNear ? undefined : { height: height.current ?? 100 + scene.blocks.length * 60, contain: "strict", contentVisibility: "auto" }}
    >
      <h3 className="text-lg font-semibold">
        <button
          type="button"
          aria-current={isSelected || undefined}
          title="Open this scene on the right"
          className="-ml-2 max-w-full truncate rounded-[3px] px-2 py-0.5 text-left hover:bg-field aria-[current]:text-story"
          onClick={() => editor.select({ kind: "scenes", id })}
        >
          {name}
        </button>
      </h3>
      {isNear && <Rows id={id} scene={scene} found={found} />}
    </section>
  );
});

/** Whether something is on the screen or close to it. Notes how high it was. */
function useNear(element: RefObject<HTMLElement | null>, height: RefObject<number | null>): boolean {
  const canTell = typeof IntersectionObserver !== "undefined";
  const [isNear, setIsNear] = useState(!canTell);
  /** How high it was until now. */
  const before = useRef<number | null>(null);
  // What is on the screen stays where it is when something above it turns out higher or lower.
  useLayoutEffect(() => {
    const on = element.current;
    const page = on?.closest(".overflow-y-auto");
    if (!on || !page || before.current === null) return;
    const change = on.offsetHeight - before.current;
    before.current = null;
    if (on.getBoundingClientRect().top < page.getBoundingClientRect().top) page.scrollTop += change;
  }, [isNear]);
  useEffect(() => {
    if (!canTell) return;
    const on = element.current!;
    const observer = new IntersectionObserver(
      (entries) => {
        const next = entries.at(-1)!.isIntersecting;
        // What is being written in has to stay.
        if (!next && on.contains(document.activeElement)) return;
        before.current = on.offsetHeight;
        if (!next) height.current = on.offsetHeight;
        setIsNear(next);
      },
      { root: on.closest(".overflow-y-auto"), rootMargin: "1000px 0px" },
    );
    observer.observe(on);
    return () => observer.disconnect();
  }, []);
  return isNear;
}

function Rows({ id, scene, found }: { id: string; scene: Scene; found: string | null }) {
  const project = useProject((p) => p);
  const { about, rows } = readScene(project, id, scene);
  const list = useRef<HTMLDivElement>(null);
  /** A line just added, which takes the focus. */
  const [added, setAdded] = useState<string | null>(null);
  const fieldOf = (text: string) =>
    list.current?.querySelector<HTMLElement>(`[data-text="${CSS.escape(text)}"] [data-writing]`);
  useEffect(() => {
    if (!added) return;
    fieldOf(added)?.focus();
    setAdded(null);
  }, [added]);

  const changeBlock = <T extends Block["type"]>(
    type: T,
    blockId: string,
    change: (block: Extract<Block, { type: T }>) => void,
    merge?: string,
  ) =>
    editor.edit(
      (p) => {
        const block = p.scenes[id]?.blocks.find((block) => block.id === blockId);
        if (block?.type === type) change(block as Extract<Block, { type: T }>);
      },
      { merge },
    );

  /** Adds a line after a block, or at the end. */
  function add(after?: Block) {
    const line = newBlock("dialogue") as DialogueBlock;
    if (after?.type === "dialogue") line.speaker = after.speaker;
    editor.edit((p) => {
      const { blocks } = p.scenes[id]!;
      const at = after ? blocks.findIndex((block) => block.id === after.id) : -1;
      blocks.splice(at < 0 ? blocks.length : at + 1, 0, line);
    });
    setAdded(line.id);
  }

  function onKeyDown(event: KeyboardEvent, block: Block) {
    if (!(event.target as Element).matches("[data-writing]")) return;
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      add(block);
    }
    // Not while the key is held down to empty it.
    if (event.key !== "Backspace" || event.repeat || block.type !== "dialogue" || !isBare(block)) return;
    event.preventDefault();
    const before = [...list.current!.querySelectorAll<HTMLElement>("[data-writing]")];
    const field = before[before.indexOf(event.target as HTMLElement) - 1];
    editor.edit((p) => {
      const { blocks } = p.scenes[id]!;
      blocks.splice(blocks.findIndex(({ id }) => id === block.id), 1);
    });
    field?.focus();
  }

  const owners = new Map<string, Block>();
  for (const block of scene.blocks) {
    owners.set(block.id, block);
    if (block.type === "choice") for (const option of block.options) owners.set(option.id, block);
  }

  function draw(row: Row) {
    if (row.type === "aside" || row.type === "words") {
      return (
        <p className="py-1 pl-2 text-muted">
          {row.text}
          {row.type === "aside" && row.to && <LeadsTo to={row.to} />}
        </p>
      );
    }
    const block = owners.get(row.id)!;
    if (block.type === "dialogue") {
      return (
        <div className="@md:grid @md:grid-cols-[150px_minmax(0,1fr)] @md:gap-2">
          <SpeakerPicker
            className="self-start [&>input]:bg-transparent [&>input]:font-semibold"
            value={block.speaker}
            onChange={(speaker, merge) => changeBlock("dialogue", block.id, (line) => void (line.speaker = speaker), merge)}
          />
          <div className="min-w-0">
            <Aside>{[block.emotion, row.type === "line" && row.onlyIf && `Only if ${row.onlyIf}`]}</Aside>
            <Writing
              quiet
              label="Line"
              placeholder="What is said"
              value={block.text}
              onChange={(text, merge) => changeBlock("dialogue", block.id, (line) => void (line.text = text), merge)}
            />
          </div>
        </div>
      );
    }
    if (block.type !== "choice") return null;
    if (row.type !== "option") {
      return (
        <Writing
          quiet
          label="Prompt"
          value={block.prompt ?? ""}
          onChange={(prompt, merge) => changeBlock("choice", block.id, (choice) => void (choice.prompt = prompt), merge)}
        />
      );
    }
    const index = block.options.findIndex((option) => option.id === row.id);
    const change: Change<string> = (text, merge) =>
      changeBlock("choice", block.id, (choice) => void (choice.options.find((o) => o.id === row.id)!.text = text), merge);
    return (
      <div className="border-l-3 border-control pl-2">
        {row.answer === "other" ? (
          <p className="px-2 py-1">{block.options.length > 1 ? "Any other answer" : "Any answer"}</p>
        ) : (
          <Writing
            quiet
            oneLine
            label={`${row.answer ? "Answer" : "Option"} ${index + 1}`}
            placeholder={row.answer ? "What the player types" : "What the player can pick"}
            value={block.options[index]!.text}
            onChange={change}
          />
        )}
        <p className="px-2 text-muted">
          {[row.onlyIf && `Only if ${row.onlyIf}`, row.then].filter(Boolean).join(". ")}
          <LeadsTo to={row.to} />
        </p>
      </div>
    );
  }

  return (
    <div ref={list}>
      {about.length > 0 && <p className="text-muted">{about.join(". ")}</p>}
      <div className="mt-1 space-y-1">
        {rows.map((row, index) => {
          const block = "id" in row ? owners.get(row.id) : undefined;
          return (
            <div
              key={"id" in row ? row.id : `aside-${index}`}
              data-text={"id" in row ? row.id : undefined}
              data-of={block?.id}
              className={`rounded-[3px] ${"id" in row && row.id === found ? "outline-2 outline-story" : ""}`}
              onKeyDown={block && ((event) => onKeyDown(event, block))}
            >
              {draw(row)}
            </div>
          );
        })}
      </div>
      <AddButton onClick={() => add()}>Add line</AddButton>
    </div>
  );
}

/** Whether nothing is lost when a line goes. */
function isBare({ text, emotion, when, presence, sound }: DialogueBlock): boolean {
  return !text && !emotion && !when && !presence && !sound;
}

function Aside({ children }: { children: (string | false | undefined)[] }) {
  const said = children.filter(Boolean);
  return said.length > 0 && <p className="px-2 pt-1.5 text-muted">{said.join(". ")}</p>;
}

/** Where something leads, to go there. */
function LeadsTo({ to }: { to: Place }) {
  const { scene } = to;
  return (
    <>
      {" → "}
      {scene ? (
        <button
          type="button"
          className="rounded-[3px] text-story hover:underline"
          onClick={() => editor.select({ kind: "scenes", id: scene })}
        >
          {to.name}
        </button>
      ) : (
        to.name
      )}
    </>
  );
}
