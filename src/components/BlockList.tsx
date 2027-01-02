import { useEffect, useId, useRef, useState } from "react";
import { AlertIcon } from "../alerts/AlertIcon";
import type { Marks } from "../alerts/alerts";
import type { Severity } from "../alerts/model";
import { copy, useCopied } from "../editor/clipboard";
import { editor, useProject } from "../editor/editor";
import { anyOtherAnswer, optionName } from "../story/answers";
import { copyBlocks, copyTranslations } from "../story/copy";
import { arePercentages, share } from "../story/chance";
import { newBlock, newBranch, newOption, newOutcome, unsetId } from "../story/create";
import { limitOf } from "../story/limits";
import { canReturn, reachesEnd } from "../story/links";
import type { Block, ChanceBlock, CheckBlock, ChoiceBlock, DialogueBlock, Presence, VisitBlock } from "../story/model";
import { ConditionField, OptionalCondition } from "./ConditionEditor";
import { EffectList } from "./EffectList";
import {
  AddButton,
  Icon,
  IconButton,
  NumberInput,
  Select,
  TextInput,
  Titled,
  Toggle,
  type Change,
} from "./fields";
import { DestinationPicker, EntityPicker, SpeakerPicker } from "./references";
import { LineSound } from "./SoundFields";
import { Writing } from "./Writing";

const blockNames: Record<Block["type"], string> = {
  dialogue: "Dialogue",
  choice: "Choice",
  trigger: "Trigger",
  check: "Check",
  chance: "Chance",
  visit: "Visit",
};

const borders: Record<Severity, string> = {
  broken: "border-broken",
  warning: "border-warning",
};

/** Moves an item so that it ends up at an index of the shortened list. */
export function moved<T>(list: T[], from: number, to: number): T[] {
  return list.toSpliced(from, 1).toSpliced(to, 0, list[from]!);
}

interface Props {
  value: Block[];
  /** Which blocks, options, branches and outcomes have alerts. */
  marks: Marks;
  onChange: Change<Block[]>;
}

