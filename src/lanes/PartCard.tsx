import { Handle, Position as Side, type NodeProps } from "@xyflow/react";
import { memo, type ReactNode } from "react";
import { AlertIcon } from "../alerts/AlertIcon";
import { useAlerts } from "../alerts/alerts";
import { editor, useProject } from "../editor/editor";
import { describe } from "../story/describe";
import type { Condition } from "../story/model";
import { partHead, partPort, partRow, type Part } from "./arrange";
import { effectWords, type QuestEffect } from "./effects";
import type { PartNode } from "./graph";

const titles: Record<Part["type"], string> = {
  opens: "Opens",
  closes: "Closes for good",
  endings: "Effect on endings",
};

/** For when there is only room for a word. */
const shortTitles: Record<Part["type"], string> = {
  opens: "Opens",
  closes: "Closes",
  endings: "Endings",
};

/** Says how a quest opens, how it closes, or what it means for the endings. */
export const PartCard = memo(function PartCard({ data: { part } }: NodeProps<PartNode>) {
  const { quest, type } = part;
  const { when, until } = quest.availability ?? {};
  return (
    <section
      aria-label={`${titles[type]}: ${quest.name}`}
      className={`h-full rounded-[3px] bg-paper shadow-sm ring-1 ${type === "closes" ? "ring-muted" : "ring-quest"}`}
    >
      <Handle
        type="target"
        position={Side.Left}
        isConnectable={false}
        className={`port ${type === "closes" ? "bg-muted" : "bg-quest"} ${type === "endings" ? "opacity-0" : ""}`}
        style={{ top: partPort }}
      />
      {type === "closes" && (
        <Handle
          type="source"
          position={Side.Right}
          isConnectable={false}
          className="port opacity-0"
          style={{ top: partPort }}
        />
      )}
      <button
        type="button"
        title={`Edit ${quest.name || "the quest"}`}
        className="nodrag nopan pointer-events-auto block w-full rounded-[3px] text-left -outline-offset-2 hover:bg-field"
        style={{ height: type === "endings" ? partHead : "100%" }}
        onClick={() => editor.select({ kind: "quests", id: quest.id })}
      >
        <span
          className={`block truncate px-3 text-[15px] font-semibold group-data-far/map:text-[26px] ${type === "closes" ? "text-muted" : "text-quest"}`}
        >
          <span className="group-data-far/map:hidden">{titles[type]}</span>
          <span className="hidden group-data-far/map:inline">{shortTitles[type]}</span>
        </span>
        {type === "opens" && (
          <When condition={part.way === "when" ? when : undefined}>
            {part.way === "link" ? "When a link leads here" : "From the start"}
          </When>
        )}
        {type === "closes" && <When condition={until} />}
      </button>
      {type === "endings" && <Endings part={part} />}
    </section>
  );
});

function When({ condition, children }: { condition: Condition | undefined; children?: ReactNode }) {
  const text = useProject((p) => condition && `When ${describe(condition, p)}`);
  return (
    <span className="line-clamp-2 px-3 text-[15px] leading-tight group-data-far/map:hidden" title={text}>
      {text ?? children}
    </span>
  );
}

function Endings({ part }: { part: Part & { type: "endings" } }) {
  const { effects, more, hasFailed } = part;
  const isUnavailable = useAlerts((s) => s.status === "unavailable");
  const hasEnding = useProject((p) => Object.values(p.scenes).some((s) => s.next === "ending"));
  if (!hasEnding) return <Nothing>The story has no ending yet</Nothing>;
  if (!effects) return <Nothing>{isUnavailable || hasFailed ? "Could not be checked" : "Checking…"}</Nothing>;
  if (effects.length === 0) return <Nothing>None depends on it</Nothing>;
  return (
    <>
      {effects.map((effect) => (
        <EndingRow key={effect.ending} {...effect} />
      ))}
      {more > 0 && <Nothing>and {more} more</Nothing>}
    </>
  );
}

function Nothing({ children }: { children: ReactNode }) {
  return (
    <p className="truncate px-3 text-[15px] text-muted group-data-far/map:invisible" style={{ height: partRow }}>
      {children}
    </p>
  );
}

const explained: Record<QuestEffect["effect"], string> = {
  needed: "This ending only comes with the quest completed.",
  rulesOut: "This ending never comes once the quest is completed.",
  affects:
    "This ending can come either way, but what the quest changes is looked at on the way there.",
  notProven: "Not proven: there are too many routes to tell how much it matters.",
};

function EndingRow({ ending, effect }: QuestEffect) {
  const name = useProject((p) => p.scenes[ending]?.name || "Untitled");
  return (
    <div className="relative" style={{ height: partRow }}>
      <button
        type="button"
        title={`${effectWords[effect]} “${name}”. ${explained[effect]}`}
        className="nodrag nopan pointer-events-auto flex h-full w-full items-center gap-1 px-3 text-left text-[15px] -outline-offset-2 group-data-far/map:invisible hover:bg-field"
        onClick={() => editor.select({ kind: "scenes", id: ending })}
      >
        {effect === "notProven" && <AlertIcon kind="unproven" className="size-3.5" />}
        <span className={`shrink-0 ${effect === "needed" || effect === "rulesOut" ? "font-semibold" : ""}`}>
          {effectWords[effect]}
        </span>
        <span className="min-w-0 truncate">{name}</span>
      </button>
      <Handle type="source" id={ending} position={Side.Right} isConnectable={false} className="port bg-quest" />
    </div>
  );
}
