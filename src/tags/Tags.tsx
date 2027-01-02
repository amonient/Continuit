import { Picker } from "../components/Picker";
import { IconButton, Titled } from "../components/fields";
import { editor, useProject } from "../editor/editor";
import { addEntity, colors } from "../story/create";
import type { Color, Tag } from "../story/model";
import { byName } from "../story/uses";

/** What a colour looks like. */
export const shade = (color: Color) => `var(--color-tag-${color})`;

export function TagChip({ tag }: { tag: Tag }) {
  return (
    <span
      title={tag.name}
      className="min-w-3 max-w-full truncate rounded-[3px] px-1.5 text-[14px] leading-5 font-medium text-white group-data-far/map:flex-1 group-data-far/map:text-transparent"
      style={{ background: shade(tag.color) }}
    >
      {tag.name || "Untitled"}
    </span>
  );
}

/** The tags of a scene, to add to and take from. */
export function TagsField({ value, onChange }: { value: string[]; onChange: (tags: string[]) => void }) {
  const all = useProject((p) => p.world.tags);
  const tags = value.flatMap((id) => all.find((tag) => tag.id === id) ?? []);
  // Such as after the files were changed outside the app.
  const missing = value.filter((id) => !all.some((tag) => tag.id === id));
  return (
    <Titled title="Tags">
      {value.length > 0 && (
        <ul aria-label="Tags" className="mb-1.5 flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <li key={tag.id} className="flex max-w-full items-center rounded-[3px] bg-field pl-1.5">
              <button
                type="button"
                className="flex min-w-0 items-center"
                title={`Go to ${tag.name}`}
                onClick={() => editor.select({ kind: "tags", id: tag.id })}
              >
                <TagChip tag={tag} />
              </button>
              <IconButton
                icon="remove"
                label={`Take off ${tag.name}`}
                onClick={() => onChange(value.filter((id) => id !== tag.id))}
              />
            </li>
          ))}
          {missing.map((id) => (
            <li key={id} className="flex max-w-full items-center rounded-[3px] bg-field pl-1.5 text-muted">
              Missing tag
              <IconButton
                icon="remove"
                label="Take off missing tag"
                onClick={() => onChange(value.filter((other) => other !== id))}
              />
            </li>
          ))}
        </ul>
      )}
      <Picker
        label="Add a tag"
        value=""
        otherwise="Add a tag…"
        unfinished={false}
        options={all.filter(({ id }) => !value.includes(id)).sort(byName)}
        onChange={(id) => onChange([...value, id])}
        creates="tag"
        onCreate={(name) => {
          // It has this one already.
          if (tags.some((tag) => tag.name.toLowerCase() === name.toLowerCase())) return;
          editor.together(() => {
            let id = "";
            editor.edit((p) => {
              id = addEntity(p, "tags", name);
            });
            onChange([...value, id]);
          });
        }}
      />
    </Titled>
  );
}

interface ColorProps {
  value: Color;
  onChange: (color: Color) => void;
  /** Small, for where there is little room. */
  isSmall?: boolean;
}

export function Colors({ value, onChange, isSmall }: ColorProps) {
  return (
    <div role="radiogroup" aria-label="Colour" className={`flex ${isSmall ? "gap-1" : "gap-2"}`}>
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={color === value}
          aria-label={color[0]!.toUpperCase() + color.slice(1)}
          title={color[0]!.toUpperCase() + color.slice(1)}
          className={`rounded-[3px] ring-mark ring-offset-2 ring-offset-paper aria-checked:ring-2 ${isSmall ? "size-4" : "size-7"}`}
          style={{ background: shade(color) }}
          onClick={() => onChange(color)}
        />
      ))}
    </div>
  );
}

export function ColorField({ value, onChange }: ColorProps) {
  return (
    <Titled title="Colour">
      <Colors value={value} onChange={onChange} />
    </Titled>
  );
}