export function BlockList({ value, marks, onChange }: Props) {
  /** A block just added, which takes the focus. */
  const [added, setAdded] = useState<string | null>(null);
  const [dragged, setDragged] = useState<number | null>(null);
  /** The gap a dragged block would drop into. */
  const [gap, setGap] = useState<number | null>(null);

  function add(type: Block["type"]) {
    const block = newBlock(type);
    setAdded(block.id);
    onChange([...value, block]);
  }

  const copied = useCopied();
  function paste() {
    const blocks = copyBlocks([...copied]);
    setAdded(blocks[0]!.id);
    editor.together(() => {
      onChange([...value, ...blocks]);
      editor.edit((p) => copyTranslations(p, copied, blocks));
    });
  }

  function drop() {
    if (dragged !== null && gap !== null) {
      const to = gap > dragged ? gap - 1 : gap;
      if (to !== dragged) onChange(moved(value, dragged, to));
    }
    setDragged(null);
    setGap(null);
  }

  return (
    <div>
      <ol
        aria-label="Blocks"
        onDragOver={(event) => {
          if (dragged !== null) event.preventDefault();
        }}
        onDrop={(event) => {
          // Text can be dropped in a line.
          if (dragged === null) return;
          event.preventDefault();
          drop();
        }}
      >
        {value.map((block, index) => (
          <li
            key={block.id}
            aria-label={`${blockNames[block.type]}, block ${index + 1}`}
            className="relative pb-3"
            onDragOver={(event) => {
              if (dragged === null) return;
              const { top, height } = event.currentTarget.getBoundingClientRect();
              setGap(event.clientY < top + height / 2 ? index : index + 1);
            }}
          >
            {gap === index && <DropLine className="-top-2" />}
            {gap === value.length && index === value.length - 1 && (
              <DropLine className="bottom-1" />
            )}
            <BlockEditor
              block={block}
              marks={marks}
              takesFocus={block.id === added}
              // Only once, and not again when it comes back by redo.
              onFocused={() => setAdded(null)}
              isDragged={dragged === index}
              onDragStart={() => setDragged(index)}
              onDragEnd={() => {
                setDragged(null);
                setGap(null);
              }}
              onUp={index > 0 ? () => onChange(moved(value, index, index - 1)) : undefined}
              onDown={
                index < value.length - 1
                  ? () => onChange(moved(value, index, index + 1))
                  : undefined
              }
              onRemove={() => onChange(value.toSpliced(index, 1))}
              onChange={(next, merge) => onChange(value.with(index, next), merge)}
            />
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap" role="group" aria-label="Add a block">
        {(Object.keys(blockNames) as Block["type"][]).map((type) => (
          <AddButton key={type} aria-label={`Add ${blockNames[type].toLowerCase()}`} onClick={() => add(type)}>
            {blockNames[type]}
          </AddButton>
        ))}
      </div>
      {(copied.length > 0 || value.length > 1) && (
        <div className="flex flex-wrap" role="group" aria-label="Copy and paste">
          {value.length > 1 && (
            <AddButton icon="copy" title="Then open another scene and paste them there" onClick={() => copy(value)}>
              Copy all blocks
            </AddButton>
          )}
          {copied.length > 0 && (
            <AddButton onClick={paste}>
              Paste {copied.length === 1 ? blockNames[copied[0]!.type].toLowerCase() : `${copied.length} blocks`}
            </AddButton>
          )}
        </div>
      )}
    </div>
  );
}

function DropLine({ className }: { className: string }) {
  return <div className={`absolute inset-x-0 h-0.5 bg-story ${className}`} />;
}

interface BlockProps {
  block: Block;
  marks: Marks;
  takesFocus: boolean;
  onFocused: () => void;
  isDragged: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onUp?: () => void;
  onDown?: () => void;
  onRemove: () => void;
  onChange: Change<Block>;
}

function BlockEditor(props: BlockProps) {
  const { block, marks, takesFocus, onFocused, isDragged, onUp, onDown, onRemove, onChange } = props;
  const { onDragStart, onDragEnd } = props;
  const mark = marks.get(block.id);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!takesFocus) return;
    card.current?.scrollIntoView?.({ block: "nearest" });
    // What is said comes before who says it, which is above it.
    const find = (what: string) => card.current?.querySelector<HTMLElement>(what);
    (find("textarea") ?? find("[data-body] input"))?.focus();
    onFocused();
  }, [takesFocus]);

  return (
    <div
      ref={card}
      data-block={block.id}
      className={`rounded-[3px] border ${mark ? borders[mark] : "border-line"} ${isDragged ? "opacity-40" : ""}`}
    >
      <div className="flex items-center border-b border-line pr-1">
        <span
          draggable
          title="Drag to move"
          className="grid h-9 w-7 cursor-grab place-items-center text-control"
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", "");
            if (card.current) event.dataTransfer.setDragImage(card.current, 12, 12);
            onDragStart();
          }}
          onDragEnd={onDragEnd}
        >
          <Icon name="grip" />
        </span>
        <h4 className="flex flex-1 items-center gap-1.5 font-semibold">
          {blockNames[block.type]}
          {mark && <AlertIcon kind={mark} label="Has an alert" />}
        </h4>
        <IconButton icon="up" label="Move up" disabled={!onUp} onClick={onUp} />
        <IconButton icon="down" label="Move down" disabled={!onDown} onClick={onDown} />
        <IconButton icon="copy" label="Copy block" onClick={() => copy([block])} />
        <IconButton icon="delete" label="Delete block" onClick={onRemove} />
      </div>
      <div data-body className="space-y-2.5 p-2.5">
        <Body block={block} marks={marks} onChange={onChange} />
      </div>
    </div>
  );
}

interface BodyProps<T extends Block> {
  block: T;
  marks: Marks;
  onChange: Change<Block>;
}

