import { memo, useDeferredValue, useMemo, useState, type ReactNode } from "react";
import { Icon, NumberInput, Select } from "../components/fields";
import { useProject } from "../editor/editor";
import type { NpcStatus, Project, QuestStatus, Score } from "../story/model";
import { mostTimes } from "../story/counts";
import { byName } from "../story/uses";
import type { Fact } from "./model";
import { clearSetup, setFact, useSimulator } from "./simulator";
import { npcStatusNames, questStatusNames } from "./words";

const sections = [
  { id: "day", label: "Day" },
  { id: "quests", label: "Quests" },
  { id: "npcs", label: "NPCs" },
  { id: "items", label: "Items" },
  { id: "factions", label: "Factions" },
  { id: "stats", label: "Stats" },
  { id: "areas", label: "Areas unlocked" },
  { id: "flags", label: "Global flags" },
  { id: "scenes", label: "Scenes played" },
] as const;

type SectionId = (typeof sections)[number]["id"];

/** Everything the story remembers, to look at and change while playing. */
export function StatePanel() {
  const [search, setSearch] = useState("");
  const [onlyChanged, setOnlyChanged] = useState(false);
  const [closed, setClosed] = useState<ReadonlySet<SectionId>>(() => new Set(["scenes"]));
  const wanted = useDeferredValue(search.trim().toLowerCase());
  const hasSetup = useSimulator((s) => (s.playthrough?.setup.length ?? 0) > 0);
  const lists = useLists();
  const areas = useProject((p) => p.world.areas);
  const changed = useSimulator((s) => s.facts);
  const changedIds = useMemo(
    () => new Set([...changed.values()].map((fact) => ("id" in fact ? fact.id : "day"))),
    [changed],
  );

  function toggle(id: SectionId) {
    setClosed((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  /** How many there are, or how many are on where the label says so. */
  function count(id: SectionId): number {
    if (id === "scenes") return lists.scenes.filter((s) => changed.get(`scenePlayed:${s.id}`)?.value).length;
    if (id === "areas") {
      return areas.filter((a) => changed.get(`areaUnlocked:${a.id}`)?.value ?? a.unlocked).length;
    }
    return lists[id].length;
  }

  const shown = sections.flatMap(({ id, label }) => {
    const all = lists[id];
    const rows = all.filter(
      (row) =>
        (!wanted || row.name.toLowerCase().includes(wanted)) &&
        (!onlyChanged || changedIds.has(row.id)),
    );
    const isFiltered = wanted !== "" || onlyChanged;
    return all.length > 0 && (rows.length > 0 || !isFiltered)
      ? [{ id, label, rows, count: count(id), open: isFiltered || !closed.has(id) }]
      : [];
  });

  return (
    <nav aria-label="Story state" className="flex min-h-0 flex-col border-r border-line bg-paper">
      <div className="space-y-2 p-2.5">
        <h2 className="px-0.5 font-semibold">Story state</h2>
        <input
          type="search"
          aria-label="Search the state"
          placeholder="Search"
          className="h-9 w-full rounded-[3px] bg-field px-2.5 hover:bg-field-hover focus:bg-paper focus:outline-2 focus:-outline-offset-2 focus:outline-mark placeholder:text-muted"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <label className="flex items-center justify-between px-0.5">
          Only what changed
          <input
            type="checkbox"
            role="switch"
            className="toggle"
            checked={onlyChanged}
            onChange={(event) => setOnlyChanged(event.target.checked)}
          />
        </label>
        {hasSetup && (
          <button
            type="button"
            className="-ml-1 rounded-[3px] px-1.5 font-medium text-story hover:bg-field"
            onClick={clearSetup}
          >
            Start without my changes
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {shown.map(({ id, label, rows, count, open }) => (
          <Section key={id} label={label} count={count} open={open} onToggle={() => toggle(id)}>
            <Rows section={id} rows={rows} />
          </Section>
        ))}
        {shown.length === 0 && (
          <p className="px-3 text-muted">
            {wanted ? "Nothing found." : onlyChanged ? "Nothing has changed yet." : "Nothing here yet."}
          </p>
        )}
      </div>
    </nav>
  );
}

interface Row {
  id: string;
  name: string;
}

/** What there is to remember something about. */
function useLists(): Record<SectionId, Row[]> {
  const world = useProject((p) => p.world);
  const scenes = useProject((p) => p.scenes);
  const hasDays = useProject((p) => p.settings.lastDay !== undefined);
  return useMemo(
    () => ({
      ...world,
      day: hasDays ? [{ id: "day", name: "Day" }] : [],
      scenes: Object.entries(scenes)
        .map(([id, { name }]) => ({ id, name }))
        .sort(byName),
    }),
    [world, scenes, hasDays],
  );
}

interface SectionProps {
  label: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

function Section({ label, count, open, onToggle, children }: SectionProps) {
  return (
    <section aria-label={label}>
      <h3>
        <button
          type="button"
          aria-expanded={open}
          className="flex h-[38px] w-full items-center gap-1.5 pr-4 pl-2.5 text-left font-medium -outline-offset-2 hover:bg-field"
          onClick={onToggle}
        >
          <Icon name={open ? "down" : "right"} />
          <span className="flex-1">{label}</span>
          {label !== "Day" && <span className="text-[15px] font-normal text-muted">{count}</span>}
        </button>
      </h3>
      {open && children}
    </section>
  );
}

const mostRows = 100;

function Rows({ section, rows }: { section: SectionId; rows: Row[] }) {
  const [limit, setLimit] = useState(mostRows);
  const Row = rowOf[section];
  return (
    <div className="space-y-1 pr-3 pb-2 pl-8">
      {rows.slice(0, limit).map(({ id }) => (
        <Row key={id} id={id} />
      ))}
      {rows.length > limit && (
        <button
          type="button"
          className="-ml-1.5 rounded-[3px] px-1.5 font-medium text-story hover:bg-field"
          onClick={() => setLimit(limit + mostRows)}
        >
          Show more ({(rows.length - limit).toLocaleString()} left)
        </button>
      )}
    </div>
  );
}

// ---- One thing at a time ----

type FactType = Fact["type"];
type ValueOf<T extends FactType> = Extract<Fact, { type: T }>["value"];

/** What something is now, and whether that is not how it starts. */
function useFact<T extends FactType>(type: T, id: string, start: ValueOf<T>) {
  const fact = useSimulator((s) => s.facts.get(type === "day" ? type : `${type}:${id}`));
  return {
    value: fact ? (fact.value as ValueOf<T>) : start,
    isChanged: fact !== undefined,
    change: (value: ValueOf<T>) => setFact({ type, id, value } as unknown as Fact),
  };
}

function Name({ name, isChanged }: { name: string; isChanged: boolean }) {
  return (
    <span className={`min-w-0 flex-1 truncate ${isChanged ? "font-semibold" : ""}`} title={name}>
      {name || "Untitled"}
    </span>
  );
}

interface SwitchProps {
  name: string;
  value: boolean;
  isChanged: boolean;
  onChange: (value: boolean) => void;
}

function SwitchRow({ name, value, isChanged, onChange }: SwitchProps) {
  return (
    <label className="flex min-h-8 items-center gap-2">
      <Name name={name} isChanged={isChanged} />
      <input
        type="checkbox"
        role="switch"
        className="toggle"
        checked={value}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

interface NumberProps {
  name: string;
  value: number;
  isChanged: boolean;
  min: number;
  max: number;
  onChange: (value: number) => void;
}

function NumberRow({ name, value, isChanged, min, max, onChange }: NumberProps) {
  return (
    <div className="flex min-h-9 items-center gap-2">
      <div className="flex min-w-0 flex-1 flex-col leading-tight">
        <Name name={name} isChanged={isChanged} />
        <span className="text-[13px] text-muted">
          {min.toLocaleString("en")} to {max.toLocaleString("en")}
        </span>
      </div>
      <NumberInput label={name} className="w-18 shrink-0" min={min} max={max} isAtEdge value={value} onChange={onChange} />
    </div>
  );
}

function DayRow() {
  const lastDay = useProject((p) => p.settings.lastDay ?? 1);
  const { value, isChanged, change } = useFact("day", "day", 1);
  return (
    <NumberRow name="Day" value={value} isChanged={isChanged} min={1} max={lastDay} onChange={change} />
  );
}

const questStatuses = Object.entries(questStatusNames) as [QuestStatus, string][];

function QuestRow({ id }: { id: string }) {
  const quest = useProject((p) => p.world.quests.find((q) => q.id === id)!);
  const stages = quest.stages ?? [];
  const status = useFact("questStatus", id, "notStarted");
  const stage = useFact("questStage", id, stages[0]?.id ?? "");
  const expired = useFact("questExpired", id, false);
  return (
    <div role="group" aria-label={quest.name} className="space-y-1 pb-1.5">
      <p className="flex">
        <Name name={quest.name} isChanged={status.isChanged || stage.isChanged || expired.isChanged} />
      </p>
      <Select label={`${quest.name} status`} value={status.value} options={questStatuses} onChange={status.change} />
      {status.value === "active" && stages.length > 1 && (
        <Select
          label={`${quest.name} stage`}
          value={stage.value}
          options={stages.map((s) => [s.id, s.name || "Untitled"] as const)}
          onChange={stage.change}
        />
      )}
      {quest.availability?.until && (
        <SwitchRow name="Closed for good" value={expired.value} isChanged={expired.isChanged} onChange={expired.change} />
      )}
    </div>
  );
}

const npcStatusOptions = Object.entries(npcStatusNames) as [NpcStatus, string][];

function NpcRow({ id }: { id: string }) {
  const npc = useProject((p) => p.world.npcs.find((n) => n.id === id)!);
  const areas = useProject((p) => p.world.areas);
  const home = areas.some((a) => a.id === npc.area) ? npc.area! : null;
  const status = useFact("npcStatus", id, npc.status ?? "alive");
  const area = useFact("npcArea", id, home);
  return (
    <div role="group" aria-label={npc.name} className="space-y-1 pb-1.5">
      <p className="flex">
        <Name name={npc.name} isChanged={status.isChanged || area.isChanged} />
      </p>
      <div className="grid grid-cols-2 gap-1">
        <Select label={`${npc.name} status`} value={status.value} options={npcStatusOptions} onChange={status.change} />
        <Select
          label={`Where ${npc.name} is`}
          value={area.value ?? "nowhere"}
          options={[
            ["nowhere", "Nowhere"],
            ...areas.map((a) => [a.id, a.name || "Untitled"] as const),
          ]}
          onChange={(value) => area.change(value === "nowhere" ? null : value)}
        />
      </div>
    </div>
  );
}

function ItemRow({ id }: { id: string }) {
  const { name, start = 0, max } = useProject((p) => p.world.items.find((i) => i.id === id)!);
  const { value, isChanged, change } = useFact("item", id, Math.min(start, max));
  return <NumberRow name={name} value={value} isChanged={isChanged} min={0} max={max} onChange={change} />;
}

const FactionRow = ({ id }: { id: string }) => (
  <ScoreRow type="faction" id={id} find={(p) => p.world.factions} />
);
const StatRow = ({ id }: { id: string }) => <ScoreRow type="stat" id={id} find={(p) => p.world.stats} />;

interface ScoreProps {
  type: "stat" | "faction";
  id: string;
  find: (project: Project) => Score[];
}

function ScoreRow({ type, id, find }: ScoreProps) {
  const { name, min, start, max } = useProject((p) => find(p).find((score) => score.id === id)!);
  const { value, isChanged, change } = useFact(type, id, Math.max(min, Math.min(start, max)));
  return <NumberRow name={name} value={value} isChanged={isChanged} min={min} max={max} onChange={change} />;
}

function AreaRow({ id }: { id: string }) {
  const { name, unlocked } = useProject((p) => p.world.areas.find((a) => a.id === id)!);
  const { value, isChanged, change } = useFact("areaUnlocked", id, unlocked);
  return (
    <div title={value ? "Unlocked" : "Locked"}>
      <SwitchRow name={name} value={value} isChanged={isChanged} onChange={change} />
    </div>
  );
}

function FlagRow({ id }: { id: string }) {
  const { name, start = false } = useProject((p) => p.world.flags.find((f) => f.id === id)!);
  const { value, isChanged, change } = useFact("flag", id, start);
  return <SwitchRow name={name} value={value} isChanged={isChanged} onChange={change} />;
}

function SceneRow({ id }: { id: string }) {
  const scene = useProject((p) => p.scenes[id]!);
  const most = useProject((p) => mostTimes(p, id));
  const played = useFact("scenePlayed", id, 0);
  const expired = useFact("sceneExpired", id, false);
  return (
    <>
      {most > 1 ? (
        <NumberRow name={scene.name} value={played.value} isChanged={played.isChanged} min={0} max={most} onChange={played.change} />
      ) : (
        <SwitchRow
          name={scene.name}
          value={played.value > 0}
          isChanged={played.isChanged}
          onChange={(is) => played.change(is ? 1 : 0)}
        />
      )}
      {scene.open?.until && (
        <div className="pl-3">
          <SwitchRow name="Closed for good" value={expired.value} isChanged={expired.isChanged} onChange={expired.change} />
        </div>
      )}
    </>
  );
}

const rowOf = {
  day: memo(DayRow),
  quests: memo(QuestRow),
  npcs: memo(NpcRow),
  items: memo(ItemRow),
  factions: memo(FactionRow),
  stats: memo(StatRow),
  areas: memo(AreaRow),
  flags: memo(FlagRow),
  scenes: memo(SceneRow),
};
