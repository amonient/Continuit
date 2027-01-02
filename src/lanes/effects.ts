import { useEffect, useState } from "react";
import { useAlerts } from "../alerts/alerts";
import { useEditor } from "../editor/editor";
import * as platform from "../platform";

/** Mirrors crates/continuit-core/src/deep/endings.rs, which describes it. */
export interface QuestEffect {
  quest: string;
  /** The scene that ends the story. */
  ending: string;
  effect: "needed" | "rulesOut" | "affects" | "notProven";
}

/** `null` until the engine has answered, and "unknown" when it could not. */
export type Effects = readonly QuestEffect[] | "unknown" | null;

/**
 * What each quest means for each ending. A moment behind the story: the engine
 * is only asked once it has been through the routes, and only while `isOn`.
 */
export function useQuestEffects(isOn: boolean): Effects {
  const path = useEditor((s) => s.path);
  const draft = useAlerts((s) => s.tried);
  const [last, setLast] = useState({ path, draft: 0, effects: null as Effects });
  const isKnown = last.path === path && last.draft === draft;
  useEffect(() => {
    if (!isOn || draft === 0 || isKnown) return;
    let isGone = false;
    platform
      .questEffects(draft)
      .then((effects) => {
        // Without an answer there is a newer draft, which gets its own.
        if (effects && !isGone) setLast({ path, draft, effects });
      })
      .catch(() => {
        if (!isGone) setLast({ path, draft, effects: "unknown" });
      });
    return () => {
      isGone = true;
    };
  }, [path, draft, isOn, isKnown]);
  return last.path === path ? last.effects : null;
}

export const effectWords: Record<QuestEffect["effect"], string> = {
  needed: "Needed for",
  rulesOut: "Rules out",
  affects: "Can affect",
  notProven: "May affect",
};
