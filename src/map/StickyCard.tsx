import { NodeResizeControl, useReactFlowStoreApi, type Node, type NodeProps } from "@xyflow/react";
import { memo, useEffect, useId, useRef } from "react";
import { Icon, IconButton } from "../components/fields";
import { editor } from "../editor/editor";
import type { StickyNote } from "../story/model";
import { Colors, shade } from "../tags/Tags";

export type NoteNode = Node<{ note: StickyNote }, "note">;

/** Draws the notes on the map, and takes what has not changed from the last drawing. */
export function drawNotes(notes: readonly StickyNote[], last: NoteNode[]): NoteNode[] {
  const before = new Map(last.map((node) => [node.id, node]));
  return notes.map((note) => {
    const old = before.get(note.id);
    if (old?.data.note === note && old.position.x === note.x && old.position.y === note.y) return old;
    return {
      id: note.id,
      type: "note",
      position: { x: note.x, y: note.y },
      width: note.width,
      height: note.height,
      data: { note },
      selected: old?.selected ?? false,
      // Behind the scenes, even when it is selected, so that a big one can go around some.
      zIndex: -2000,
      connectable: false,
      dragHandle: ".note-handle",
      ariaLabel: `Note: ${note.text || "empty"}`,
    };
  });
}

function change(id: string, next: Partial<StickyNote>, merge?: string) {
  editor.edit(
    (p) => {
      const note = p.layout.notes?.find((each) => each.id === id);
      if (note) Object.assign(note, next);
    },
    { merge },
  );
}

/** A note to write in. Its top strip moves it, and its corner makes it bigger. */
export const StickyCard = memo(function StickyCard({ id, data, selected }: NodeProps<NoteNode>) {
  const { color, text = "" } = data.note;
  const merge = useId();
  const { optionsStore } = useReactFlowStoreApi();
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editor.takeNaming(id)) field.current?.focus({ preventScroll: true });
  }, [id]);
  return (
    <div
      className={`flex h-full flex-col overflow-hidden rounded-[3px] ${selected ? "ring-2 ring-mark" : ""}`}
      style={{ background: `color-mix(in srgb, ${shade(color)} 16%, var(--color-paper))` }}
    >
      <div
        className={`note-handle flex shrink-0 cursor-grab items-center gap-2 ${selected ? "h-8 pl-2" : "h-5"}`}
        style={{ background: `color-mix(in srgb, ${shade(color)} ${selected ? 25 : 55}%, var(--color-paper))` }}
      >
        {selected && (
          <>
            <div className="nodrag">
              <Colors isSmall value={color} onChange={(color) => change(id, { color })} />
            </div>
            <IconButton
              className="nodrag"
              icon="delete"
              label="Delete note"
              onClick={() =>
                editor.edit((p) => {
                  p.layout.notes = p.layout.notes?.filter((note) => note.id !== id);
                })
              }
            />
          </>
        )}
      </div>
      <textarea
        ref={field}
        dir="auto"
        aria-label="Note"
        placeholder="Write a note"
        value={text}
        // Also when it is new, or reached with the keyboard.
        onFocus={() => {
          if (!selected) optionsStore.getState().addSelectedNodes([id]);
        }}
        onChange={(event) => change(id, { text: event.target.value }, merge)}
        className={`nodrag min-h-0 w-full flex-1 resize-none px-2.5 py-1.5 outline-none placeholder:text-muted group-data-far/map:text-[30px] group-data-far/map:leading-[1.15] ${selected ? "nowheel" : ""}`}
      />
      {selected && (
        <NodeResizeControl
          position="bottom-right"
          minWidth={200}
          minHeight={80}
          className="border-0! bg-transparent!"
          onResizeEnd={(_, { width, height }) => change(id, { width: Math.round(width), height: Math.round(height) })}
        >
          <span className="absolute right-1 bottom-1 rotate-45 text-muted">
            <Icon name="right" />
          </span>
        </NodeResizeControl>
      )}
    </div>
  );
});