function Body({ block, marks, onChange }: BodyProps<Block>) {
  switch (block.type) {
    case "dialogue":
      return <Dialogue block={block} onChange={onChange} />;
    case "choice":
      return <Choice block={block} marks={marks} onChange={onChange} />;
    case "trigger":
      return (
        <>
          <EffectList
            value={block.effects}
            onChange={(effects, merge) => onChange({ ...block, effects }, merge)}
          />
          <OptionalCondition
            label="Only if"
            add="Add a condition for this trigger"
            value={block.when}
            onChange={(when, merge) => onChange({ ...block, when }, merge)}
          />
        </>
      );
    case "check":
      return <Check block={block} marks={marks} onChange={onChange} />;
    case "chance":
      return <Chance block={block} marks={marks} onChange={onChange} />;
    case "visit":
      return <Visit block={block} onChange={onChange} />;
  }
}

const linePresence: ["scene" | Presence, string][] = [
  ["scene", "As the scene says"],
  ["here", "In person"],
  ["remote", "From elsewhere"],
  ["flashback", "Flashback"],
];

function Dialogue({ block, onChange }: { block: DialogueBlock; onChange: Change<Block> }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <SpeakerPicker
          value={block.speaker}
          onChange={(speaker, merge) => onChange({ ...block, speaker }, merge)}
        />
        <TextInput
          label="Emotion"
          placeholder="Emotion"
          value={block.emotion ?? ""}
          onChange={(emotion, merge) => onChange({ ...block, emotion }, merge)}
        />
      </div>
      <Writing
        label="Line"
        placeholder="What is said"
        value={block.text}
        onChange={(text, merge) => onChange({ ...block, text }, merge)}
      />
      {typeof block.speaker === "object" && (
        <Titled title="How they take part">
          <Select
            label="How they take part"
            value={block.presence ?? "scene"}
            options={linePresence}
            onChange={(presence) =>
              onChange({ ...block, presence: presence === "scene" ? undefined : presence })
            }
          />
        </Titled>
      )}
      <OptionalCondition
        label="Only if"
        add="Add a condition for this line"
        value={block.when}
        onChange={(when, merge) => onChange({ ...block, when }, merge)}
      />
      <LineSound block={block} onChange={onChange} />
    </>
  );
}

function Choice({ block, marks, onChange }: BodyProps<ChoiceBlock>) {
  const { options, typed = false } = block;
  return (
    <>
      <Writing
        label="Prompt"
        placeholder="What the player is asked (optional)"
        value={block.prompt ?? ""}
        onChange={(prompt, merge) => onChange({ ...block, prompt }, merge)}
      />
      <Toggle checked={typed} onChange={(is) => onChange(withTyping(block, is))}>
        The player types the answer
      </Toggle>
      {typed && (
        <p className="text-muted">
          Players do not see the answers. Put commas between those that mean the same. Capitals and punctuation do not
          matter.
        </p>
      )}
      {typed && (
        <Titled title="Remember what they type as">
          <EntityPicker
            kind="answers"
            label="Remember what they type as"
            value={block.keep}
            none={{ name: "Do not remember it", onPick: () => onChange({ ...block, keep: undefined }) }}
            onChange={(keep, merge) => onChange(asOpen({ ...block, keep }), merge)}
          />
        </Titled>
      )}
      <ol className="space-y-3" aria-label="Options">
        {options.map((option, index) => {
          const name = option.anyOther ? (options.length > 1 ? anyOtherAnswer : "Any answer") : `${typed ? "Answer" : "Option"} ${index + 1}`;
          const change: Change<typeof option> = (next, merge) =>
            onChange({ ...block, options: options.with(index, next) }, merge);
          return (
            <li key={option.id} className="border-t border-line pt-2.5">
              <PartHeader
                name={name}
                mark={marks.get(option.id)}
                index={index}
                list={options}
                onChange={(options) => onChange(withOptions(block, options))}
              />
              <div className="space-y-2">
                {!option.anyOther && (
                  <Writing
                    oneLine
                    label={name}
                    placeholder={typed ? "Such as: lantern, a lantern" : "What the player can pick"}
                    value={option.text}
                    onChange={(text, merge) => change({ ...option, text }, merge)}
                  />
                )}
                <LeadsTo>
                  <DestinationPicker
                    label="Leads to"
                    value={option.to}
                    onChange={(to, merge) => change({ ...option, to }, merge)}
                  />
                </LeadsTo>
                <OptionalCondition
                  label={typed ? "Only accepted if" : "Only offered if"}
                  add="Add a condition"
                  value={option.when}
                  onChange={(when, merge) => change({ ...option, when }, merge)}
                />
                <Toggle checked={option.once ?? false} onChange={(once) => change({ ...option, once: once || undefined })}>
                  {typed ? "Only accepted once" : "Goes away once picked"}
                </Toggle>
                {option.effects?.length ? <p className="mb-1 font-medium">{typed ? "When answered" : "When picked"}</p> : null}
                <EffectList
                  value={option.effects ?? []}
                  onChange={(effects, merge) => change({ ...option, effects }, merge)}
                />
              </div>
            </li>
          );
        })}
      </ol>
      <AddButton onClick={() => onChange({ ...block, options: [...options, newOption()] })}>
        {typed ? "Add answer" : "Add option"}
      </AddButton>
      {typed && !options.some((o) => o.anyOther) && (
        <div>
          <AddButton onClick={() => onChange({ ...block, options: [...options, { ...newOption(), anyOther: true }] })}>
            {options.length > 0 ? "Say what any other answer does" : "Take any answer"}
          </AddButton>
          {options.length > 0 && <p className="text-muted">Until then, the player is asked again.</p>}
        </div>
      )}
      <TimeLimit block={block} onChange={onChange} />
    </>
  );
}

