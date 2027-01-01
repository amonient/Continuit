import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useProject } from "../editor/editor";
import type { Detail, Project } from "../story/model";
import { AddButton, IconButton, TextArea, TextInput, Titled, type Change } from "./fields";

/** What can have details: everything that a game can find. */
export const detailed = ["scenes", "chapters", "quests", "npcs", "items", "factions", "stats", "areas", "flags", "answers"] as const;
export type Detailed = (typeof detailed)[number];

/** How many names from elsewhere are offered. */
const most = 6;

/** What details others of a kind have, the most common first. */
export function namesInUse(project: Project, kind: Detailed): string[] {
  const all = kind === "scenes" ? Object.values(project.scenes) : project.world[kind];
  const times = new Map<string, number>();
  for (const { details = [] } of all) {
    for (const name of new Set(details.map((detail) => detail.name.trim()))) {
      if (name) times.set(name, (times.get(name) ?? 0) + 1);
    }
  }
  return [...times].sort(([, a], [, b]) => b - a).map(([name]) => name);
}

interface Props {
  kind: Detailed;
  value: Detail[] | undefined;
  onChange: Change<Detail[] | undefined>;
}

/** Whatever else the author wants to keep about something, under names of their own. */
export function Details({ kind, value = [], onChange }: Props) {
  const project = useProject((p) => p);
  const has = new Set(value.map(({ name }) => name.trim()));
  const inUse = useMemo(() => namesInUse(project, kind), [project, kind]);
  const offered = inUse.filter((name) => !has.has(name)).slice(0, most);
  const list = useRef<HTMLUListElement>(null);
  /** The field to go on in after one is added. */
  const [next, setNext] = useState<"input" | "textarea" | null>(null);
  useLayoutEffect(() => {
    if (next) list.current?.lastElementChild?.querySelector<HTMLElement>(next)?.focus();
    setNext(null);
  }, [next]);

  function add(name: string) {
    onChange([...value, { name, text: "" }]);
    setNext(name ? "textarea" : "input");
  }

  return (
    <Titled title="Your own details">
      {value.length > 0 && (
        <ul ref={list} aria-label="Your own details" className="mb-1 space-y-2">
          {value.map((detail, index) => {
            const change = (part: Partial<Detail>, merge?: string) =>
              onChange(value.with(index, { ...detail, ...part }), merge);
            const called = detail.name || `Detail ${index + 1}`;
            return (
              <li key={index} className="flex items-start gap-1.5">
                <TextInput
                  label={`Name of detail ${index + 1}`}
                  placeholder="Name"
                  className="w-32 shrink-0 font-medium"
                  value={detail.name}
                  onChange={(name, merge) => change({ name }, merge)}
                />
                <TextArea
                  label={called}
                  rows={1}
                  className="flex-1"
                  value={detail.text}
                  onChange={(text, merge) => change({ text }, merge)}
                />
                <IconButton
                  icon="remove"
                  label={`Remove ${called}`}
                  onClick={() => onChange(value.length > 1 ? value.toSpliced(index, 1) : undefined)}
                />
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex flex-wrap gap-x-2">
        {offered.map((name) => (
          <AddButton key={name} className="max-w-full" title="Others have this too" onClick={() => add(name)}>
            <span className="truncate">{name}</span>
          </AddButton>
        ))}
        <AddButton onClick={() => add("")}>Add a detail</AddButton>
      </div>
    </Titled>
  );
}
