import { useViewport } from "@xyflow/react";
import { AlertIcon } from "../alerts/AlertIcon";
import { useAlerts, worst } from "../alerts/alerts";
import { AddButton, IconButton } from "../components/fields";
import { editor } from "../editor/editor";
import { addEntity } from "../story/create";
import type { Lane } from "./arrange";

interface Props {
  lanes: Lane[];
  /** The lane that a scene is being dragged to, or the quest pointed out. */
  marked: string | null | undefined;
  onAddScene: (lane: Lane) => void;
}

/** How wide this is drawn on a map of some width, as in the classes below. */
export function laneNamesWidth(map: number): number {
  return map < 576 ? 112 : 176;
}

/** Less room than this, and a name would run into the next one. */
const leastRoom = 20;

/** The names of the lanes, which stay in view on the left. */
export function LaneNames({ lanes, marked, onAddScene }: Props) {
  const { y, zoom } = useViewport();
  const middleOf = (lane: Lane) => y + (lane.top + lane.height / 2) * zoom;
  const isMarked = (lane: Lane) => marked === (lane.quest?.id ?? null);
  // The one that matters now is never the one left out.
  const first = lanes.find(isMarked);
  let last = -Infinity;
  return (
    <div className="absolute inset-y-0 left-0 z-4 w-44 overflow-hidden border-r border-line bg-white @max-xl:w-28">
      {lanes.map((lane) => {
        const top = y + lane.top * zoom;
        const height = lane.height * zoom;
        // What is off the screen, or too close to the one above, is left out.
        if (top > window.innerHeight || top + height < 0) return null;
        const middle = middleOf(lane);
        if (lane !== first) {
          if (middle - last < leastRoom) return null;
          if (first && Math.abs(middle - middleOf(first)) < leastRoom) return null;
        }
        last = middle;
        return (
          <LaneName
            key={lane.quest?.id ?? ""}
            lane={lane}
            top={top}
            height={height}
            isMarked={isMarked(lane)}
            onAddScene={onAddScene}
          />
        );
      })}
      <div className="absolute inset-x-0 bottom-0 border-t border-line bg-white p-1.5 whitespace-nowrap @max-xl:px-0">
        {lanes.length === 1 && (
          <p className="px-1.5 pb-1 text-[15px] whitespace-normal text-muted">Every side quest gets a lane of its own.</p>
        )}
        <AddButton onClick={addQuest}>New quest</AddButton>
      </div>
    </div>
  );
}

function addQuest() {
  let id = "";
  editor.edit((p) => {
    id = addEntity(p, "quests", "New quest");
  });
  editor.select({ kind: "quests", id }, { naming: true });
}

interface LaneNameProps {
  lane: Lane;
  top: number;
  height: number;
  isMarked: boolean;
  onAddScene: (lane: Lane) => void;
}

function LaneName({ lane, top, height, isMarked, onAddScene }: LaneNameProps) {
  const { quest } = lane;
  const name = quest ? quest.name || "Untitled" : "Main story";
  const mark = useAlerts((s) => (quest ? worst(s.byId.get(quest.id)) : null));
  const isRoomy = height >= 34;
  const look = `min-w-0 flex-1 rounded-[3px] px-1.5 text-left font-semibold ${isRoomy ? "line-clamp-2" : "truncate text-[15px]"} ${isMarked ? "bg-navy text-white" : quest ? "text-quest" : "text-story"}`;
  return (
    <div
      role="group"
      aria-label={`Lane: ${name}`}
      className={`absolute inset-x-0 flex items-center gap-1 border-line px-1.5 ${height >= leastRoom ? "border-y" : ""}`}
      style={{ top, height }}
    >
      {quest ? (
        <button
          type="button"
          title={name}
          className={`${look} ${isMarked ? "" : "hover:bg-field"}`}
          onClick={() => editor.select({ kind: "quests", id: quest.id })}
        >
          {name}
        </button>
      ) : (
        <p className={look}>{name}</p>
      )}
      {mark && <AlertIcon kind={mark} label="Has alerts" className="size-3.5" />}
      {isRoomy && (
        <IconButton
          icon="plus"
          label={`New scene in ${name}`}
          className="@max-xl:hidden"
          onClick={() => onAddScene(lane)}
        />
      )}
    </div>
  );
}