/** Options become answers, or the other way around. An empty last one is for all other answers. */
function withTyping(block: ChoiceBlock, typed: boolean): ChoiceBlock {
  const { options } = block;
  if (!typed) return { ...block, typed: undefined, keep: undefined, options: options.map(({ anyOther: _, ...option }) => option) };
  const isSpare = (index: number) => index > 0 && index === options.length - 1 && !options[index]!.text.trim();
  return { ...block, typed, options: options.map((o, index) => (isSpare(index) ? { ...o, text: "", anyOther: true } : o)) };
}

/**
 * A question that only has answers without words, such as a new one for a name, takes any answer. Not
 * when those lead to different places, as the author then has to choose between them.
 */
function asOpen(block: ChoiceBlock): ChoiceBlock {
  const { options } = block;
  if (options.some((o) => !o.anyOther && (o.text.trim() || o.when || o.effects?.length))) return block;
  const any: ChoiceBlock["options"][number] = options.find((o) => o.anyOther) ?? options.at(-1) ?? newOption();
  const ways = new Map(options.flatMap(({ to }) => (to ? [[JSON.stringify(to), to]] : [])));
  if (ways.size > 1) return block;
  const [way = "continue"] = ways.values();
  return withOptions(block, [{ ...any, text: "", anyOther: true, to: way }]);
}

/** What time picks has to be chosen again when that option is removed. */
function withOptions(block: ChoiceBlock, options: ChoiceBlock["options"]): ChoiceBlock {
  const { timeLimit } = block;
  if (!timeLimit || options.some((o) => o.id === timeLimit.option)) return { ...block, options };
  return { ...block, options, timeLimit: { ...timeLimit, option: unsetId("options") } };
}

