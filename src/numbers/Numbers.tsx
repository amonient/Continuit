import { useDeferredValue, useEffect, useState, type ReactNode } from "react";
import { Button } from "../components/fields";
import { editor, useProject } from "../editor/editor";
import { asFailure, storyNumbers } from "../platform";
import { speakerName } from "../script/script";
import type { Project } from "../story/model";
import { between, percent, playingTime, type Numbers, type Spread } from "./model";

const number = (count: number) => count.toLocaleString("en");
const many = (count: number, one: string) => `${number(count)} ${one}${count === 1 ? "" : "s"}`;
const range = ({ few, many }: Spread) =>
  few === many ? "For most players" : `Mostly ${number(few)} to ${number(many)}`;

/** How many rows a list has before the rest is asked for. */
const most = 8;
/** What fewer than one in this many players see is worth pointing out. */
const seldom = 10;
/** In milliseconds. Typing in a big story is not held up by counting. */
const pause = 400;

/** The way to the numbers, in the project settings. */
export function NumbersSection() {
  return (
    <section aria-label="Story in numbers" className="border-t border-line pt-4">
      <button
        type="button"
        className="flex min-h-10 w-full items-center justify-between gap-3 border-y border-line px-1 text-left font-medium text-story hover:bg-field"
        onClick={() => editor.select({ kind: "numbers" })}
      >
        Story in numbers
        <span className="font-normal text-muted">Playing time and endings</span>
      </button>
    </section>
  );
}

/** How long the story is, and where players end up in it. */
export function StoryNumbers() {
  const project = useDeferredValue(useProject((p) => p));
  const [found, setFound] = useState<{ numbers: Numbers; of: Project } | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let isStale = false;
    const count = async () => {
      try {
        const numbers = await storyNumbers(project);
        if (isStale) return;
        // An older question that came in late can stop this one.
        if (!numbers) timer = setTimeout(() => void count(), pause);
        if (!numbers) return;
        setFound({ numbers, of: project });
        setProblem("");
      } catch (error) {
        if (!isStale) setProblem(asFailure(error).message);
      }
    };
    let timer = setTimeout(() => void count(), found ? pause : 0);
    return () => {
      isStale = true;
      clearTimeout(timer);
    };
    // Only a change of the story asks for other numbers.
  }, [project]);

  return (
    <div className="space-y-5">
      <h2 className="text-xl font-semibold">Story in numbers</h2>
      {problem && (
        <p role="alert" className="text-broken">
          {problem}
        </p>
      )}
      {!found && !problem && <p className="text-muted">Counting…</p>}
      {found && <Found numbers={found.numbers} project={found.of} />}
    </div>
  );
}

