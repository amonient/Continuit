/** Puts alerts into words. */

import { kindNames, kindOf } from "../story/create";
import { describe } from "../story/describe";
import type { Block, Branch, ChoiceOption, Project } from "../story/model";
import { inShort } from "../story/text";
import type { After, Alert, RouteStep, Spot } from "./model";

interface Found {
  block?: Block;
  option?: ChoiceOption;
  branch?: Branch;
}

function find(project: Project, { kind, id, block: blockId, part }: Spot): Found {
  if (kind !== "scenes" || !blockId) return {};
  const block = project.scenes[id]?.blocks.find((b) => b.id === blockId);
  return {
    block,
    option: block?.type === "choice" ? block.options.find((o) => o.id === part) : undefined,
    branch: block?.type === "check" ? block.branches.find((b) => b.id === part) : undefined,
  };
}

const quote = (text: string | undefined, otherwise = "Untitled") => `“${text || otherwise}”`;
const sceneName = (project: Project, id: string) => quote(project.scenes[id]?.name);

/** What the option or branch is called, to start a sentence with. */
function partName(project: Project, { option, branch }: Found): string | null {
  if (option) return quote(inShort(option.text, project.world), "Untitled option");
  if (branch) return `“If ${describe(branch.when, project)}”`;
  return null;
}

/** What is wrong, in a sentence. The place it is about is named elsewhere. */
export function explain({ place, problem }: Alert, project: Project): string {
  const found = find(project, place);
  const part = partName(project, found);
  switch (problem.type) {
    case "missing": {
      const to = (found.option ?? found.branch)?.to;
      if (typeof to === "object" && to.scene === problem.id) {
        return `${part} leads to a scene that is not in the project any more.`;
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
      if (part) return `${part} does not lead anywhere yet.`;
      if (found.block?.type === "choice") return "This choice has no options yet.";
      if (found.block?.type === "check") return "“Otherwise” does not lead anywhere yet.";
      if (place.kind === "project") return "No start scene is chosen yet.";
      return "What follows the last block is not decided yet.";
    case "neverSet":
      if (place.kind === "project") return "The day is checked, but nothing ever moves it on.";
      if (place.kind === "areas") return "Locked, and nothing ever unlocks it.";
      return "Checked, but nothing in the story ever changes it.";
    case "neverChecked":
      return "Changed, but nothing in the story ever checks or shows it.";
    case "unused":
      return "Not used in the story yet.";
    case "contradiction":
      if (part) return `${part} has a condition that can never be true.`;
      if (found.block) return "This has a condition that can never be true.";
      return "This can never open, because its condition can never be true.";
    case "neverExpires":
      return "This never closes, because that condition can never be true.";
    case "unknownValue":
      return `“{${problem.name}}” is not an item, stat or faction, so players see it just as it is written.`;
    case "softLock":
      return part
        ? `After picking ${part}, no ending can be reached.`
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
        const what = found.block.type === "trigger" ? "trigger" : "line";
        return `No route gets to this ${what}${yet}.`;
      }
      return place.kind === "quests"
        ? `No route completes this quest${yet}.`
        : `No route gets to this scene${yet}.`;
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
      return `Pick ${partName(project, find(project, spot)) ?? "an option"}`;
    }
    case "enter":
      return `Walk into ${sceneName(project, step.scene)}`;
    case "out": {
      if (step.to) return `On to ${sceneName(project, step.to)}`;
      const picked = before?.type === "pick" && before.scene === step.scene;
      return picked || index === steps.length - 1 ? null : "Free roam";
    }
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
  if (kind !== "scenes") return project.world[kind].some((entity) => entity.id === id);
  if (!project.scenes[id]) return false;
  const found = find(project, { kind, id, block, part });
  return (!block || !!found.block) && (!part || !!found.option || !!found.branch);
}

