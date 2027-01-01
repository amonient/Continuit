/** Mirrors crates/continuit-core/src/report.rs, which describes each part. */

import type { WorldKind } from "../story/create";

export interface Alert {
  place: Spot;
  severity: Severity;
  problem: Problem;
  route: number | null;
}

export type Severity = "broken" | "warning";

/** What became of one of the author's rules. */
export interface RuleResult {
  rule: string;
  verdict: "holds" | "broken" | "neverThere" | "notProven";
  /** How it is broken, or how something that must be possible can come about. */
  route: number | null;
}

/** An alert, or a rule that holds, which is shown in the same way. */
export type Found = Alert | (Omit<Alert, "severity" | "problem"> & { severity: "fine"; problem: { type: "ruleHolds" } });

export type Problem =
  | { type: "missing"; id: string }
  | { type: "notChosen" }
  | { type: "limits" }
  | { type: "noDayCounter" }
  | { type: "unfinished" }
  | { type: "neverSet" }
  | { type: "neverChecked" }
  | { type: "unused" }
  | { type: "contradiction" }
  | { type: "neverExpires" }
  | { type: "unknownValue"; name: string }
  | { type: "softLock" }
  | { type: "neverEnds" }
  | { type: "ghostSpeaker"; because: "dead" | "missing" | "elsewhere" }
  | { type: "unreachable"; unfinished: boolean }
  | { type: "ruleBroken"; unfinished: boolean };

export interface Spot {
  kind: "project" | "scenes" | WorldKind;
  /** The scene, when it is about something in one. */
  id: string;
  block?: string;
  /** An option, branch or outcome in the block. */
  part?: string;
}

export interface NotProven {
  softLocks: boolean;
  unreached: Spot[];
  speakers: Spot[];
  rules: Spot[];
}

export interface Route {
  steps: RouteStep[];
  after: After;
}

export type RouteStep =
  | { type: "start"; scene: string }
  | { type: "pick"; scene: string; block: string; option: string }
  | { type: "enter"; scene: string }
  /** `to` is `null` for free roam, or when the link leads nowhere. */
  | { type: "out"; scene: string; exit: string; to: string | null }
  /** Play is back in a scene that visited another. */
  | { type: "back"; scene: string };

export type After =
  | { type: "goesOn" }
  | { type: "noOption"; scene: string }
  | { type: "nothingOpen" }
  | { type: "noDestination"; scene: string }
  | { type: "loop"; scene: string };