function TimeLimit({ block, onChange }: { block: ChoiceBlock; onChange: Change<Block> }) {
  const world = useProject((p) => p.world);
  const { options, timeLimit } = block;
  if (!timeLimit) {
    if (options.length === 0) return null;
    return (
      // The last option is often the one that says or does nothing.
      <AddButton onClick={() => onChange({ ...block, timeLimit: { seconds: 10, option: options.at(-1)!.id } })}>
        Add a time limit
      </AddButton>
    );
  }
  const isChosen = options.some((o) => o.id === timeLimit.option);
  const names = options.map((option, index): [string, string] => [
    option.id,
    `${index + 1}. ${optionName(option, world)}`,
  ]);
  return (
    <fieldset className="space-y-2 border-t border-line pt-2.5">
      <legend className="sr-only">Time limit</legend>
      <div className="flex items-center gap-2">
        <p className="flex-1 font-medium">Time limit</p>
        <NumberInput
          label="Seconds"
          className="w-20"
          min={1}
          value={timeLimit.seconds}
          onChange={(seconds, merge) => onChange({ ...block, timeLimit: { ...timeLimit, seconds } }, merge)}
        />
        <span>{timeLimit.seconds === 1 ? "second" : "seconds"}</span>
        <IconButton
          icon="remove"
          label="Remove time limit"
          onClick={() => onChange({ ...block, timeLimit: undefined })}
        />
      </div>
      <Titled title="When time is up, pick">
        <Select
          label="When time is up, pick"
          value={isChosen ? timeLimit.option : unsetId("options")}
          unfinished={!isChosen}
          options={isChosen ? names : [[unsetId("options"), "Choose an option"], ...names]}
          onChange={(option) => onChange({ ...block, timeLimit: { ...timeLimit, option } })}
        />
      </Titled>
      {(limitOf(block)?.option.when || limitOf(block)?.option.once) && (
        <p className="text-muted">When that option is not offered, the player has all the time they want.</p>
      )}
    </fieldset>
  );
}

function Check({ block, marks, onChange }: BodyProps<CheckBlock>) {
  const { branches } = block;
  return (
    <>
      <p className="text-muted">The first branch that holds decides where play goes.</p>
      <ol className="space-y-3" aria-label="Branches">
        {branches.map((branch, index) => {
          const change: Change<typeof branch> = (next, merge) =>
            onChange({ ...block, branches: branches.with(index, next) }, merge);
          return (
            <li key={branch.id} className="border-t border-line pt-2.5">
              <PartHeader
                name={`Branch ${index + 1}`}
                mark={marks.get(branch.id)}
                index={index}
                list={branches}
                onChange={(branches) => onChange({ ...block, branches })}
              />
              <div className="space-y-2">
                <ConditionField
                  label="If"
                  value={branch.when}
                  onChange={(when, merge) => change({ ...branch, when }, merge)}
                />
                <LeadsTo>
                  <DestinationPicker
                    label="Leads to"
                    value={branch.to}
                    onChange={(to, merge) => change({ ...branch, to }, merge)}
                  />
                </LeadsTo>
              </div>
            </li>
          );
        })}
      </ol>
      <AddButton onClick={() => onChange({ ...block, branches: [...branches, newBranch()] })}>
        Add branch
      </AddButton>
      <div className="border-t border-line pt-2.5">
        <Titled title="Otherwise">
          <DestinationPicker
            label="Otherwise"
            value={block.otherwise}
            onChange={(otherwise, merge) => onChange({ ...block, otherwise }, merge)}
          />
        </Titled>
      </div>
    </>
  );
}

function Chance({ block, marks, onChange }: BodyProps<ChanceBlock>) {
  const { outcomes } = block;
  const areParts = !arePercentages(outcomes);
  return (
    <>
      <p className="text-muted">One of these comes up by itself. The player does not choose.</p>
      <ol className="space-y-3" aria-label="Outcomes">
        {outcomes.map((outcome, index) => {
          const change: Change<typeof outcome> = (next, merge) =>
            onChange({ ...block, outcomes: outcomes.with(index, next) }, merge);
          return (
            <li key={outcome.id} className="border-t border-line pt-2.5">
              <PartHeader
                name={`Outcome ${index + 1}`}
                mark={marks.get(outcome.id)}
                index={index}
                list={outcomes}
                onChange={(outcomes) => onChange({ ...block, outcomes })}
              />
              <div className="space-y-2">
                <label className="flex items-center gap-2">
                  <span className="text-muted">Chance</span>
                  <NumberInput
                    label="Chance"
                    className="w-20"
                    min={1}
                    value={outcome.weight}
                    onChange={(weight, merge) => change({ ...outcome, weight }, merge)}
                  />
                  {/* Any numbers will do, so what they come to is next to them. */}
                  <span>{areParts ? `= ${share(outcome, outcomes)}` : "%"}</span>
                </label>
                <LeadsTo>
                  <DestinationPicker
                    label="Leads to"
                    value={outcome.to}
                    onChange={(to, merge) => change({ ...outcome, to }, merge)}
                  />
                </LeadsTo>
                {outcome.effects?.length ? <p className="mb-1 font-medium">When it comes up</p> : null}
                <EffectList
                  value={outcome.effects ?? []}
                  onChange={(effects, merge) => change({ ...outcome, effects }, merge)}
                />
              </div>
            </li>
          );
        })}
      </ol>
      <AddButton onClick={() => onChange({ ...block, outcomes: [...outcomes, newOutcome(outcomes.at(-1)?.weight)] })}>
        Add outcome
      </AddButton>
      <OptionalCondition
        label="Only if"
        add="Add a condition for this chance"
        value={block.when}
        onChange={(when, merge) => onChange({ ...block, when }, merge)}
      />
    </>
  );
}

