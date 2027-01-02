/** Puts alerts into words. */

import { optionName } from "../story/answers";
import { share } from "../story/chance";
import { kindNames, kindOf } from "../story/create";
import { describe } from "../story/describe";
import type { Block, Branch, ChoiceOption, Outcome, Project, Rule, WordingCase } from "../story/model";
import type { After, Found as Alert, RouteStep, Spot } from "./model";

interface Found {
  block?: Block;
  option?: ChoiceOption;
  branch?: Branch;
  outcome?: Outcome;
  /** Of a wording. */
  words?: WordingCase;
}

function find(project: Project, { kind, id, block: blockId, part }: Spot): Found {
  if (kind === "wordings") {
    const wording = project.world.wordings.find((w) => w.id === id);
    return { words: wording?.cases?.find((c) => c.id === part) };
  }
  if (kind !== "scenes" || !blockId) return {};
  const block = project.scenes[id]?.blocks.find((b) => b.id === blockId);
  return {
    block,
    option: block?.type === "choice" ? block.options.find((o) => o.id === part) : undefined,
    branch: block?.type === "check" ? block.branches.find((b) => b.id === part) : undefined,
    outcome: block?.type === "chance" ? block.outcomes.find((o) => o.id === part) : undefined,
  };
}

const quote = (text: string | undefined, otherwise = "Untitled") => `“${text || otherwise}”`;
const sceneName = (project: Project, id: string) => quote(project.scenes[id]?.name);

/** What the option, branch or outcome is called, to start a sentence with. */
function partName(project: Project, { block, option, branch, outcome }: Found): string | null {
  if (option) return quote(optionName(option, project.world));
  if (branch) return `“If ${describe(branch.when, project)}”`;
  if (outcome && block?.type === "chance") return outcomeName(outcome, block.outcomes);
  return null;
}

/** Outcomes have no words of their own, so it is which one and how likely. */
export function outcomeName(outcome: Outcome, outcomes: Outcome[]): string {
  return `Outcome ${outcomes.indexOf(outcome) + 1} (${share(outcome, outcomes)})`;
}

/** What a rule is about, such as “Mara dead at the end of “Dawn””. */
function aboutRule({ when, at = "anytime" }: Rule, project: Project): string {
  const what = describe(when, project);
  if (at === "anytime") return what;
  if (at === "endings") return `${what}, at an ending`;
  return "scene" in at
    ? `${what}, when ${sceneName(project, at.scene)} begins`
    : `${what}, at the end of ${sceneName(project, at.ending)}`;
}

/** What is wrong, in a sentence. The place it is about is named elsewhere. */
export function explain({ place, problem }: Alert, project: Project): string {
  const found = find(project, place);
  const part = partName(project, found);
  switch (problem.type) {
    case "missing": {
      const to = (found.option ?? found.branch ?? found.outcome)?.to;
      if (typeof to === "object" && to.scene === problem.id) {
        return `${part} leads to a scene that is not in the project any more.`;
      }
      if (found.block?.type === "visit" && found.block.scene === problem.id) {
        return "Visits a scene that is not in the project any more.";
      }
      const kind = kindOf(problem.id);
      const noun = kind && `${/^[aeioNAEIO]/.test(kindNames[kind]) ? "an" : "a"} ${kindNames[kind]}`;
      return `Refers to ${noun ?? "something"} that is not in the project any more.`;
    }
    case "notChosen":
      return "Something here is still to be chosen.";
    case "limits":
      return "The start value is outside the limits.";
    case "noDayCounter":
      return "Uses days, but the day counter is off. Turn it on in the project settings.";
    case "unfinished":
      if (found.block?.type === "choice" && found.block.typed && found.option && !found.option.anyOther && !found.option.text.trim()) {
        return "This has no answer that the player could type yet.";
      }
      if (part) return `${part} does not lead anywhere yet.`;
      if (found.block?.type === "choice") return "This choice has no options yet.";
      if (found.block?.type === "check") return "“Otherwise” does not lead anywhere yet.";
      if (found.block?.type === "chance") return "This chance has no outcomes yet.";
      if (found.block?.type === "visit") return "This visit has no scene yet.";
      if (place.kind === "project") return "No start scene is chosen yet.";
      return "What follows the last block is not decided yet.";
    case "neverSet":
      if (place.kind === "project") return "The day is checked, but nothing ever moves it on.";
      if (place.kind === "areas") return "Locked, and nothing ever unlocks it.";
      if (place.kind === "answers") return "Shown, but the player is never asked for it.";
      return "Checked, but nothing in the story ever changes it.";
    case "neverChecked":
      if (place.kind === "answers") return "Remembered, but nothing in the story ever shows it.";
      return "Changed, but nothing in the story ever checks or shows it.";
    case "unused":
      return "Not used in the story yet.";
    case "contradiction":
      if (found.words) {
        const { when } = found.words;
        // The next check will not have this one.
        if (!when) return "This had a condition that can never be true.";
        return `“If ${describe(when, project)}” can never be true, so those words are never shown.`;
      }
      if (part) return `${part} has a condition that can never be true.`;
      if (found.block) return "This has a condition that can never be true.";
      if (place.kind === "rules") return "This condition can never be true, whatever happens in the story.";
      return "This can never open, because its condition can never be true.";
    case "neverExpires":
      return "This never closes, because that condition can never be true.";
    case "unknownValue":
      if (kindOf(problem.name) === "wordings") return "A wording cannot have another wording in it.";
      return `“{${problem.name}}” is not an item, stat, faction, wording or remembered answer, so players see it just as it is written.`;
    case "softLock":
      if (found.outcome) return `When ${part!.toLowerCase()} comes up, no ending can be reached.`;
      return part
        ? `After ${found.block?.type === "choice" && found.block.typed ? "answering" : "picking"} ${part}, no ending can be reached.`
        : "After walking in here, no ending can be reached.";
    case "neverEnds":
      return "No ending can ever be reached.";
    case "ghostSpeaker": {
      const speaker = found.block?.type === "dialogue" ? found.block.speaker : null;
      const npc = project.world.npcs.find(
        (n) => typeof speaker === "object" && n.id === speaker?.npc,
      );
      const area = project.world.areas.find((a) => a.id === project.scenes[place.id]?.area);
      const state = {
        dead: "dead by now",
        missing: "missing by now",
        elsewhere: `somewhere other than ${area?.name || "here"}`,
      }[problem.because];
      return `${npc?.name || "Someone"} speaks here, but can be ${state}.`;
    }
    case "unreachable": {
      const yet = problem.unfinished ? " yet" : "";
      if (found.option) return `No route offers ${part}${yet}.`;
      if (found.branch) return `No route takes the branch ${part}${yet}.`;
      if (found.block) {
        const { type } = found.block;
        const what = type === "dialogue" ? "line" : type;
        return `No route gets to this ${what}${yet}.`;
      }
      return place.kind === "quests"
        ? `No route completes this quest${yet}.`
        : `No route gets to this scene${yet}.`;
    }
    case "ruleBroken": {
      const rule = project.world.rules.find((r) => r.id === place.id);
      const about = rule ? aboutRule(rule, project) : "?";
      if (rule?.must === "always") return `This is not so on every route: ${about}.`;
      if (rule?.must === "never") return `This can happen: ${about}.`;
      return `No route gets to this${problem.unfinished ? " yet" : ""}: ${about}.`;
    }
    case "ruleHolds": {
      const rule = project.world.rules.find((r) => r.id === place.id);
      if (rule?.must === "possible") return "This is possible.";
      return "This holds. Every route that matters to it was tried.";
    }
  }
}

