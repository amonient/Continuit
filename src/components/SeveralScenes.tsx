import { useState } from "react";
import { editor, useProject } from "../editor/editor";
import { removeScenes, setQuest } from "../story/create";
import type { Presence, Scene } from "../story/model";
import { byName, findUses, type Use } from "../story/uses";
import { TagChip, TagsField } from "../tags/Tags";
import { Button, Dialog, IconButton, PrimaryButton, Select, Titled, type Change } from "./fields";
import { EntityPicker } from "./references";

export const presences: [Presence, string][] = [
  ["here", "In person"],
  ["remote", "From elsewhere, such as a call"],
  ["flashback", "In a flashback, dream or recording"],
];

/** Changes several scenes at once. */
export function SeveralScenes({ ids }: { ids: string[] }) {
  const all = useProject((p) => p.scenes);
  const scenes = ids.map((id) => all[id]!);
  const edit = (change: (scene: Scene, id: string) => void, merge?: string) =>
    editor.edit((p) => ids.forEach((id) => change(p.scenes[id]!, id)), { merge });
  const presence = common(scenes.map((scene) => scene.presence ?? "here"));

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center">
          <p className="flex-1 text-muted">Changed together</p>
          <DeleteScenes ids={ids} />
        </div>
        <h2 className="text-xl font-semibold">{count(ids)}</h2>
      </div>
      <ul aria-label="Scenes" className="max-h-64 overflow-y-auto border-y border-line py-1">
        {ids.map((id, index) => {
          const name = scenes[index]!.name || "Untitled";
          return (
            <li key={id} className="flex items-center">
              <button
                type="button"
                title="Open only this one"
                className="min-w-0 flex-1 truncate rounded-[3px] px-2 py-0.5 text-left text-story hover:bg-field"
                onClick={() => editor.select({ kind: "scenes", id })}
              >
                {name}
              </button>
              <IconButton
                icon="remove"
                label={`Leave out ${name}`}
                onClick={() => editor.selectScenes(ids.filter((other) => other !== id))}
              />
            </li>
          );
        })}
      </ul>
      <p className="text-muted">What you choose here goes to all of them.</p>
      <div className="grid grid-cols-2 gap-3">
        <Shared
          title="Chapter"
          kind="chapters"
          values={scenes.map(({ chapter }) => chapter)}
          onChange={(chapter, merge) =>
            edit((scene) => {
              if (chapter) scene.chapter = chapter;
              else delete scene.chapter;
            }, merge)
          }
        />
        <Shared
          title="Side quest"
          kind="quests"
          values={scenes.map(({ quest }) => quest)}
          onChange={(quest, merge) => editor.edit((p) => ids.forEach((id) => setQuest(p, id, quest)), { merge })}
        />
      </div>
      <Tags scenes={scenes} edit={edit} />
      <Shared
        title="Area"
        kind="areas"
        values={scenes.map(({ area }) => area)}
        onChange={(area, merge) =>
          edit((scene) => {
            if (area) scene.area = area;
            else delete scene.area;
          }, merge)
        }
      />
      <Titled title="How NPCs take part">
        <Select<Presence | "mixed">
          label="How NPCs take part"
          value={presence.is ?? "mixed"}
          options={presence.isMixed ? [["mixed", different], ...presences] : presences}
          onChange={(next) => {
            if (next !== "mixed") edit((scene) => void (scene.presence = next));
          }}
        />
      </Titled>
    </div>
  );
}

const different = "Different ones";
const count = ({ length }: string[]) => `${length.toLocaleString("en")} scenes`;

/** What all of them have, if it is the same. */
function common<T>(values: T[]): { is?: T; isMixed: boolean } {
  const isMixed = values.some((value) => value !== values[0]);
  return isMixed ? { isMixed } : { is: values[0], isMixed };
}

interface SharedProps {
  title: string;
  kind: "chapters" | "quests" | "areas";
  values: (string | undefined)[];
  onChange: Change<string | undefined>;
}

/** Something that each scene has one of, or none. */
function Shared({ title, kind, values, onChange }: SharedProps) {
  const { is, isMixed } = common(values);
  return (
    <Titled title={title}>
      <EntityPicker
        kind={kind}
        value={is}
        mixed={isMixed ? different : undefined}
        none={{ name: "None", onPick: () => onChange(undefined) }}
        onChange={onChange}
      />
    </Titled>
  );
}

function Tags({ scenes, edit }: { scenes: Scene[]; edit: (change: (scene: Scene) => void) => void }) {
  const all = useProject((p) => p.world.tags);
  const having = (id: string) => scenes.filter((scene) => scene.tags?.includes(id)).length;
  const onAll = [...new Set(scenes[0]!.tags)].filter((id) => having(id) === scenes.length);
  const onSome = all.map((tag) => ({ tag, on: having(tag.id) })).filter(({ on }) => on > 0 && on < scenes.length);

  const put = (id: string) =>
    edit((scene) => {
      if (!scene.tags?.includes(id)) scene.tags = [...(scene.tags ?? []), id];
    });
  const takeOff = (id: string) =>
    edit((scene) => {
      if (scene.tags?.includes(id)) scene.tags = scene.tags.filter((tag) => tag !== id);
    });

  return (
    <div>
      <TagsField
        value={onAll}
        onChange={(next) => {
          for (const id of next) if (!onAll.includes(id)) put(id);
          for (const id of onAll) if (!next.includes(id)) takeOff(id);
        }}
      />
      {onSome.length > 0 && (
        <ul aria-label="Tags on some" className="mt-2 space-y-1">
          {onSome.map(({ tag, on }) => (
            <li key={tag.id} className="flex items-center gap-2">
              <span className="flex min-w-0">
                <TagChip tag={tag} />
              </span>
              <span className="flex-1 whitespace-nowrap text-muted">
                On {on.toLocaleString("en")} of {scenes.length.toLocaleString("en")}
              </span>
              <IconButton icon="plus" label={`Put ${tag.name} on all`} title="Put on all" onClick={() => put(tag.id)} />
              <IconButton icon="remove" label={`Take off ${tag.name}`} title="Take off" onClick={() => takeOff(tag.id)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DeleteScenes({ ids }: { ids: string[] }) {
  const [uses, setUses] = useState<Use[]>([]);
  const remove = () => editor.edit((p) => removeScenes(p, ids));

  function ask() {
    const { project } = editor.state;
    const found = new Map<string, Use>();
    for (const id of ids) {
      for (const use of findUses(project!, id)) {
        // What goes too needs no fixing.
        if (!ids.includes(use.id)) found.set(`${use.kind}-${use.id}`, use);
      }
    }
    if (found.size === 0) remove();
    else setUses([...found.values()].sort(byName));
  }

  return (
    <>
      <IconButton icon="delete" label={`Delete ${count(ids)}`} onClick={ask} />
      {uses.length > 0 && (
        <Dialog title={`Delete ${count(ids)}?`} onClose={() => setUses([])}>
          <p className="mt-2">These still use them, and will need fixing:</p>
          <ul className="mt-1 max-h-48 list-disc overflow-y-auto pl-5">
            {uses.map((use) => (
              <li key={`${use.kind}-${use.id}`}>{use.name || "Untitled"}</li>
            ))}
          </ul>
          <p className="mt-2 text-muted">You can undo this.</p>
          <div className="mt-4 flex justify-end gap-2">
            <Button onClick={() => setUses([])}>Keep them</Button>
            <PrimaryButton onClick={remove}>Delete {count(ids)}</PrimaryButton>
          </div>
        </Dialog>
      )}
    </>
  );
}
