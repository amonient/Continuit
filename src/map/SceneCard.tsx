import { Handle, Position as Side, type NodeProps } from "@xyflow/react";
import { memo } from "react";
import { useProject } from "../editor/editor";
import { headHeight, rowHeight } from "../story/arrange";
import { describe } from "../story/describe";
import { exits, type Exit } from "../story/links";
import type { SceneNode } from "./graph";

/** A scene on the map, with a port for each way out of it. */
export const SceneCard = memo(function SceneCard({ data, selected }: NodeProps<SceneNode>) {
  const { scene, isStart, note } = data;
  const area = useProject((p) => p.world.areas.find((a) => a.id === scene.area)?.name);
  const color = scene.quest ? "bg-quest" : "bg-story";
  const about = [isStart && "Start", scene.open && "Open to walk in", area].filter(Boolean);
  return (
    <div
      className={`h-full rounded-[3px] bg-white shadow-sm ${selected ? "ring-2 ring-navy group-data-far/map:ring-6" : note ? "ring-2 ring-story group-data-far/map:ring-6" : "ring-1 ring-control"}`}
    >
      {note && (
        <p className="absolute bottom-full left-0 mb-1.5 max-w-full truncate rounded-[3px] bg-navy px-1.5 text-[14px] font-medium text-white group-data-far/map:mb-3 group-data-far/map:text-[28px]">
          {note}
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
        <ExitRow key={exit.id} exit={exit} color={color} />
      ))}
    </div>
  );
});

const places = {
  unset: "To decide",
  continue: "Next block",
  leave: "Free roam",
  ending: "The end",
};

function ExitRow({ exit, color }: { exit: Exit; color: string }) {
  const { from, to } = exit;
  const text = useProject((project) => {
    switch (from.type) {
      case "option":
        return from.text || "Untitled option";
      case "branch":
        return `If ${describe(from.when, project)}`;
      case "otherwise":
        return "Otherwise";
      case "next":
        return "Then";
    }
  });
  const isMissing = useProject((p) => typeof to === "object" && !p.scenes[to.scene]);
  const place = isMissing ? "Missing scene" : typeof to === "string" ? places[to] : "";
  const isUnfinished = isMissing || to === "unset";
  const isLinked = typeof to === "object" && !isMissing;
  return (
    <div
      className="relative flex items-center gap-2 px-3 text-[15px] group-data-far/map:invisible"
      style={{ height: rowHeight }}
    >
      <span className="min-w-0 flex-1 truncate" title={text}>
        {text}
      </span>
      {place && (
        <span className={`shrink-0 text-[14px] ${isUnfinished ? "text-warning-ink" : "text-muted"}`}>
          {place}
        </span>
      )}
      <Handle
        type="source"
        id={exit.id}
        position={Side.Right}
        isConnectableEnd={false}
        aria-label={`Link from ${text}`}
        className={`port ${isLinked ? color : isUnfinished ? "border-warning! bg-white" : "border-control! bg-white"}`}
      />
    </div>
  );
}
