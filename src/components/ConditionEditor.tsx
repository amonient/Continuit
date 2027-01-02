import type { ReactNode } from "react";
import { useProject } from "../editor/editor";
import { isUnset, newCondition, unsetId } from "../story/create";
import type { Compare, Condition, NpcStatus, QuestStatus } from "../story/model";
import { AddButton, IconButton, NumberInput, Select, type Change } from "./fields";
import { EntityPicker } from "./references";

const factTypes = [
  ["flag", "Flag"],
  ["item", "Item"],
  ["stat", "Stat"],
  ["faction", "Faction"],
  ["npcStatus", "NPC status"],
  ["npcIn", "NPC location"],
  ["areaUnlocked", "Area"],
  ["questStatus", "Quest"],
  ["questStage", "Quest stage"],
  ["day", "Day"],
  ["scenePlayed", "Scene"],
  ["timesPlayed", "Scene, how often"],
] as const;

const groupTypes = [
  ["all", "All of these"],
  ["any", "Any of these"],
  ["atLeast", "At least…"],
] as const;

const compares: [Compare, string][] = [
  ["==", "is"],
  ["!=", "is not"],
  ["<", "under"],
  ["<=", "at most"],
  [">", "over"],
  [">=", "at least"],
];

export const npcStatuses: [NpcStatus, string][] = [
  ["alive", "alive"],
  ["dead", "dead"],
  ["missing", "missing"],
];

export const questStatuses: [QuestStatus, string][] = [
  ["notStarted", "not started"],
  ["active", "active"],
  ["completed", "completed"],
  ["failed", "failed"],
];

interface OptionalProps {
  /** Completes a sentence, such as "Only if". */
  label: string;
  /** Names the button that adds one. */
  add: string;
  value: Condition | undefined;
  onChange: Change<Condition | undefined>;
}

/** A condition that need not be there. */
export function OptionalCondition({ label, add, value, onChange }: OptionalProps) {
  if (!value) {
    return <AddButton onClick={() => onChange(newCondition("flag"))}>{add}</AddButton>;
  }
  return (
    <ConditionField
      label={label}
      value={value}
      onChange={onChange}
      onRemove={() => onChange(undefined)}
    />
  );
}

interface FieldProps {
  label: string;
  value: Condition;
  onChange: Change<Condition>;
  onRemove?: () => void;
}

export function ConditionField({ label, value, onChange, onRemove }: FieldProps) {
  const isGroup = "of" in value && value.type !== "not";
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 font-medium">{label}</legend>
      <ConditionEditor value={value} onChange={onChange} onRemove={onRemove} />
      {!isGroup && (
        <AddButton
          className="mt-1"
          onClick={() => onChange({ type: "all", of: [value, newCondition("flag")] })}
        >
          Add another condition
        </AddButton>
      )}
    </fieldset>
  );
}

interface EditorProps {
  value: Condition;
  onChange: Change<Condition>;
  onRemove?: () => void;
}

