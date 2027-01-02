import { useState } from "react";
import { editor, useEditor, useProject, selectionOf } from "../editor/editor";
import { playAlert } from "../simulator/simulator";
import type { Project } from "../story/model";
import { AlertIcon } from "./AlertIcon";
import { hideWay, keyOf, showWay, useAlerts, type Way } from "./alerts";
import type { Alert, Found, Spot } from "./model";
import { explain, explainAfter, explainStep, placeName, stillThere } from "./words";

/** The alerts about one scene, or one thing in the world. */
export function AlertsHere({ id }: { id: string }) {
  const alerts = useAlerts((s) => s.byId.get(id));
  const isUnproven = useAlerts((s) => s.unproven.has(id));
  if (!alerts && !isUnproven) return null;
  return (
    <section aria-label="Alerts" className="space-y-2">
      {alerts?.map((alert) => (
        <AlertCard key={keyOf(alert)} alert={alert} />
      ))}
      {isUnproven && (
        <p className="flex gap-2 rounded-[3px] border border-line px-2.5 py-2 text-muted">
          <AlertIcon kind="unproven" className="mt-[3px] size-4" />
          Not proven. There are too many routes to try them all, so part of this may never be
          reached, or a speaker may not be there.
        </p>
      )}
    </section>
  );
}

export const tints: Record<Found["severity"], string> = {
  fine: "border-line",
  broken: "border-broken/40 bg-broken-tint",
  warning: "border-warning/40 bg-warning-tint",
};

export function AlertCard({ alert }: { alert: Found }) {
  const text = useProject((p) => explain(alert, p));
  const way = useAlerts((s) => (s.way && keyOf(s.way.alert) === keyOf(alert) ? s.way : null));
  const { block } = alert.place;
  return (
    <div className={`rounded-[3px] border px-2.5 py-2 ${tints[alert.severity]}`}>
      <div className="flex gap-2">
        <AlertIcon
          kind={alert.severity}
          label={{ broken: "Broken", warning: "Worth a look", fine: "Holds" }[alert.severity]}
          className="mt-[3px] size-4"
        />
        <p className="min-w-0 flex-1 select-text wrap-anywhere">{text}</p>
      </div>
      {(alert.route !== null || block) && (
        <div className="mt-1 -ml-1.5 flex flex-wrap pl-6">
          {alert.route !== null && (
            <TextButton pressed={way !== null} onClick={() => (way ? hideWay() : showWay(alert))}>
              {way ? "Hide the way there" : "Show the way there"}
            </TextButton>
          )}
          {alert.route !== null && (
            <TextButton onClick={() => void playAlert(alert)}>Load in the simulator</TextButton>
          )}
          {block && <TextButton onClick={() => scrollToBlock(block)}>Go to the block</TextButton>}
        </div>
      )}
      {way && <Steps way={way} />}
    </div>
  );
}

