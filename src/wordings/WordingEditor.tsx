import { useMemo, useState } from "react";
import { marksOf, useAlerts } from "../alerts/alerts";
import { PartHeader } from "../components/BlockList";
import { ConditionField } from "../components/ConditionEditor";
import { AddButton, Field, Select, Titled, type Change } from "../components/fields";
import { Writing, WritingTools } from "../components/Writing";
import { useProject } from "../editor/editor";
import { newCase, newCondition, newId } from "../story/create";
import type { Varies, Wording, WordingCase } from "../story/model";
import { withNames } from "../story/text";

const ways: [Varies | "when", string][] = [
  ["when", "Depending on what happened"],
  ["inOrder", "Each time, in order, then stay on the last"],
  ["around", "Each time, in order, over and over"],
  ["random", "Each time, at random"],
];

/** The same words, changing in another way. */
function inWay({ varies, cases = [], text = "", ...rest }: Wording, way: Varies | "when"): Wording {
  if (way !== "when") {
    if (varies) return { ...rest, varies: way, cases };
    // Those without a condition are one more to go through.
    const all = [...cases, { id: newId("cases"), text }];
    return { ...rest, varies: way, cases: all.map(({ id, text }) => ({ id, ...(text && { text }) })) };
  }
  const last = cases.at(-1)?.text ?? text;
  const others = cases.slice(0, -1).map((one) => ({ ...one, when: one.when ?? newCondition("flag") }));
  return { ...rest, cases: others, ...(last && { text: last }) };
}

export function WordingFields({ wording, onChange }: { wording: Wording; onChange: Change<Wording> }) {
  const { id, varies, cases = [], text = "" } = wording;
  const inBraces = useProject((p) => withNames(`{${id}}`, p.world));
  const alerts = useAlerts((s) => s.byId.get(id));
  const marks = useMemo(() => marksOf(alerts), [alerts]);
  /** What was last written in. */
  const [field, setField] = useState<HTMLInputElement | null>(null);
  const noun = varies ? "text" : "case";
  return (
    <section
      aria-label="What it says"
      onFocus={({ target }) => {
        if (target.matches("[data-writing]")) setField(target as HTMLInputElement);
      }}
    >
      <p className="mb-3 text-muted">
        Put <span className="select-text font-medium wrap-anywhere text-ink">{inBraces}</span> in a line, question or
        option, and these words take its place.
      </p>
      <Field label="It changes">
        <Select value={varies ?? "when"} options={ways} onChange={(way) => onChange(inWay(wording, way))} />
      </Field>
      <div className="sticky -top-5 z-20 mt-2 mb-1 flex min-h-11 items-center justify-between bg-paper">
        <h3 className="text-lg font-semibold">What it says</h3>
        {field?.isConnected && <WritingTools field={field} inWording />}
      </div>
      {!varies && cases.length > 1 && <p className="text-muted">The first case that holds decides.</p>}
      {varies === "random" && cases.length > 2 && <p className="text-muted">Never the same one twice in a row.</p>}
      <ol className="space-y-3" aria-label={varies ? "Texts" : "Cases"}>
        {cases.map((one, index) => {
          const change: Change<WordingCase> = (next, merge) =>
            onChange({ ...wording, cases: cases.with(index, next) }, merge);
          const name = `${varies ? "Text" : "Case"} ${index + 1}`;
          const words = (
            <Writing
              label={varies ? name : "It says"}
              placeholder="Nothing"
              value={one.text ?? ""}
              onChange={(text, merge) => change({ ...one, text }, merge)}
            />
          );
          return (
            <li key={one.id} className="border-t border-line pt-2.5">
              <PartHeader
                name={name}
                mark={marks.get(one.id)}
                index={index}
                list={cases}
                onChange={(cases) => onChange({ ...wording, cases })}
              />
              {varies ? (
                words
              ) : (
                <div className="space-y-2">
                  <ConditionField
                    label="If"
                    value={one.when ?? { type: "all", of: [] }}
                    onChange={(when, merge) => change({ ...one, when }, merge)}
                  />
                  <Titled title="It says">{words}</Titled>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <AddButton
        onClick={() => onChange({ ...wording, cases: [...cases, varies ? { id: newId("cases") } : newCase()] })}
      >
        {cases.length > 0 ? `Add another ${noun}` : `Add a ${noun}`}
      </AddButton>
      {!varies && (
        <div className="mt-2 border-t border-line pt-2.5">
          <Titled title={cases.length > 0 ? "Otherwise it says" : "It always says"}>
            <Writing
              label={cases.length > 0 ? "Otherwise it says" : "It always says"}
              placeholder="Nothing"
              value={text}
              onChange={(text, merge) => onChange({ ...wording, text }, merge)}
            />
          </Titled>
        </div>
      )}
    </section>
  );
}
