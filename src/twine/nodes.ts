/** What a Twine passage does, whichever story format it was written for. */

import type { Expression } from "./expression";

export type Node =
  | { type: "text"; text: string }
  /** The end of a paragraph. */
  | { type: "break" }
  /** Where bold or italic text begins or ends. */
  | { type: "style"; style: "bold" | "italic"; on: boolean }
  | { type: "value"; of: Expression; code: string }
  | { type: "set"; name: string; value: Expression; code: string }
  /** The first branch that holds is shown. One without `when` always holds. */
  | { type: "if"; branches: Branch[] }
  /** `then` happens when it is clicked. Without `to`, that is all there is. */
  | { type: "link"; text: Node[]; to?: Target; then: Node[]; code: string }
  | { type: "goto"; to: Target; code: string }
  | { type: "include"; passage: string }
  /** Asks the player to pick a value, or to type it. */
  | { type: "input"; name: string; isTyped: boolean; code: string }
  | { type: "lost"; why: Why; code: string };

export interface Branch {
  when?: Test;
  body: Node[];
}

/** A condition. It has only its code when Continuit cannot express it. */
export interface Test {
  of?: Expression;
  code: string;
}

/** Where something leads. One that is listed twice comes up twice as often. */
export type Target = { passage: string } | { oneOf: string[] } | "back" | "restart" | "unclear";

/** Why something is not the same as it was in Twine. */
export type Why =
  | "code"
  | "media"
  | "random"
  | "input"
  | "change"
  | "value"
  | "condition"
  | "reveal"
  | "missing"
  | "double"
  | "target"
  | "special";
