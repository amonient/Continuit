import { useMemo, useState } from "react";
import { marksOf, useAlerts } from "../alerts/alerts";
import { PartHeader } from "../components/BlockList";
import { ConditionField } from "../components/ConditionEditor";
import { AddButton, Titled, type Change } from "../components/fields";
import { Writing, WritingTools } from "../components/Writing";
import { useProject } from "../editor/editor";
import { newCase } from "../story/create";
import type { Wording, WordingCase } from "../story/model";
import { withNames } from "../story/text";

export function WordingFields({ wording, onChange }: { wording: Wording; onChange: Change<Wording> }) {
  const { id, cases = [], text = "" } = wording;
  const inBraces = useProject((p) => withNames(`{${id}}`, p.world));
  const alerts = useAlerts((s) => s.byId.get(id));
  const marks = useMemo(() => marksOf(alerts), [alerts]);
  /** What was last written in. */
  const [field, setField] = useState<HTMLInputElement | null>(null);
  return (
    <section
      aria-label="What it says"
      onFocus={({ target }) => {
        if (target.matches("[data-writing]")) setField(target as HTMLInputElement);
      }}
    >
      <p className="text-muted">
        Put <span className="select-text font-medium wrap-anywhere text-ink">{inBraces}</span> in a line, question or
        option, and these words take its place.
      </p>
      <div className="sticky -top-5 z-20 mb-1 flex min-h-11 items-center justify-between bg-white">
        <h3 className="text-lg font-semibold">What it says</h3>
        {field?.isConnected && <WritingTools field={field} inWording />}
      </div>
      {cases.length > 1 && <p className="text-muted">The first case that holds decides.</p>}
      <ol className="space-y-3" aria-label="Cases">
        {cases.map((one, index) => {
          const change: Change<WordingCase> = (next, merge) =>
            onChange({ ...wording, cases: cases.with(index, next) }, merge);
          return (
            <li key={one.id} className="border-t border-line pt-2.5">
              <PartHeader
                name={`Case ${index + 1}`}
                mark={marks.get(one.id)}
                index={index}
                list={cases}
                onChange={(cases) => onChange({ ...wording, cases })}
              />
              <div className="space-y-2">
                <ConditionField
                  label="If"
                  value={one.when}
                  onChange={(when, merge) => change({ ...one, when }, merge)}
                />
                <Titled title="It says">
                  <Writing
                    label="It says"
                    placeholder="Nothing"
                    value={one.text ?? ""}
                    onChange={(text, merge) => change({ ...one, text }, merge)}
                  />
                </Titled>
              </div>
            </li>
          );
        })}
      </ol>
      <AddButton onClick={() => onChange({ ...wording, cases: [...cases, newCase()] })}>
        {cases.length > 0 ? "Add another case" : "Add a case"}
      </AddButton>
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
    </section>
  );
}
