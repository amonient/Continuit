import type { ReactNode } from "react";
import { newEffect, unsetId } from "../story/create";
import type { Effect } from "../story/model";
import { DayCounterHint, npcStatuses, questStatuses, StageSelect, YesNo } from "./ConditionEditor";
import { AddButton, IconButton, NumberInput, Select, type Change } from "./fields";
import { EntityPicker } from "./references";

const effectTypes: [Effect["type"], string][] = [
  ["setFlag", "Set flag"],
  ["giveItem", "Give item"],
  ["takeItem", "Take item"],
  ["adjustStat", "Adjust stat"],
  ["adjustFaction", "Adjust faction"],
  ["moveNpc", "Move NPC"],
  ["setNpcStatus", "Set NPC status"],
  ["setAreaUnlocked", "Lock or unlock area"],
  ["setQuestStatus", "Set quest status"],
  ["setQuestStage", "Set quest stage"],
  ["advanceDay", "Move the day on"],
];

interface Props {
  value: Effect[];
  onChange: Change<Effect[]>;
}

export function EffectList({ value, onChange }: Props) {
  return (
    <div className="space-y-2">
      {value.map((effect, index) => (
        <div key={index}>
          <div className="flex items-center gap-1">
            <Select
              label="Effect type"
              className="flex-1 font-medium"
              value={effect.type}
              options={effectTypes}
              onChange={(type) => onChange(value.with(index, newEffect(type)))}
            />
            <IconButton
              icon="remove"
              label="Remove effect"
              onClick={() => onChange(value.toSpliced(index, 1))}
            />
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1 border-l-2 border-line pl-2.5">
            <Details
              value={effect}
              onChange={(next, merge) => onChange(value.with(index, next), merge)}
            />
          </div>
        </div>
      ))}
      <AddButton onClick={() => onChange([...value, newEffect("setFlag")])}>Add effect</AddButton>
    </div>
  );
}

function Details({ value, onChange }: { value: Effect; onChange: Change<Effect> }): ReactNode {
  switch (value.type) {
    case "setFlag":
      return (
        <>
          <EntityPicker
            kind="flags"
            className="flex-1"
            value={value.flag}
            onChange={(flag, merge) => onChange({ ...value, flag }, merge)}
          />
          <YesNo
            value={value.value}
            yes="turns on"
            no="turns off"
            onChange={(next) => onChange({ ...value, value: next })}
          />
        </>
      );
    case "giveItem":
    case "takeItem":
      return (
        <>
          <EntityPicker
            kind="items"
            className="flex-1"
            value={value.item}
            onChange={(item, merge) => onChange({ ...value, item }, merge)}
          />
          <NumberInput
            label="How many"
            className="w-16 flex-none"
            min={0}
            value={value.count}
            onChange={(count, merge) => onChange({ ...value, count }, merge)}
          />
        </>
      );
    case "adjustStat":
      return (
        <>
          <EntityPicker
            kind="stats"
            className="flex-1"
            value={value.stat}
            onChange={(stat, merge) => onChange({ ...value, stat }, merge)}
          />
          <Adjustment value={value.by} onChange={(by, merge) => onChange({ ...value, by }, merge)} />
        </>
      );
    case "adjustFaction":
      return (
        <>
          <EntityPicker
            kind="factions"
            className="flex-1"
            value={value.faction}
            onChange={(faction, merge) => onChange({ ...value, faction }, merge)}
          />
          <Adjustment value={value.by} onChange={(by, merge) => onChange({ ...value, by }, merge)} />
        </>
      );
    case "moveNpc":
      return (
        <>
          <EntityPicker
            kind="npcs"
            className="flex-1"
            value={value.npc}
            onChange={(npc, merge) => onChange({ ...value, npc }, merge)}
          />
          <span>to</span>
          <EntityPicker
            kind="areas"
            className="flex-1"
            value={value.to}
            none={{ name: "Nowhere", onPick: () => onChange({ type: value.type, npc: value.npc }) }}
            onChange={(to, merge) => onChange({ ...value, to }, merge)}
          />
        </>
      );
    case "setNpcStatus":
      return (
        <>
          <EntityPicker
            kind="npcs"
            className="flex-1"
            value={value.npc}
            onChange={(npc, merge) => onChange({ ...value, npc }, merge)}
          />
          <span>is now</span>
          <Select
            label="Status"
            className="w-28 flex-none"
            value={value.status}
            options={npcStatuses}
            onChange={(status) => onChange({ ...value, status })}
          />
        </>
      );
    case "setAreaUnlocked":
      return (
        <>
          <EntityPicker
            kind="areas"
            className="flex-1"
            value={value.area}
            onChange={(area, merge) => onChange({ ...value, area }, merge)}
          />
          <YesNo
            value={value.unlocked}
            yes="unlocks"
            no="locks"
            onChange={(unlocked) => onChange({ ...value, unlocked })}
          />
        </>
      );
    case "setQuestStatus":
      return (
        <>
          <EntityPicker
            kind="quests"
            className="flex-1"
            value={value.quest}
            onChange={(quest, merge) => onChange({ ...value, quest }, merge)}
          />
          <span>is now</span>
          <Select
            label="Status"
            className="w-32 flex-none"
            value={value.status}
            options={questStatuses}
            onChange={(status) => onChange({ ...value, status })}
          />
        </>
      );
    case "setQuestStage":
      return (
        <>
          <EntityPicker
            kind="quests"
            className="flex-1"
            value={value.quest}
            onChange={(quest, merge) =>
              onChange({ ...value, quest, stage: unsetId("stages") }, merge)
            }
          />
          <StageSelect
            quest={value.quest}
            value={value.stage}
            onChange={(stage) => onChange({ ...value, stage })}
          />
        </>
      );
    case "advanceDay":
      return (
        <>
          <span>by</span>
          <NumberInput
            label="Days"
            className="w-16 flex-none"
            min={0}
            value={value.by}
            onChange={(by, merge) => onChange({ ...value, by }, merge)}
          />
          <span>{value.by === 1 ? "day" : "days"}</span>
          <DayCounterHint />
        </>
      );
  }
}

function Adjustment({ value, onChange }: { value: number; onChange: Change<number> }) {
  return (
    <>
      <span>by</span>
      <NumberInput label="Amount" className="w-16 flex-none" value={value} onChange={onChange} />
    </>
  );
}
