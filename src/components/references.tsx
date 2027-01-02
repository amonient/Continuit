import { useId, useMemo } from "react";
import { editor, useProject } from "../editor/editor";
import {
  addEntity,
  addScene,
  isUnset,
  kindNames,
  type WorldKind,
} from "../story/create";
import type { Destination, Next, Speaker } from "../story/model";
import { byName } from "../story/uses";
import type { Change } from "./fields";
import { Picker, type PickerOption } from "./Picker";

type Kind = WorldKind | "scenes";

/** Everything of one kind, by name. */
export function useOptions(kind: Kind): PickerOption[] {
  const source = useProject((p) => (kind === "scenes" ? p.scenes : p.world[kind]));
  return useMemo(() => {
    const options = Array.isArray(source)
      ? source.map(({ id, name }) => ({ id, name }))
      : Object.entries(source).map(([id, scene]) => ({ id, name: scene.name }));
    return options.sort(byName);
  }, [source]);
}

/** A scene made while editing another belongs beside it on the map. */
function selectedScene(): string | undefined {
  const { selection } = editor.state;
  return selection?.kind === "scenes" ? selection.id : undefined;
}

export function article(noun: string): string {
  return /^(a|e|i|o|u|npc)/i.test(noun) ? `an ${noun}` : `a ${noun}`;
}

/** What to show for an ID that is not in the project. */
function notFound(id: string, noun: string): string {
  return isUnset(id) ? `Choose ${article(noun)}` : `Missing ${noun}`;
}

interface EntityPickerProps {
  kind: Kind;
  value: string | undefined;
  onChange: Change<string>;
  label?: string;
  className?: string;
  /** Offers to choose nothing, under this name. */
  none?: { name: string; onPick: () => void };
  /** What to show when it is about several things that do not have the same one. */
  mixed?: string;
}

/** Refers to something in the project, or makes it on the spot. */
export function EntityPicker(props: EntityPickerProps) {
  const { kind, value, onChange, label, className, none, mixed } = props;
  const merge = useId();
  const found = useOptions(kind);
  const noun = kindNames[kind];
  const options = none ? [{ id: "none", name: none.name }, ...found] : found;
  return (
    <Picker
      label={label ?? noun}
      className={className}
      value={mixed ? "" : (value ?? "none")}
      otherwise={mixed ?? notFound(value ?? "", noun)}
      unfinished={mixed ? false : undefined}
      options={options}
      onChange={(id) => (id === "none" ? none?.onPick() : onChange(id))}
      creates={noun}
      onCreate={(name) => {
        // Making it and choosing it undo together.
        let id = "";
        editor.edit(
          (project) => {
            id =
              kind === "scenes"
                ? addScene(project, name, { near: selectedScene() })
                : addEntity(project, kind, name);
          },
          { merge },
        );
        onChange(id, merge);
      }}
    />
  );
}

const places = {
  unset: "Not decided yet",
  continue: "Next block",
  leave: "Free roam",
  return: "Return from the visit",
  ending: "The story ends",
};

interface LinkPickerProps<T> {
  label: string;
  value: T | undefined;
  onChange: Change<T>;
  className?: string;
  /** Whether play can get here, so that it has to lead somewhere. */
  needed?: boolean;
}

/** Where a choice or check leads. */
export function DestinationPicker(props: LinkPickerProps<Destination>) {
  return <LinkPicker {...props} fixed={["continue", "leave", "return", "unset"]} />;
}

/** What follows a scene. */
export function NextPicker(props: LinkPickerProps<Next>) {
  return <LinkPicker {...props} fixed={["leave", "return", "ending", "unset"]} />;
}

function LinkPicker<T extends string>(
  props: LinkPickerProps<T | { scene: string }> & { fixed: (T & keyof typeof places)[] },
) {
  const { label, value = "unset", onChange, className, needed = true, fixed } = props;
  const merge = useId();
  const scenes = useOptions("scenes");
  const id = typeof value === "object" ? value.scene : value;
  return (
    <Picker
      label={label}
      className={className}
      value={id}
      otherwise={notFound(id, "scene")}
      unfinished={(needed && id === "unset") || undefined}
      options={[...fixed.map((place) => ({ id: place, name: places[place] })), ...scenes]}
      onChange={(id) => onChange(id in places ? (id as T) : { scene: id })}
      creates="scene"
      onCreate={(name) => {
        let scene = "";
        editor.edit(
          (project) => {
            scene = addScene(project, name, { near: selectedScene() });
          },
          { merge },
        );
        onChange({ scene }, merge);
      }}
    />
  );
}

interface SpeakerPickerProps {
  value: Speaker;
  onChange: Change<Speaker>;
  className?: string;
}

export function SpeakerPicker({ value, onChange, className }: SpeakerPickerProps) {
  const merge = useId();
  const npcs = useOptions("npcs");
  const id = typeof value === "object" ? value.npc : value;
  return (
    <Picker
      label="Speaker"
      className={className}
      value={id}
      otherwise={notFound(id, kindNames.npcs)}
      options={[{ id: "narrator", name: "Narrator" }, { id: "player", name: "Player" }, ...npcs]}
      onChange={(id) => onChange(id === "narrator" || id === "player" ? id : { npc: id })}
      creates={kindNames.npcs}
      onCreate={(name) => {
        let npc = "";
        editor.edit(
          (project) => {
            npc = addEntity(project, "npcs", name);
          },
          { merge },
        );
        onChange({ npc }, merge);
      }}
    />
  );
}
