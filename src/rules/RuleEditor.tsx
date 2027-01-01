import type { ReactNode } from "react";
import { AlertCard, hasStartScene } from "../alerts/AlertList";
import { asFound, useAlerts } from "../alerts/alerts";
import { AlertIcon } from "../alerts/AlertIcon";
import { ConditionField } from "../components/ConditionEditor";
import { Field, Select, Titled, type Change } from "../components/fields";
import { Picker } from "../components/Picker";
import { useOptions } from "../components/references";
import { useEditor, useProject } from "../editor/editor";
import { isUnset, unsetId } from "../story/create";
import type { Must, Rule, RulePlace } from "../story/model";

const musts: [Must, string][] = [
  ["never", "must never happen"],
  ["always", "must always be true"],
  ["possible", "must be possible"],
];

const legends: Record<Must, string> = {
  never: "What must never happen",
  always: "What must always be true",
  possible: "What must be possible",
};

type PlaceKind = "anytime" | "scene" | "endings" | "ending";

const placeKinds: [PlaceKind, string][] = [
  ["anytime", "at any time"],
  ["scene", "when a scene begins"],
  ["endings", "at every ending"],
  ["ending", "at one ending"],
];

/** An ending that must be possible need only come about once. */
const possiblePlaces = placeKinds.map(([kind, name]): [PlaceKind, string] => [
  kind,
  kind === "endings" ? "at any ending" : name,
]);

function kindOfPlace(at: RulePlace): PlaceKind {
  return typeof at === "string" ? at : "scene" in at ? "scene" : "ending";
}

function newPlace(kind: PlaceKind): RulePlace | undefined {
  switch (kind) {
    case "anytime":
      return undefined;
    case "endings":
      return kind;
    case "scene":
      return { scene: unsetId("scenes") };
    case "ending":
      return { ending: unsetId("scenes") };
  }
}

export function RuleFields({ rule, onChange }: { rule: Rule; onChange: Change<Rule> }) {
  const { must, at = "anytime", when } = rule;
  return (
    <>
      <Verdict id={rule.id} />
      <Field label="This">
        <Select value={must} options={musts} onChange={(must) => onChange({ ...rule, must })} />
      </Field>
      <Field label="Where it counts">
        <Select
          value={kindOfPlace(at)}
          options={must === "possible" ? possiblePlaces : placeKinds}
          onChange={(kind) => onChange({ ...rule, at: newPlace(kind) })}
        />
      </Field>
      {typeof at === "object" &&
        ("scene" in at ? (
          <Titled title="Scene">
            <ScenePicker
              label="Scene"
              value={at.scene}
              onChange={(scene) => onChange({ ...rule, at: { scene } })}
            />
          </Titled>
        ) : (
          <Titled title="Ending">
            <ScenePicker
              label="Ending"
              value={at.ending}
              onlyEndings
              onChange={(ending) => onChange({ ...rule, at: { ending } })}
            />
          </Titled>
        ))}
      <ConditionField
        label={legends[must]}
        value={when}
        onChange={(when, merge) => onChange({ ...rule, when }, merge)}
      />
    </>
  );
}

interface ScenePickerProps {
  label: string;
  value: string;
  onlyEndings?: boolean;
  onChange: (id: string) => void;
}

/** Picks from the scenes there are. A rule is no place to make new ones. */
function ScenePicker({ label, value, onlyEndings, onChange }: ScenePickerProps) {
  const scenes = useProject((p) => p.scenes);
  const options = useOptions("scenes").filter(({ id }) => !onlyEndings || scenes[id]?.next === "ending");
  const noun = onlyEndings ? "ending" : "scene";
  // It can have stopped being an ending since.
  const otherwise = scenes[value]?.name ?? (isUnset(value) ? `Choose ${onlyEndings ? "an" : "a"} ${noun}` : `Missing ${noun}`);
  return (
    <Picker
      label={label}
      value={value}
      otherwise={otherwise || "Untitled"}
      options={options}
      onChange={onChange}
    />
  );
}

/** What trying every route said about a rule. Alerts are shown elsewhere. */
function Verdict({ id }: { id: string }) {
  const result = useAlerts((s) => s.rules.get(id));
  const status = useAlerts((s) => s.status);
  const hasAlerts = useAlerts((s) => s.byId.has(id));
  const hasStart = useEditor(hasStartScene);
  if (!hasStart) return <Remark>Nothing can be tried until there is a start scene.</Remark>;
  if (status === "checking") return <Remark>Checking…</Remark>;
  if (!result || hasAlerts) return null;
  switch (result.verdict) {
    case "broken":
      return null;
    case "holds":
      return (
        <section aria-label="Result">
          <AlertCard alert={asFound(result)} />
        </section>
      );
    case "neverThere":
      return <Remark>Play never gets there, so there is nothing to check yet.</Remark>;
    case "notProven":
      return (
        <Remark>
          <AlertIcon kind="unproven" className="mt-[3px] size-4" />
          Not proven. Nothing was found that settles it, but there are too many routes to try them all.
        </Remark>
      );
  }
}

function Remark({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="flex gap-2 rounded-[3px] border border-line px-2.5 py-2 text-muted">
      {children}
    </p>
  );
}
