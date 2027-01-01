import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from "@xyflow/react";
import { memo } from "react";
import { Icon } from "../components/fields";
import { editor } from "../editor/editor";
import { setExit } from "../story/links";
import type { LinkEdge } from "./graph";

export const LinkLine = memo(function LinkLine(props: EdgeProps<LinkEdge>) {
  const [path, x, y] = getBezierPath(props);
  const { data, selected } = props;
  return (
    <>
      {data?.glows && <path d={path} className="halo" />}
      <BaseEdge path={path} interactionWidth={16} />
      {selected && data && (
        <EdgeLabelRenderer>
          <button
            type="button"
            aria-label="Remove link"
            title="Remove link"
            className="nodrag nopan pointer-events-auto absolute grid size-7 place-items-center rounded-full border border-control bg-paper text-ink hover:bg-field"
            style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
            onClick={() => editor.edit((p) => setExit(p, data.scene, data.exit, "unset"))}
          >
            <Icon name="remove" />
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