/** What an alert is about: the name of a scene or of something in the world. */
export function placeName({ kind, id }: Spot, project: Project): string {
  if (kind === "project") return "Project settings";
  if (kind === "scenes") return project.scenes[id]?.name || "Untitled";
  return project.world[kind].find((entity) => entity.id === id)?.name || "Untitled";
}

/** A step of the way in words, or `null` when the step before said it. */
export function explainStep(steps: RouteStep[], index: number, project: Project): string | null {
  const step = steps[index]!;
  const before = steps[index - 1];
  switch (step.type) {
    case "start":
      return `Start in ${sceneName(project, step.scene)}`;
    case "pick": {
      const spot = { kind: "scenes", id: step.scene, block: step.block, part: step.option } as const;
      const found = find(project, spot);
      const name = partName(project, found);
      if (found.outcome) return `By chance: ${name!.toLowerCase()}`;
      if (found.block?.type === "choice" && found.block.typed && name) {
        return found.option?.anyOther ? "Answer anything else" : `Answer ${name}`;
      }
      return `Pick ${name ?? "an option"}`;
    }
    case "enter":
      return `Walk into ${sceneName(project, step.scene)}`;
    case "out": {
      const isVisit = project.scenes[step.scene]?.blocks.some((b) => b.type === "visit" && b.id === step.exit);
      if (step.to) return `${isVisit ? "Visit" : "On to"} ${sceneName(project, step.to)}`;
      if (steps[index + 1]?.type === "back") return null;
      const picked = before?.type === "pick" && before.scene === step.scene;
      return picked || index === steps.length - 1 ? null : "Free roam";
    }
    case "back":
      return `Back in ${sceneName(project, step.scene)}`;
  }
}

/** What can happen after a move that puts every ending out of reach. */
export function explainAfter(after: After, project: Project): string {
  switch (after.type) {
    case "goesOn":
      return "The player can go on from there, but never to an ending.";
    case "noOption":
      return `In ${sceneName(project, after.scene)}, every option can then be ruled out.`;
    case "nothingOpen":
      return "The player can then be left with nowhere to go.";
    case "noDestination":
      return `Play can then stop in ${sceneName(project, after.scene)}, at a link that leads nowhere.`;
    case "loop":
      return `From ${sceneName(project, after.scene)}, scenes then lead to each other for ever.`;
  }
}

/** Whether the project still has what an alert is about. */
export function stillThere({ kind, id, block, part }: Spot, project: Project): boolean {
  if (kind === "project") return true;
  if (kind === "wordings" && part) return !!find(project, { kind, id, part }).words;
  if (kind !== "scenes") return project.world[kind].some((entity) => entity.id === id);
  if (!project.scenes[id]) return false;
  const found = find(project, { kind, id, block, part });
  return (!block || !!found.block) && (!part || !!found.option || !!found.branch || !!found.outcome);
}

