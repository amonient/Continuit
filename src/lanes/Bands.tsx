import { ViewportPortal } from "@xyflow/react";
import type { Lane, Lanes } from "./arrange";

/** Room to the left and right of everything in the lanes. */
const margin = 60;

/** What the lanes look like behind the scenes. */
export function Bands({ lanes, target }: { lanes: Lanes; target: Lane | null }) {
  return (
    <ViewportPortal>
      {lanes.lanes.map((lane) => (
        <div
          key={lane.quest?.id ?? ""}
          className={`pointer-events-none absolute -z-1 rounded-[3px] ${lane === target ? "bg-white outline-3 outline-navy" : "bg-white/45"}`}
          style={{ left: -margin, top: lane.top, width: lanes.width + margin * 2, height: lane.height }}
        >
          {lane.quest && (
            <div
              className="absolute inset-y-0 rounded-[3px] bg-quest/9"
              style={{ left: lane.from + margin, width: Math.max(0, lane.to - lane.from) }}
            />
          )}
        </div>
      ))}
    </ViewportPortal>
  );
}
