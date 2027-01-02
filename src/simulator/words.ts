import { explainAfter } from "../alerts/words";
import type { NpcStatus, Project, QuestStatus, World } from "../story/model";
import type { Fact, Now, SpeakerProblem } from "./model";

export const npcStatusNames: Record<NpcStatus, string> = {
  alive: "Alive",
  dead: "Dead",
  missing: "Missing",
};

export const questStatusNames: Record<QuestStatus, string> = {
  notStarted: "Not started",
  active: "Active",
  completed: "Completed",
  failed: "Failed",
};

/** What something is now, in a few words. */
export function sayFact(fact: Fact, project: Project): string {
  const name = (kind: keyof World, id: string) =>
    project.world[kind].find((entity) => entity.id === id)?.name || "Untitled";
  switch (fact.type) {
    case "flag":
      return `${name("flags", fact.id)}: ${fact.value ? "on" : "off"}`;
    case "item":
      return `${name("items", fact.id)}: ${fact.value}`;
    case "stat":
      return `${name("stats", fact.id)}: ${fact.value}`;
    case "faction":
      return `${name("factions", fact.id)}: ${fact.value}`;
    case "npcStatus":
      return `${name("npcs", fact.id)} is ${fact.value}`;
    case "npcArea":
      return `${name("npcs", fact.id)} is ${fact.value ? `now in ${name("areas", fact.value)}` : "nowhere now"}`;
    case "areaUnlocked":
      return `${name("areas", fact.id)} is ${fact.value ? "unlocked" : "locked"}`;
    case "questStatus":
      return `${name("quests", fact.id)}: ${questStatusNames[fact.value].toLowerCase()}`;
    case "questStage": {
      const quest = project.world.quests.find((q) => q.id === fact.id);
      const stage = quest?.stages?.find((s) => s.id === fact.value);
      return `${quest?.name || "Untitled"}: ${stage?.name || "Untitled"}`;
    }
    case "questExpired":
      return `${name("quests", fact.id)} ${fact.value ? "closes for good" : "can open again"}`;
    case "day":
      return `Day ${fact.value}`;
    case "scenePlayed": {
      const times = fact.value === 0 ? "not played" : fact.value === 1 ? "played" : `played ${fact.value} times`;
      return `${project.scenes[fact.id]?.name || "Untitled"}: ${times}`;
    }
    case "sceneExpired":
      return `${project.scenes[fact.id]?.name || "Untitled"} ${fact.value ? "closes for good" : "can open again"}`;
  }
}

/** Why the one speaking could not be, or `null` for nobody in particular. */
export function saySpeakerProblem(
  problem: SpeakerProblem,
  speaker: string,
  areaName: string | undefined,
): string {
  if (problem === "elsewhere") return `${speaker} is not in ${areaName || "this area"} now.`;
  return `${speaker} is ${problem} by now.`;
}

/** Why play cannot go on, and what the author can do about it. */
export function sayStuck(now: Now, project: Project): { what: string; help: string } | null {
  const scene = "scene" in now ? `“${project.scenes[now.scene]?.name || "Untitled"}”` : "";
  switch (now.type) {
    case "noStart":
      return { what: "There is no scene to start in.", help: "Choose one in the project settings." };
    case "undecided":
      return {
        what: `A link in ${scene} is not decided yet.`,
        help: "Edit the scene to say where it leads.",
      };
    case "noDestination":
      return {
        what: `A link in ${scene} leads to a scene that is gone.`,
        help: "Edit the scene to say where it leads.",
      };
    case "noOption": {
      const block = project.scenes[now.scene]?.blocks.find((b) => b.id === now.block);
      if (block?.type === "chance") {
        return { what: `A chance in ${scene} has no outcomes yet.`, help: "Edit the scene to add some." };
      }
      if (block?.type === "choice" && block.options.length > 0 && now.gone?.length === block.options.length) {
        return {
          what: "The player is stuck: every option was picked and went away.",
          help: "Edit the scene to add an option that stays.",
        };
      }
      return {
        what: "The player is stuck: every option is ruled out.",
        help: "Change the story's state on the left to see what would open one.",
      };
    }
    case "nothingOpen":
      return {
        what: "The player is stuck in free roam: no scene is open.",
        help: "Change the story's state on the left to see what would open one.",
      };
    case "loop":
      return {
        what: explainAfter({ type: "loop", scene: now.scene }, project).replace("scenes then", "scenes"),
        help: "Nothing on the way waits for the player.",
      };
    default:
      return null;
  }
}