function TextButton(props: { pressed?: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={props.pressed}
      className="rounded-[3px] px-1.5 font-medium text-story hover:bg-paper"
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

/** The most steps listed at first. The end matters most. */
const fewSteps = 12;

function Steps({ way: { alert, route, hasFailed } }: { way: Way }) {
  const project = useProject((p) => p);
  const [showsAll, setShowsAll] = useState(false);
  if (!route) {
    return hasFailed ? <p role="status" className="mt-1 pl-6">The way there cannot be shown right now.</p> : null;
  }
  const steps = route.steps
    .map((step, index) => ({ step, text: explainStep(route.steps, index, project), index }))
    .filter(({ text }) => text !== null);
  const hidden = showsAll ? 0 : Math.max(0, steps.length - fewSteps);
  const isDeadEnd = alert.problem.type === "softLock" || alert.problem.type === "neverEnds";
  return (
    <div className="mt-1.5 border-t border-ink/10 pt-1.5 pl-6">
      <p className="font-medium">The shortest way there</p>
      {hidden > 0 && (
        <TextButton onClick={() => setShowsAll(true)}>{`Show ${hidden} earlier steps`}</TextButton>
      )}
      <ol aria-label="The shortest way there" className="list-decimal pl-5 marker:text-muted" start={hidden + 1}>
        {steps.slice(hidden).map(({ step, text, index }) => (
          <li key={index} className="wrap-anywhere">
            <button
              type="button"
              className="rounded-[3px] text-left hover:underline"
              onClick={() => {
                const id = step.type === "out" ? (step.to ?? step.scene) : step.scene;
                if (editor.state.project!.scenes[id]) editor.select({ kind: "scenes", id });
              }}
            >
              {text}
            </button>
          </li>
        ))}
      </ol>
      {isDeadEnd && <p className="mt-1">{explainAfter(route.after, project)}</p>}
    </div>
  );
}

export function scrollToBlock(id: string) {
  const block = document.querySelector(`[data-block="${CSS.escape(id)}"]`);
  const isCalm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  block?.scrollIntoView?.({ block: "center", behavior: isCalm ? "auto" : "smooth" });
}

/** Opens what an alert is about, and shows the way there. */
function goTo(alert: Alert) {
  editor.select(selectionOf(alert.place));
  showWay(alert);
}

// ---- Everything at once ----

const most = 100;

/** Everything the checks found, for the inspector. */
export function AllAlerts() {
  const project = useProject((p) => p);
  const alerts = useAlerts((s) => s.alerts);
  const notProven = useAlerts((s) => s.notProven);
  const status = useAlerts((s) => s.status);
  const hasStart = useEditor(hasStartScene);
  // Until the next check, these can be about something that was just deleted.
  const there = alerts.filter((alert) => stillThere(alert.place, project));
  const spotsThere = (spots: Spot[]) => spots.filter((spot) => stillThere(spot, project));
  const broken = there.filter((a) => a.severity === "broken");
  const warnings = there.filter((a) => a.severity === "warning");
  const { softLocks, unreached, speakers, rules } = notProven;
  const isUnproven = softLocks || [unreached, speakers, rules].some((spots) => spots.length > 0);
  return (
    <div className="space-y-5">
      <h2 className="text-xl font-semibold">Alerts</h2>
      {status === "unavailable" && (
        <p>The story could not be checked. Continuit tries again when you change it.</p>
      )}
      {status === "checked" && hasStart && alerts.length === 0 && !isUnproven && (
        <p>No faults found. Every route through the story was tried.</p>
      )}
      <Group title="Broken" about="Players would run into these." alerts={broken} />
      <Group title="Worth a look" about="Unfinished or left over." alerts={warnings} />
      {isUnproven && (
        <section aria-label="Not proven">
          <h3 className="flex items-center gap-2 text-lg font-semibold">
            <AlertIcon kind="unproven" /> Not proven
          </h3>
          {hasStart ? (
            <>
              <p className="text-muted">
                There are too many routes to try them all. These may be fine, but that is not
                certain yet.
              </p>
              {softLocks && <p className="mt-2">There may be more dead ends than the ones listed.</p>}
              <Spots title="Not reached so far" spots={spotsThere(unreached)} />
              <Spots title="Speakers who may not be there" spots={spotsThere(speakers)} />
              <Spots title="Rules that may be broken" spots={spotsThere(rules)} />
            </>
          ) : (
            <p className="text-muted">Nothing can be tried until there is a start scene.</p>
          )}
        </section>
      )}
    </div>
  );
}

/** Whether there is somewhere to start checking from. */
export function hasStartScene({ project }: { project: Project | null }) {
  const start = project?.settings.start;
  return start !== undefined && !!project!.scenes[start];
}

function Group({ title, about, alerts }: { title: string; about: string; alerts: Alert[] }) {
  const project = useProject((p) => p);
  const [limit, setLimit] = useState(most);
  if (alerts.length === 0) return null;
  return (
    <section aria-label={title}>
      <h3 className="flex items-center gap-2 text-lg font-semibold">
        <AlertIcon kind={alerts[0]!.severity} /> {title}
        <span className="font-normal text-muted">{alerts.length.toLocaleString()}</span>
      </h3>
      <p className="text-muted">{about}</p>
      <ul className="mt-1.5">
        {alerts.slice(0, limit).map((alert) => (
          <li key={keyOf(alert)} className="border-t border-line">
            <Row title={placeName(alert.place, project)} onClick={() => goTo(alert)}>
              {explain(alert, project)}
            </Row>
          </li>
        ))}
      </ul>
      <More left={alerts.length - limit} onClick={() => setLimit(limit + most)} />
    </section>
  );
}

function Spots({ title, spots }: { title: string; spots: Spot[] }) {
  const project = useProject((p) => p);
  const [limit, setLimit] = useState(most);
  const places = [...new Map(spots.map((spot) => [spot.id, spot])).values()];
  if (places.length === 0) return null;
  return (
    <>
      <h4 className="mt-3 font-medium">
        {title} <span className="font-normal text-muted">{places.length.toLocaleString()}</span>
      </h4>
      <ul>
        {places.slice(0, limit).map((spot) => (
          <li key={spot.id}>
            <Row title={placeName(spot, project)} onClick={() => editor.select(selectionOf(spot))} />
          </li>
        ))}
      </ul>
      <More left={places.length - limit} onClick={() => setLimit(limit + most)} />
    </>
  );
}

function Row(props: { title: string; onClick: () => void; children?: string }) {
  return (
    <button
      type="button"
      className="block w-full rounded-[3px] px-2 py-1.5 text-left wrap-anywhere hover:bg-field"
      onClick={props.onClick}
    >
      <span className={props.children ? "font-medium" : ""}>{props.title}</span>
      {props.children && <span className="block">{props.children}</span>}
    </button>
  );
}

function More({ left, onClick }: { left: number; onClick: () => void }) {
  if (left <= 0) return null;
  return <TextButton onClick={onClick}>{`Show more (${left.toLocaleString()} left)`}</TextButton>;
}