function Found({ numbers, project }: { numbers: Numbers; project: Project }) {
  const { words, speakers, players, read, choices, scenes, endings, stuck, wandering, seen } = numbers;
  const nameOf = (id: string) => project.scenes[id]?.name || "Untitled";
  const open = (id: string) => () => editor.select({ kind: "scenes", id });
  const time = (of: keyof Spread) => playingTime(read[of], choices[of], project.settings.language);
  const all = seen.length;
  // Endings have a list of their own.
  const isEnding = new Set(endings.map((ending) => ending.scene));
  const rare = seen.filter(({ scene, players: some }) => some * seldom < players && !isEnding.has(scene));
  const spoken = speakers.reduce((sum, speaker) => sum + speaker.words, 0);

  return (
    <>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {players > 0 && (
          <Figure name="Playing time" value={time("middle")}>
            {time("few") === time("many") ? "For most players" : `Mostly ${between(time("few"), time("many"))}`}
          </Figure>
        )}
        <Figure name="Script" value={many(words, "word")}>
          In {many(all, "scene")}
        </Figure>
        {players > 0 && (
          <>
            <Figure name="One player reads" value={many(read.middle, "word")}>
              {range(read)}
            </Figure>
            <Figure name="One player decides" value={choices.middle === 0 ? "never" : many(choices.middle, "time")}>
              Comes through {scenes.middle === all ? "every scene" : `${number(scenes.middle)} of ${many(all, "scene")}`}
            </Figure>
          </>
        )}
      </dl>

      {players === 0 ? (
        <p>Choose a start scene in the project settings to see how long the story takes and where players end up.</p>
      ) : (
        <>
          <Section title="Where players end up">
            <Bars
              rows={[
                ...endings.map((ending) => ({
                  key: ending.scene,
                  name: nameOf(ending.scene),
                  onClick: open(ending.scene),
                  share: ending.players / players,
                  value: percent(ending.players, players),
                })),
                ...stuck.map((stop) => ({
                  key: `stuck:${stop.scene}`,
                  name: stop.scene ? `Stuck in ${nameOf(stop.scene)}` : "Stuck in free roam",
                  onClick: stop.scene ? open(stop.scene) : undefined,
                  share: stop.players / players,
                  value: percent(stop.players, players),
                })),
                ...(wandering > 0
                  ? [
                      {
                        key: "wandering",
                        name: "No ending, and nothing new to do",
                        share: wandering / players,
                        value: percent(wandering, players),
                      },
                    ]
                  : []),
              ]}
            />
            {endings.length === 0 && <p className="mt-2 text-muted">No scene ends the story yet.</p>}
            {stuck.length > 0 && (
              <Button className="mt-2" onClick={() => editor.select({ kind: "alerts" })}>
                See why in the alerts
              </Button>
            )}
          </Section>

          {rare.length > 0 && (
            <Section title="Scenes few players see">
              <Bars
                rows={rare.map((scene) => ({
                  key: scene.scene,
                  name: nameOf(scene.scene),
                  onClick: open(scene.scene),
                  share: scene.players / players,
                  value: scene.players === 0 ? "Nobody" : percent(scene.players, players),
                }))}
              />
            </Section>
          )}
        </>
      )}

      {speakers.length > 0 && (
        <Section title="Who says how much">
          <Bars
            rows={speakers.map(({ speaker, lines, words }) => ({
              key: JSON.stringify(speaker),
              name: speakerName(speaker, project),
              onClick: typeof speaker === "object" ? () => editor.select({ kind: "npcs", id: speaker.npc }) : undefined,
              share: spoken ? words / spoken : 0,
              value: `${many(words, "word")}, ${many(lines, "line")}`,
            }))}
          />
        </Section>
      )}

      {players > 0 && (
        <p className="border-t border-line pt-3 text-muted">
          Continuit lets {many(players, "made-up player")} play the story. They pick at random, and some are more
          curious than others. Real players have tastes, so take this as a rough guide.
        </p>
      )}
    </>
  );
}

function Figure({ name, value, children }: { name: string; value: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted">{name}</dt>
      <dd>
        <span className="block text-lg font-semibold first-letter:uppercase">{value}</span>
        <span className="text-muted">{children}</span>
      </dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-1 text-lg font-semibold">{title}</h3>
      {children}
    </section>
  );
}

interface Row {
  key: string;
  name: string;
  onClick?: () => void;
  /** From 0 to 1. */
  share: number;
  value: string;
}

function Bars({ rows }: { rows: Row[] }) {
  const [isWhole, setIsWhole] = useState(false);
  const shown = isWhole ? rows : rows.slice(0, most);
  return (
    <>
      <ul>
        {shown.map(({ key, name, onClick, share, value }) => (
          <li key={key} className="py-1.5">
            <div className="flex items-baseline justify-between gap-3">
              {onClick ? (
                <button type="button" className="min-w-0 truncate rounded-[3px] text-left text-story hover:underline" onClick={onClick}>
                  {name}
                </button>
              ) : (
                <span className="min-w-0 truncate">{name}</span>
              )}
              <span className="shrink-0 text-muted">{value}</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-field">
              <div className="h-full rounded-full bg-story" style={{ width: `${share * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
      {rows.length > shown.length && (
        <Button className="mt-1" onClick={() => setIsWhole(true)}>
          Show all {number(rows.length)}
        </Button>
      )}
    </>
  );
}
