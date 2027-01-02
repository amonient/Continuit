import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertIcon } from "../alerts/AlertIcon";
import { tints } from "../alerts/AlertList";
import { explain, outcomeName } from "../alerts/words";
import { box, Button, IconButton, PrimaryButton } from "../components/fields";
import { Picker } from "../components/Picker";
import { useOptions } from "../components/references";
import { Said } from "../components/Writing";
import { editor, useProject } from "../editor/editor";
import { answered, anyOtherAnswer } from "../story/answers";
import { roll } from "../story/chance";
import { describe, describeEffect } from "../story/describe";
import { inSeconds, limitOf } from "../story/limits";
import type { Block, ChoiceBlock, DialogueBlock, Project } from "../story/model";
import { filling, plain, playerName, wordsOf, type Fill } from "../story/text";
import type { Fact, Now, PlayEvent, SpeakerProblem, Values } from "./model";
import {
  act,
  dismissAlert,
  playAgain,
  playToTheEnd,
  sceneNow,
  stepBack,
  tryAgain,
  useSimulator,
} from "./simulator";
import { sayFact, saySpeakerProblem, sayStuck } from "./words";

/** Plays the story, with everything that happens on the way. */
export function SimulatorPane() {
  const played = useSimulator((s) => s.played);
  const moves = useSimulator((s) => s.playthrough?.moves.length ?? 0);
  const isUnavailable = useSimulator((s) => s.isUnavailable);
  const pane = useRef<HTMLDivElement>(null);
  // Also when the pane has just opened.
  const isActing = useRef(true);

  useEffect(() => {
    const element = pane.current;
    if (!element) return;
    // What comes next is at the bottom, and ready for the next key press.
    element.scrollTop = element.scrollHeight;
    if (!played) return;
    if (isActing.current) element.querySelector<HTMLElement>("[data-act]")?.focus();
    isActing.current = false;
  }, [played]);

  return (
    <aside
      aria-label="Simulator"
      className="flex min-h-0 flex-col border-l border-line bg-paper"
      onClickCapture={() => (isActing.current = true)}
    >
      <Header />
      <div ref={pane} className="min-h-0 flex-1 overflow-y-auto px-[18px] py-4">
        {isUnavailable && (
          <div role="alert" className="space-y-3">
            <p>This could not be played. Continuit tries again when you change the story.</p>
            <Button onClick={tryAgain}>Try again</Button>
          </div>
        )}
        {played && !isUnavailable && (
          <>
            <Events events={played.events} leftOut={played.eventsLeftOut} now={played.now} />
            {played.moves < moves && (
              <p className="mt-4 rounded-[3px] bg-field px-2.5 py-2">
                The story has changed, so this playthrough can only be followed up to here.
              </p>
            )}
            <div className="mt-4">
              {/* Nothing that was typed stays for what comes next. */}
              <NowPart key={played.moves} now={played.now} />
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

function Header() {
  const scene = useSimulator(sceneNow);
  const name = useProject((p) => (scene ? p.scenes[scene]?.name || "Untitled" : "Free roam"));
  const canEdit = useProject((p) => scene !== null && scene in p.scenes);
  const canStepBack = useSimulator((s) => (s.playthrough?.moves.length ?? 0) > 0);
  const scenes = useOptions("scenes");
  return (
    <div className="border-b border-line px-[18px] py-3">
      <div className="flex min-h-8 items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-xl font-semibold" title={name}>
          {name}
        </h2>
        {canEdit && (
          <Button onClick={() => editor.select({ kind: "scenes", id: scene! })}>Edit scene</Button>
        )}
      </div>
      <div className="mt-2 flex items-center gap-2">
        <IconButton icon="undo" label="Step back" disabled={!canStepBack} onClick={stepBack} />
        <Button title="Play from where this began, with the state you set up" onClick={playAgain}>
          Start again
        </Button>
        <div className="min-w-0 flex-1" title="Goes to any scene, with the state as it is now">
          <Picker
            label="Jump to a scene"
            value=""
            otherwise="Jump to…"
            unfinished={false}
            options={scenes}
            onChange={(id) => act({ type: "jump", scene: id })}
          />
        </div>
      </div>
      <LoadedFrom />
    </div>
  );
}

/** The alert that this playthrough shows. */
function LoadedFrom() {
  const loaded = useSimulator((s) => s.loaded);
  const isThere = useSimulator((s) => s.playthrough?.moves.length === s.loaded?.moves.length);
  const text = useProject((p) => loaded && explain(loaded.alert, p));
  if (!loaded) return null;
  const { alert, rest } = loaded;
  const tint = tints[alert.severity];
  return (
    <div role="note" aria-label="Loaded from an alert" className={`mt-3 flex gap-2 rounded-[3px] border py-2 pl-2.5 ${tint}`}>
      <AlertIcon kind={alert.severity} className="mt-[3px] size-4" />
      <div className="min-w-0 flex-1">
        <p className="select-text wrap-anywhere">{text}</p>
        {isThere && rest.length > 0 && (
          <button
            type="button"
            className="-ml-1.5 rounded-[3px] px-1.5 font-medium text-story hover:bg-paper"
            onClick={playToTheEnd}
          >
            Play on to where it gets stuck
          </button>
        )}
      </div>
      <IconButton icon="remove" label="Forget the alert" className="-my-1" onClick={dismissAlert} />
    </div>
  );
}

// ---- What happened ----

interface EventsProps {
  events: PlayEvent[];
  leftOut: number;
  now: Now;
}

function Events({ events, leftOut, now }: EventsProps) {
  const project = useProject((p) => p);
  // What is wrong with the last line can change by hand.
  const last = events.findLastIndex((event) => event.type === "line");
  return (
    <ol aria-label="What happened" className="space-y-2.5 select-text">
      {leftOut > 0 && (
        <li className="text-muted">
          {leftOut.toLocaleString()} earlier {leftOut === 1 ? "step is" : "steps are"} not shown.
        </li>
      )}
      {events.map((event, index) => (
        <EventRow
          // The list only grows at its end, so places are steady enough.
          key={leftOut + index}
          event={event}
          problem={
            event.type !== "line"
              ? null
              : now.type === "line" && index === last
                ? now.problem
                : event.problem
          }
          project={project}
        />
      ))}
    </ol>
  );
}

interface EventRowProps {
  event: PlayEvent;
  problem: SpeakerProblem | null;
  project: Project;
}

function EventRow({ event, problem, project }: EventRowProps) {
  switch (event.type) {
    case "scene":
    case "back": {
      const scene = project.scenes[event.scene];
      const area = project.world.areas.find((a) => a.id === scene?.area)?.name;
      return (
        <li className="border-t border-line pt-2.5 first:border-0 first:pt-0">
          <span className="font-semibold">
            {event.type === "back" && "Back in "}
            {scene?.name || "Untitled"}
          </span>
          {area && <span className="text-muted"> · {area}</span>}
        </li>
      );
    }
    case "roaming":
      return <li className="border-t border-line pt-2.5 font-semibold">Free roam</li>;
    case "line": {
      const line = blockOf(project, event) as DialogueBlock | undefined;
      const area = project.world.areas.find((a) => a.id === project.scenes[event.scene]?.area)?.name;
      return line ? (
        <Line line={line} values={event.values} problem={problem} areaName={area} project={project} />
      ) : null;
    }
    case "picked": {
      const choice = blockOf(project, event) as ChoiceBlock | undefined;
      const option = choice?.options.find((o) => o.id === event.option);
      return (
        <li>
          {choice?.prompt && (
            <p className="mb-1 whitespace-pre-wrap wrap-anywhere">
              <Spoken text={choice.prompt} values={event.values} project={project} />
            </p>
          )}
          <p className="ml-6 rounded-[3px] bg-field px-2.5 py-1.5 font-medium wrap-anywhere">
            {event.typed !== undefined ? (
              `“${event.typed}”`
            ) : option?.anyOther ? (
              anyOtherAnswer
            ) : option?.text ? (
              <Spoken text={option.text} values={event.values} project={project} />
            ) : (
              "Untitled option"
            )}
          </p>
        </li>
      );
    }
    case "checked": {
      const check = blockOf(project, event);
      const branch =
        check?.type === "check" ? check.branches.find((b) => b.id === event.branch) : undefined;
      return (
        <Note>{branch ? `Checked: ${describe(branch.when, project)}` : "Checked: otherwise"}</Note>
      );
    }
    case "chanced": {
      const chance = blockOf(project, event);
      if (chance?.type !== "chance") return null;
      const outcome = chance.outcomes.find((o) => o.id === event.outcome);
      return <Note>By chance: {outcome ? outcomeName(outcome, chance.outcomes).toLowerCase() : "an outcome"}</Note>;
    }
    case "changed":
      return <Facts facts={event.facts} project={project} />;
    case "set":
      return <Facts by="You set" facts={event.facts} project={project} />;
    case "jumped":
      return <Note>You jumped to another scene</Note>;
  }
}

const fillFor = (values: Values | undefined, project: Project): Fill =>
  filling(values, playerName(project.settings), project.world.answers);

/** A text with what it shows at some point in the story. */
function Spoken({ text, values, project }: { text: string; values: Values | undefined; project: Project }) {
  return <Said text={text} fill={fillFor(values, project)} words={wordsOf(project.world.wordings, values)} />;
}

function blockOf(project: Project, at: { scene: string; block: string }): Block | undefined {
  return project.scenes[at.scene]?.blocks.find((block) => block.id === at.block);
}

interface LineProps {
  line: DialogueBlock;
  values: Values | undefined;
  problem: SpeakerProblem | null;
  areaName: string | undefined;
  project: Project;
}

function Line({ line, values, problem, areaName, project }: LineProps) {
  const { speaker, emotion, text } = line;
  const name =
    typeof speaker === "object"
      ? project.world.npcs.find((npc) => npc.id === speaker.npc)?.name || "Someone"
      : speaker === "player"
        ? "Player"
        : null;
  return (
    <li>
      {name && (
        <p>
          <span className="font-semibold text-story">{name}</span>
          {emotion && <span className="text-muted"> · {emotion}</span>}
        </p>
      )}
      <p className={`whitespace-pre-wrap wrap-anywhere ${text ? "" : "text-muted"}`}>
        {text ? <Spoken text={text} values={values} project={project} /> : "Nothing written yet"}
      </p>
      {problem && (
        <p className="mt-1 flex gap-1.5 text-broken">
          <AlertIcon kind="broken" label="Broken" className="mt-[3px] size-4" />
          {saySpeakerProblem(problem, name ?? "Someone", areaName)}
        </p>
      )}
    </li>
  );
}

const mostFacts = 6;

function Facts({ facts, by, project }: { facts: Fact[]; by?: string; project: Project }) {
  const shown = facts.slice(0, mostFacts).map((fact) => sayFact(fact, project));
  if (facts.length > mostFacts) shown.push(`${facts.length - mostFacts} more`);
  return (
    <Note>
      {by && `${by} `}
      {shown.join(" · ")}
    </Note>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <li className="border-l-2 border-line pl-2.5 text-[15px] wrap-anywhere text-muted">
      {children}
    </li>
  );
}

// ---- What comes next ----

function NowPart({ now }: { now: Now }) {
  const project = useProject((p) => p);
  const stuck = sayStuck(now, project);
  switch (now.type) {
    case "line":
      return (
        <div className="flex flex-wrap gap-2">
          <PrimaryButton data-act onClick={() => act({ type: "continue" })}>
            Continue
          </PrimaryButton>
          <Button title="Reads on to the next choice" onClick={() => act({ type: "skip" })}>
            Skip ahead
          </Button>
        </div>
      );
    case "choice":
    case "noOption":
      return (
        <>
          <Options now={now} project={project} />
          {stuck && <Stuck {...stuck} />}
        </>
      );
    case "chance":
      return <Outcomes now={now} project={project} />;
    case "roaming":
      return <OpenScenes ids={now.scenes} project={project} />;
    case "ended":
      return (
        <div className="rounded-[3px] bg-navy px-3 py-2.5 text-white">
          <p className="font-semibold">The end</p>
          <p>The story ends with “{project.scenes[now.scene]?.name || "Untitled"}”.</p>
        </div>
      );
    default:
      return stuck && <Stuck {...stuck} />;
  }
}

function Stuck({ what, help }: { what: string; help: string }) {
  return (
    <div role="alert" className="flex gap-2 rounded-[3px] border border-broken/40 bg-broken-tint px-2.5 py-2">
      <AlertIcon kind="broken" className="mt-[3px] size-4" />
      <div>
        <p className="font-medium">{what}</p>
        <p>{help}</p>
      </div>
    </div>
  );
}

const big =
  "block w-full rounded-[3px] border border-control bg-paper px-3 py-2 text-left wrap-anywhere " +
  "hover:border-mark hover:bg-field disabled:border-line disabled:bg-paper disabled:text-muted";

function Options({ now, project }: { now: Now & { type: "choice" | "noOption" }; project: Project }) {
  const block = blockOf(project, now);
  if (block?.type !== "choice") return null;
  const open = now.type === "choice" ? now.options : [];
  const limit = limitOf(block, open);
  return (
    <div className="mb-3">
      {block.prompt && (
        <p className="mb-2 whitespace-pre-wrap wrap-anywhere">
          <Spoken text={block.prompt} values={now.values} project={project} />
        </p>
      )}
      {block.typed && open.length > 0 && <Answer block={block} open={open} values={now.values} project={project} />}
      <ul aria-label="Options" className="space-y-1.5">
        {block.options.map((option) => {
          const isOpen = open.includes(option.id);
          const isGone = now.gone?.includes(option.id);
          return (
            <li key={option.id}>
              <button
                type="button"
                className={big}
                disabled={!isOpen}
                data-act={isOpen || undefined}
                onClick={() => act({ type: "pick", option: option.id })}
              >
                <span className="font-medium">
                  {option.anyOther ? (
                    anyOtherAnswer
                  ) : option.text ? (
                    <Spoken text={option.text} values={now.values} project={project} />
                  ) : (
                    "Untitled option"
                  )}
                </span>
                {limit?.option === option && (
                  <span className="block text-[15px] text-muted">
                    Picked by itself after {inSeconds(limit.seconds)}
                  </span>
                )}
                {isGone && <span className="block text-[15px]">Went away when it was picked</span>}
                {!isOpen && !isGone && option.when && (
                  <span className="block text-[15px]">Needs: {describe(option.when, project)}</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

interface AnswerProps {
  block: ChoiceBlock;
  open: string[];
  values: Values | undefined;
  project: Project;
}

/** Answers as a player does, who does not see what there is to pick from. */
function Answer({ block, open, values, project }: AnswerProps) {
  const [typed, setTyped] = useState("");
  const [isWrong, setIsWrong] = useState(false);
  return (
    <form
      className="mb-3"
      onSubmit={(event) => {
        event.preventDefault();
        const words = wordsOf(project.world.wordings, values);
        const option = answered(block, open, typed, ({ text }) => plain(text, fillFor(values, project), words));
        if (option) act({ type: "pick", option: option.id, typed: typed.trim() });
        else setIsWrong(typed.trim() !== "");
      }}
    >
      <div className="flex gap-2">
        <input
          data-act
          type="text"
          dir="auto"
          aria-label="Your answer"
          placeholder="Type an answer"
          autoComplete="off"
          className={`${box} h-9 flex-1`}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setIsWrong(false);
          }}
        />
        <PrimaryButton type="submit">Answer</PrimaryButton>
      </div>
      <p role="status" className={isWrong ? "mt-1.5" : ""}>
        {isWrong && "Not one of the answers, so the player is asked again."}
      </p>
      <p className="mt-3 text-muted">Or pick what they answer. Players do not see these:</p>
    </form>
  );
}

/** Players get whatever comes up. An author can also see to it that something does. */
function Outcomes({ now, project }: { now: Now & { type: "chance" }; project: Project }) {
  const block = blockOf(project, now);
  if (block?.type !== "chance") return null;
  const { outcomes } = block;
  const take = (outcome: string) => act({ type: "chance", outcome });
  return (
    <>
      <PrimaryButton data-act title="Leaves it to chance, as in the game" onClick={() => take(roll(outcomes)!.id)}>
        Roll
      </PrimaryButton>
      <p className="mt-3 mb-1.5 text-muted">Or see what happens with:</p>
      <ul aria-label="Outcomes" className="space-y-1.5">
        {outcomes.map((outcome) => {
          const { id, effects = [], to } = outcome;
          const then = effects.map((effect) => describeEffect(effect, project));
          if (typeof to === "object") then.push(`on to “${project.scenes[to.scene]?.name || "Untitled"}”`);
          return (
            <li key={id}>
              <button type="button" className={big} onClick={() => take(id)}>
                <span className="font-medium">{outcomeName(outcome, outcomes)}</span>
                {then.length > 0 && <span className="block text-[15px] text-muted">{then.join(", ")}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

const mostScenes = 50;
const fewScenes = 10;

function OpenScenes({ ids, project }: { ids: string[]; project: Project }) {
  const [wanted, setWanted] = useState("");
  const name = (id: string) => project.scenes[id]?.name || "Untitled";
  const found = ids
    .filter((id) => name(id).toLowerCase().includes(wanted.trim().toLowerCase()))
    .sort((a, b) => name(a).localeCompare(name(b), undefined, { numeric: true }));
  return (
    <>
      <p className="mb-2 text-muted">
        {ids.length === 1 ? "One scene is open." : `${ids.length.toLocaleString()} scenes are open.`}
      </p>
      {ids.length > fewScenes && (
        <input
          type="search"
          aria-label="Search the open scenes"
          placeholder="Search"
          className="mb-1.5 h-9 w-full rounded-[3px] bg-field px-2.5 hover:bg-field-hover focus:bg-paper focus:outline-2 focus:-outline-offset-2 focus:outline-mark placeholder:text-muted"
          value={wanted}
          onChange={(event) => setWanted(event.target.value)}
        />
      )}
      <ul aria-label="Open scenes" className="space-y-1.5">
        {found.slice(0, mostScenes).map((id) => {
          const quest = project.world.quests.find((q) => q.id === project.scenes[id]?.quest)?.name;
          return (
            <li key={id}>
              <button
                type="button"
                className={big}
                data-act
                onClick={() => act({ type: "enter", scene: id })}
              >
                <span className="font-medium">{name(id)}</span>
                {quest && <span className="block text-[15px] text-quest">{quest}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {found.length > mostScenes && <p className="mt-1.5 text-muted">Search to see more.</p>}
      {found.length === 0 && <p className="text-muted">Nothing found.</p>}
    </>
  );
}