function ConditionEditor({ value, onChange, onRemove }: EditorProps) {
  // "Not" is shown as a switch on what it applies to.
  const negated = value.type === "not";
  const inner = negated ? value.of : value;
  const change: Change<Condition> = (next, merge) =>
    onChange(negated ? { type: "not", of: next } : next, merge);

  const isGroup = inner.type === "all" || inner.type === "any" || inner.type === "atLeast";
  const type = (
    <div className="flex items-center gap-1">
      <button
        type="button"
        aria-pressed={negated}
        title="Turn the condition around"
        onClick={() => onChange(negated ? inner : { type: "not", of: inner })}
        className="h-9 shrink-0 rounded-[3px] border border-control px-2 font-medium text-muted hover:bg-field aria-pressed:border-mark aria-pressed:bg-navy aria-pressed:text-white"
      >
        Not
      </button>
      {inner.type === "not" ? (
        <span className="flex-1" />
      ) : (
        <select
          aria-label="Condition type"
          className="select h-9 min-w-0 flex-1 rounded-[3px] bg-field pr-7 pl-2.5 font-medium hover:bg-field-hover focus:outline-2 focus:-outline-offset-2 focus:outline-mark"
          value={inner.type}
          onChange={(event) => change(converted(inner, event.target.value as Condition["type"]))}
        >
          <optgroup label="Check">
            {factTypes.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Group">
            {groupTypes.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </optgroup>
        </select>
      )}
      {inner.type === "atLeast" && (
        <NumberInput
          label="How many"
          className="w-14"
          min={0}
          value={inner.count}
          onChange={(count, merge) => change({ ...inner, count }, merge)}
        />
      )}
      {onRemove && <IconButton icon="remove" label="Remove condition" onClick={onRemove} />}
    </div>
  );

  return (
    <div className="min-w-0">
      {type}
      <div className="mt-1 border-l-2 border-line pl-2.5">
        {isGroup ? (
          <Group value={inner} onChange={change} />
        ) : inner.type === "not" ? (
          <ConditionEditor value={inner} onChange={change} />
        ) : (
          <div className="flex flex-wrap items-center gap-1">
            <Fact value={inner} onChange={change} />
          </div>
        )}
      </div>
    </div>
  );
}

/** Keeps what it can when the type of a condition changes. */
function converted(from: Condition, type: Condition["type"]): Condition {
  if ((type === "scenePlayed" || type === "timesPlayed") && "scene" in from) {
    return { ...newCondition(type), scene: from.scene } as Condition;
  }
  const of = "of" in from ? (Array.isArray(from.of) ? from.of : [from.of]) : [from];
  switch (type) {
    case "all":
    case "any":
      return { type, of };
    case "atLeast":
      return { type, count: Math.min(2, of.length), of };
    default:
      return newCondition(type);
  }
}

type GroupCondition = Extract<Condition, { of: Condition[] }>;

function Group({ value, onChange }: { value: GroupCondition; onChange: Change<Condition> }) {
  return (
    <div className="space-y-2">
      {value.of.map((condition, index) => (
        <ConditionEditor
          key={index}
          value={condition}
          onChange={(next, merge) => onChange({ ...value, of: value.of.with(index, next) }, merge)}
          onRemove={
            value.of.length > 1
              ? () => onChange({ ...value, of: value.of.toSpliced(index, 1) })
              : undefined
          }
        />
      ))}
      <AddButton onClick={() => onChange({ ...value, of: [...value.of, newCondition("flag")] })}>
        Add condition
      </AddButton>
    </div>
  );
}

type FactCondition = Exclude<Condition, { of: unknown }>;

function Fact({ value, onChange }: { value: FactCondition; onChange: Change<Condition> }): ReactNode {
  switch (value.type) {
    case "flag":
      return (
        <>
          <EntityPicker
            kind="flags"
            className="flex-1"
            value={value.flag}
            onChange={(flag, merge) => onChange({ ...value, flag }, merge)}
          />
          <YesNo value={value.is} yes="is on" no="is off" onChange={(is) => onChange({ ...value, is })} />
        </>
      );
    case "item":
      return (
        <>
          <EntityPicker
            kind="items"
            className="min-w-32 flex-1"
            value={value.item}
            onChange={(item, merge) => onChange({ ...value, item }, merge)}
          />
          <Comparison value={value} min={0} onChange={(part, merge) => onChange({ ...value, ...part }, merge)} />
        </>
      );
    case "stat":
      return (
        <>
          <EntityPicker
            kind="stats"
            className="min-w-32 flex-1"
            value={value.stat}
            onChange={(stat, merge) => onChange({ ...value, stat }, merge)}
          />
          <Comparison value={value} onChange={(part, merge) => onChange({ ...value, ...part }, merge)} />
        </>
      );
    case "faction":
      return (
        <>
          <EntityPicker
            kind="factions"
            className="min-w-32 flex-1"
            value={value.faction}
            onChange={(faction, merge) => onChange({ ...value, faction }, merge)}
          />
          <Comparison value={value} onChange={(part, merge) => onChange({ ...value, ...part }, merge)} />
        </>
      );
    case "npcStatus":
      return (
        <>
          <EntityPicker
            kind="npcs"
            className="flex-1"
            value={value.npc}
            onChange={(npc, merge) => onChange({ ...value, npc }, merge)}
          />
          <span>is</span>
          <Select
            label="Status"
            className="w-28 flex-none"
            value={value.is}
            options={npcStatuses}
            onChange={(is) => onChange({ ...value, is })}
          />
        </>
      );
    case "npcIn":
      return (
        <>
          <EntityPicker
            kind="npcs"
            className="flex-1"
            value={value.npc}
            onChange={(npc, merge) => onChange({ ...value, npc }, merge)}
          />
          <span>is in</span>
          <EntityPicker
            kind="areas"
            className="flex-1"
            value={value.area}
            onChange={(area, merge) => onChange({ ...value, area }, merge)}
          />
        </>
      );
    case "areaUnlocked":
      return (
        <>
          <EntityPicker
            kind="areas"
            className="flex-1"
            value={value.area}
            onChange={(area, merge) => onChange({ ...value, area }, merge)}
          />
          <YesNo
            value={value.is}
            yes="is unlocked"
            no="is locked"
            onChange={(is) => onChange({ ...value, is })}
          />
        </>
      );
    case "questStatus":
      return (
        <>
          <EntityPicker
            kind="quests"
            className="flex-1"
            value={value.quest}
            onChange={(quest, merge) => onChange({ ...value, quest }, merge)}
          />
          <span>is</span>
          <Select
            label="Status"
            className="w-32 flex-none"
            value={value.is}
            options={questStatuses}
            onChange={(is) => onChange({ ...value, is })}
          />
        </>
      );
    case "questStage":
      return (
        <>
          <EntityPicker
            kind="quests"
            className="basis-full"
            value={value.quest}
            onChange={(quest, merge) =>
              onChange({ ...value, quest, stage: unsetId("stages") }, merge)
            }
          />
          <CompareSelect value={value.compare} onChange={(compare) => onChange({ ...value, compare })} />
          <StageSelect
            quest={value.quest}
            value={value.stage}
            onChange={(stage) => onChange({ ...value, stage })}
          />
        </>
      );
    case "day":
      return (
        <>
          <Comparison value={value} min={0} onChange={(part, merge) => onChange({ ...value, ...part }, merge)} />
          <DayCounterHint />
        </>
      );
    case "scenePlayed":
      return (
        <>
          <EntityPicker
            kind="scenes"
            className="flex-1"
            value={value.scene}
            onChange={(scene, merge) => onChange({ ...value, scene }, merge)}
          />
          <YesNo
            value={value.is}
            yes="was played"
            no="was not played"
            onChange={(is) => onChange({ ...value, is })}
          />
        </>
      );
    case "timesPlayed":
      return (
        <>
          <EntityPicker
            kind="scenes"
            className="basis-full"
            value={value.scene}
            onChange={(scene, merge) => onChange({ ...value, scene }, merge)}
          />
          <span>was played</span>
          <Comparison value={value} min={0} onChange={(part, merge) => onChange({ ...value, ...part }, merge)} />
          <span>{value.value === 1 ? "time" : "times"}</span>
          <p className="basis-full text-muted">It counts each time the player leaves the scene.</p>
        </>
      );
  }
}

interface YesNoProps {
  value: boolean;
  yes: string;
  no: string;
  onChange: Change<boolean>;
}

export function YesNo({ value, yes, no, onChange }: YesNoProps) {
  return (
    <Select
      label="State"
      className="w-36 flex-none"
      value={value ? "yes" : "no"}
      options={[
        ["yes", yes],
        ["no", no],
      ]}
      onChange={(next) => onChange(next === "yes")}
    />
  );
}

function CompareSelect({ value, onChange }: { value: Compare; onChange: Change<Compare> }) {
  return (
    <Select
      label="Comparison"
      className="w-26 flex-none"
      value={value}
      options={compares}
      onChange={onChange}
    />
  );
}

interface ComparisonProps {
  value: { compare: Compare; value: number };
  min?: number;
  onChange: Change<{ compare?: Compare; value?: number }>;
}

function Comparison({ value, min, onChange }: ComparisonProps) {
  return (
    <>
      <CompareSelect value={value.compare} onChange={(compare) => onChange({ compare })} />
      <NumberInput
        label="Amount"
        className="w-16 flex-none"
        min={min}
        value={value.value}
        onChange={(value, merge) => onChange({ value }, merge)}
      />
    </>
  );
}

interface StageSelectProps {
  quest: string;
  value: string;
  onChange: Change<string>;
}

export function StageSelect({ quest, value, onChange }: StageSelectProps) {
  const found = useProject((p) => p.world.quests.find((q) => q.id === quest));
  const stages = (found?.stages ?? []).map((s) => [s.id, s.name || "Untitled"] as const);
  const known = stages.some(([id]) => id === value);
  const missing = isUnset(value)
    ? found && stages.length === 0
      ? "No stages yet"
      : "Choose a stage"
    : "Missing stage";
  return (
    <Select
      label="Stage"
      className="w-auto flex-1"
      value={value}
      unfinished={!known}
      options={known ? stages : [[value, missing] as const, ...stages]}
      onChange={onChange}
    />
  );
}

export function DayCounterHint() {
  const isOff = useProject((p) => p.settings.lastDay === undefined);
  if (!isOff) return null;
  return (
    <p className="basis-full text-[15px] text-warning-ink">
      The day counter is off. Turn it on in the project settings.
    </p>
  );
}
