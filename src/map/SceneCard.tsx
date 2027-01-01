import { Handle, Position as Side, type NodeProps } from "@xyflow/react";
import { memo } from "react";
import { AlertIcon } from "../alerts/AlertIcon";
import { isAbout, worst } from "../alerts/alerts";
import type { Alert, Severity } from "../alerts/model";
import { useProject } from "../editor/editor";
import { cardPadding, headHeight, rowHeight, tagsHeight } from "../story/arrange";
import { describe } from "../story/describe";
import { exits, type Exit } from "../story/links";
import { inShort } from "../story/text";
import { TagChip } from "../tags/Tags";
import type { SceneNode } from "./graph";

/** A scene on the map, with a port for each way out of it. */
export const SceneCard = memo(function SceneCard({ data, selected }: NodeProps<SceneNode>) {
  const { scene, isStart, note, alerts, isUnproven, isPlaying } = data;
  const mark = worst(alerts);
  const area = useProject((p) => p.world.areas.find((a) => a.id === scene.area)?.name);
  const tags = useProject((p) => p.world.tags);
  const color = scene.quest ? "bg-quest" : "bg-story";
  const about = [isStart && "Start", scene.open && "Open to walk in", area].filter(Boolean);
  return (
    <div
      className={`h-full rounded-[3px] shadow-sm ${mark ? tints[mark] : "bg-white"} ${selected || isPlaying ? `${thick} ring-navy` : mark ? `${thick} ${rings[mark]}` : note ? `${thick} ring-story` : "ring-1 ring-control"}`}
    >
      {(mark || isUnproven) && (
        <span className="absolute -top-3 -right-3 z-1 flex items-center rounded-full bg-white p-0.5 shadow-sm group-data-far/map:-top-7 group-data-far/map:-right-7">
          <AlertIcon
            kind={mark ?? "unproven"}
            label={mark ? sayAlerts(alerts!, mark) : "Not proven"}
            className="size-5 group-data-far/map:size-12"
          />
        </span>
      )}
      {(isPlaying || note) && (
        <p className="absolute bottom-full left-0 mb-1.5 max-w-full truncate rounded-[3px] bg-navy px-1.5 text-[14px] font-medium text-white group-data-far/map:mb-3 group-data-far/map:text-[28px]">
          {isPlaying ? "▶ Playing" : note}
        </p>
      )}
      <Handle
        type="target"
        position={Side.Left}
        isConnectableStart={false}
        className={`port ${color}`}
        style={{ top: headHeight / 2 }}
      />
      <div style={{ height: headHeight }}>
        <div className="flex h-full flex-col justify-center px-3 group-data-far/map:absolute group-data-far/map:inset-0">
          <p className="truncate font-semibold group-data-far/map:line-clamp-2 group-data-far/map:text-[30px] group-data-far/map:leading-[1.15] group-data-far/map:whitespace-normal">
            {scene.name || "Untitled"}
          </p>
          {about.length > 0 && (
            <p className="truncate text-[14px] text-muted group-data-far/map:hidden">
              {about.join(", ")}
            </p>
          )}
        </div>
      </div>
      {exits(scene).map((exit) => (
        <ExitRow
          key={exit.id}
          exit={exit}
          color={color}
          mark={worst(alerts?.filter((alert) => isAbout(alert, exit.id)))}
        />
      ))}
      {scene.tags && scene.tags.length > 0 && (
        <div
          className="absolute inset-x-3 flex gap-1 overflow-hidden group-data-far/map:inset-x-1"
          style={{ bottom: cardPadding, height: tagsHeight - 4 }}
        >
          {scene.tags.map((id) => {
            const tag = tags.find((each) => each.id === id);
            return tag && <TagChip key={id} tag={tag} />;
          })}
        </div>
      )}
    </div>
  );
});

const thick = "ring-2 group-data-far/map:ring-6";
const rings: Record<Severity, string> = { broken: "ring-broken", warning: "ring-warning" };
const tints: Record<Severity, string> = {
  broken: "bg-broken-tint",
  warning: "bg-warning-tint",
};

const dots: Record<Severity, string> = { broken: "bg-broken", warning: "bg-warning" };

function sayAlerts(alerts: readonly Alert[], mark: Severity): string {
  const count = alerts.length === 1 ? "1 alert" : `${alerts.length} alerts`;
  return mark === "broken" ? `Broken: ${count}` : `Worth a look: ${count}`;
}

const places = {
  unset: "To decide",
  continue: "Next block",
  leave: "Free roam",
  return: "Returns",
  ending: "The end",
};

function ExitRow({ exit, color, mark }: { exit: Exit; color: string; mark: Severity | null }) {
  const { from, to } = exit;
  const text = useProject((project) => {
    switch (from.type) {
      case "option":
        return inShort(from.text, project.world) || "Untitled option";
      case "branch":
        return `If ${describe(from.when, project)}`;
      case "otherwise":
        return "Otherwise";
      case "outcome":
        return `${from.share} chance`;
      case "visit":
        return "Visit";
      case "next":
        return "Then";
    }
  });
  const isMissing = useProject((p) => typeof to === "object" && !p.scenes[to.scene]);
  const place = isMissing ? "Missing scene" : typeof to === "string" ? places[to] : "";
  const [words, dot] = isMissing
    ? ["text-broken", "border-broken! bg-white"]
    : to === "unset"
      ? ["text-warning-ink", "border-warning! bg-white"]
      : typeof to === "string"
        ? ["text-muted", "border-control! bg-white"]
        : ["", mark ? dots[mark] : color];
  return (
    <div
      className="relative flex items-center gap-2 px-3 text-[15px] group-data-far/map:invisible"
      style={{ height: rowHeight }}
    >
      <span
        className={`min-w-0 flex-1 truncate ${mark === "broken" ? "text-broken" : mark ? "text-warning-ink" : ""}`}
        title={text}
      >
        {text}
      </span>
      {place && (
        <span className={`shrink-0 text-[14px] ${words}`}>
          {place}
        </span>
      )}
      <Handle
        type="source"
        id={exit.id}
        position={Side.Right}
        isConnectableEnd={false}
        aria-label={`Link from ${text}`}
        className={`port ${dot}`}
      />
    </div>
  );
}