function Visit({ block, onChange }: { block: VisitBlock; onChange: Change<Block> }) {
  const merge = useId();
  const visited = useProject((p) => (block.scene ? p.scenes[block.scene] : undefined));
  const returns = useProject((p) => !block.scene || canReturn(p, block.scene));
  const makeReturn = (id: string, merge?: string) =>
    editor.edit(
      (project) => {
        const scene = project.scenes[id];
        if (scene) scene.next = "return";
      },
      { merge },
    );
  return (
    <>
      <p className="text-muted">Plays another scene, then comes back here.</p>
      <EntityPicker
        kind="scenes"
        label="Scene to visit"
        value={block.scene ?? "scn_unset"}
        onChange={(scene, key = merge) => {
          // One that is not finished yet was most likely made for this.
          const { project } = editor.state;
          const chosen = project?.scenes[scene];
          const isNew = chosen && (chosen.next ?? "unset") === "unset" && reachesEnd(chosen.blocks) && !canReturn(project!, scene);
          onChange({ ...block, scene }, key);
          // Last, as the change above puts back the rest of this scene, which can be the one it visits.
          if (isNew) makeReturn(scene, key);
        }}
      />
      {visited && !returns && (
        <div>
          <p>
            “{visited.name || "Untitled"}” never returns from a visit, so this scene does not go on after it.
          </p>
          {/* Returning comes to the same as free roam when nothing visits it. */}
          {(visited.next === undefined || visited.next === "unset" || visited.next === "leave") && (
            <AddButton icon="undo" onClick={() => makeReturn(block.scene!)}>
              Make it return
            </AddButton>
          )}
        </div>
      )}
      <OptionalCondition
        label="Only if"
        add="Add a condition for this visit"
        value={block.when}
        onChange={(when, merge) => onChange({ ...block, when }, merge)}
      />
    </>
  );
}

function LeadsTo({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2">
      <span className="text-muted">Leads to</span>
      {children}
    </div>
  );
}

interface PartHeaderProps<T> {
  name: string;
  mark?: Severity;
  index: number;
  list: T[];
  onChange: (list: T[]) => void;
}

/** The title of an option, branch or outcome, with ways to move and remove it. */
export function PartHeader<T>({ name, mark, index, list, onChange }: PartHeaderProps<T>) {
  return (
    <div className="mb-1 flex items-center">
      <span className="flex flex-1 items-center gap-1.5 font-medium">
        {name}
        {mark && <AlertIcon kind={mark} label="Has an alert" />}
      </span>
      <IconButton
        icon="up"
        label={`Move ${name.toLowerCase()} up`}
        disabled={index === 0}
        onClick={() => onChange(moved(list, index, index - 1))}
      />
      <IconButton
        icon="down"
        label={`Move ${name.toLowerCase()} down`}
        disabled={index === list.length - 1}
        onClick={() => onChange(moved(list, index, index + 1))}
      />
      <IconButton
        icon="remove"
        label={`Remove ${name.toLowerCase()}`}
        onClick={() => onChange(list.toSpliced(index, 1))}
      />
    </div>
  );
}
