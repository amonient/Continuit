import {
  memo,
  useCallback,
  useDeferredValue,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { AlertIcon } from "../alerts/AlertIcon";
import { useAlerts, worst } from "../alerts/alerts";
import { editor, scenesIn, useEditor, useProject, type Selection } from "../editor/editor";
import { addEntity, addScene, kindNames, type WorldKind } from "../story/create";
import { byName } from "../story/uses";
import { shade } from "../tags/Tags";
import { AddButton, Icon } from "./fields";

type Kind = WorldKind | "scenes";

interface Row {
  kind: Kind;
  id: string;
  name: string;
  /** Scenes under their chapter or quest. */
  indented?: boolean;
}

interface Section {
  id: string;
  label: string;
  rows: Row[];
  /** How many there are, before searching. */
  count: number;
  creates: Kind[];
}

const plainSections: [WorldKind, string][] = [
  ["npcs", "NPCs"],
  ["items", "Items"],
  ["factions", "Factions"],
  ["stats", "Stats"],
  ["areas", "Areas"],
  ["flags", "Global flags"],
  ["wordings", "Wordings"],
  ["answers", "Remembered answers"],
  ["rules", "Rules"],
  ["tags", "Tags"],
];

/** Lists everything in the project. Choosing something opens it for editing. */
export function WorldDrawer() {
  const [search, setSearch] = useState("");
  const [closed, setClosed] = useState<ReadonlySet<string>>(
    () => new Set(plainSections.map(([kind]) => kind)),
  );
  const selection = useEditor((s) => s.selection);
  const selectedId = selection && "id" in selection ? selection.id : null;
  const picked = useMemo(() => new Set(scenesIn(selection)), [selection]);
  /** The scene that was clicked last, which Shift goes on from. */
  const from = useRef<string | null>(null);
  const sections = useSections(useDeferredValue(search));
  const searching = search.trim() !== "";

  function toggle(id: string) {
    setClosed((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  const isOpen = (section: Section) => (searching ? section.rows.length > 0 : !closed.has(section.id));

  function choose({ kind, id }: Row, { shiftKey, ctrlKey, metaKey }: MouseEvent) {
    const chosen = scenesIn(editor.state.selection);
    if (kind === "scenes" && shiftKey) {
      const shown = sections.filter(isOpen).flatMap(({ rows }) => rows.filter((row) => row.kind === "scenes"));
      const start = shown.findIndex((row) => row.id === (from.current ?? chosen[0]));
      const end = shown.findIndex((row) => row.id === id);
      if (start >= 0) {
        const range = shown.slice(Math.min(start, end), Math.max(start, end) + 1);
        return editor.selectScenes(range.map((row) => row.id));
      }
    }
    from.current = kind === "scenes" ? id : null;
    if (kind === "scenes" && (ctrlKey || metaKey)) {
      editor.selectScenes(chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id]);
    } else editor.select({ kind, id });
  }
  // The rows are only drawn again when they change themselves.
  const latest = useRef(choose);
  useLayoutEffect(() => {
    latest.current = choose;
  });
  const onPick = useCallback((row: Row, event: MouseEvent) => latest.current(row, event), []);

  function create(section: string, kind: Kind) {
    let id = "";
    editor.edit((p) => {
      const name = `New ${kindNames[kind]}`;
      id = kind === "scenes" ? addScene(p, name, besideSelection(selection)) : addEntity(p, kind, name);
    });
    setSearch("");
    setClosed((before) => {
      const next = new Set(before);
      next.delete(section);
      return next;
    });
    editor.select({ kind, id }, { naming: true });
  }

  return (
    <nav aria-label="Project and world" className="flex min-h-0 min-w-0 flex-col border-r border-line bg-paper">
      <div className="p-2.5">
        <input
          type="search"
          aria-label="Search the project"
          placeholder="Search"
          className="h-9 w-full rounded-[3px] bg-field px-2.5 hover:bg-field-hover focus:bg-paper focus:outline-2 focus:-outline-offset-2 focus:outline-mark placeholder:text-muted"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {sections.map((section) => (
          <SectionList
            key={section.id}
            section={section}
            open={isOpen(section)}
            onToggle={() => toggle(section.id)}
          >
            {section.rows.map((row) => (
              <RowButton key={row.id} {...row} selected={row.id === selectedId || picked.has(row.id)} onPick={onPick} />
            ))}
            {!searching && (
              <div className="flex flex-wrap pl-3">
                {section.creates.map((kind) => (
                  <AddButton key={kind} onClick={() => create(section.id, kind)}>
                    New {kindNames[kind]}
                  </AddButton>
                ))}
              </div>
            )}
          </SectionList>
        ))}
      </div>
    </nav>
  );
}

/** A new scene joins the chapter being looked at. */
function besideSelection(selection: Selection | null) {
  if (selection?.kind === "chapters") return { within: { chapter: selection.id } };
  if (selection?.kind !== "scenes") return {};
  const { chapter } = editor.state.project!.scenes[selection.id]!;
  return { within: chapter ? { chapter } : {}, near: selection.id };
}

function useSections(search: string): Section[] {
  const world = useProject((p) => p.world);
  const scenes = useProject((p) => p.scenes);
  return useMemo(() => {
    const wanted = search.trim().toLowerCase();
    const matching = (rows: Row[]) =>
      wanted ? rows.filter((row) => row.name.toLowerCase().includes(wanted)) : rows;

    const inChapter = new Map<string, Row[]>();
    const inQuest = new Map<string, Row[]>();
    const loose: Row[] = [];
    const chapters = new Set(world.chapters.map((c) => c.id));
    const quests = new Set(world.quests.map((q) => q.id));
    for (const [id, { name, chapter, quest }] of Object.entries(scenes)) {
      const row: Row = { kind: "scenes", id, name, indented: true };
      if (quest && quests.has(quest)) add(inQuest, quest, row);
      else if (chapter && chapters.has(chapter)) add(inChapter, chapter, row);
      else loose.push({ ...row, indented: false });
    }
    const grouped = (kind: "chapters" | "quests", groups: Map<string, Row[]>) =>
      world[kind].flatMap(({ id, name }): Row[] => [
        { kind, id, name },
        ...(groups.get(id) ?? []).sort(byName),
      ]);

    const section = (id: string, label: string, rows: Row[], creates: Kind[]): Section => ({
      id,
      label,
      rows: matching(rows),
      count: rows.filter((row) => id !== "story" || row.kind === "scenes").length,
      creates,
    });
    const questRows = grouped("quests", inQuest);
    return [
      section(
        "story",
        "Main story",
        [...grouped("chapters", inChapter), ...loose.sort(byName)],
        ["scenes", "chapters"],
      ),
      { ...section("quests", "Side quests", questRows, ["quests"]), count: world.quests.length },
      ...plainSections.map(([kind, label]) =>
        section(
          kind,
          label,
          world[kind].map(({ id, name }) => ({ kind, id, name })),
          [kind],
        ),
      ),
    ];
  }, [world, scenes, search]);
}

function add(groups: Map<string, Row[]>, key: string, row: Row) {
  const group = groups.get(key);
  if (group) group.push(row);
  else groups.set(key, [row]);
}

interface SectionProps {
  section: Section;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

function SectionList({ section, open, onToggle, children }: SectionProps) {
  // Open sections show their alerts on the rows.
  const mark = useAlerts((s) => {
    if (open) return null;
    const marks = section.rows.map((row) => worst(s.byId.get(row.id)));
    return marks.find((m) => m === "broken") ?? marks.find((m) => m !== null) ?? null;
  });
  return (
    <section>
      <h2>
        <button
          type="button"
          aria-expanded={open}
          onClick={onToggle}
          className="flex h-[38px] w-full items-center gap-1.5 pr-4 pl-2.5 text-left font-medium -outline-offset-2 hover:bg-field"
        >
          <Icon name={open ? "down" : "right"} />
          <span className="flex-1">{section.label}</span>
          {mark && <AlertIcon kind={mark} label="Has alerts" className="size-3.5" />}
          <span className="text-[15px] font-normal text-muted">{section.count}</span>
        </button>
      </h2>
      {open && <div className="pb-2">{children}</div>}
    </section>
  );
}

const RowButton = memo(function RowButton(props: Row & { selected: boolean; onPick: (row: Row, event: MouseEvent) => void }) {
  const { kind, id, name, indented, selected, onPick } = props;
  const isGroup = kind === "chapters" || kind === "quests";
  const mark = useAlerts((s) => worst(s.byId.get(id)));
  const color = useProject((p) => (kind === "tags" ? p.world.tags.find((tag) => tag.id === id)?.color : undefined));
  return (
    <button
      type="button"
      aria-current={selected}
      data-kind={kind}
      title={name}
      onClick={(event) => onPick({ kind, id, name }, event)}
      className={`flex h-8 w-full items-center gap-1.5 pr-4 text-left -outline-offset-2 hover:bg-field aria-[current=true]:bg-navy aria-[current=true]:text-white ${indented ? "pl-12" : "pl-8"} ${isGroup ? "font-medium" : ""}`}
    >
      {color && <span className="size-3 shrink-0 rounded-[3px] ring-1 ring-paper" style={{ background: shade(color) }} />}
      <span className="min-w-0 flex-1 truncate">{name || "Untitled"}</span>
      {mark && (
        <span className={selected ? "rounded-full bg-paper p-0.5" : ""}>
          <AlertIcon kind={mark} className="size-3.5" />
        </span>
      )}
    </button>
  );
});
