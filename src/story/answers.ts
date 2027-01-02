/**
 * Choices in which the player types an answer. The rules are in
 * docs/story-format.md. Answers.cs in the Unity player and continuit_text.gd in
 * the Godot one follow the same ones, and answers.json tests all of them.
 */

import type { ChoiceBlock, ChoiceOption, World } from "./model";
import { inShort } from "./text";

/**
 * Takes answers apart at the commas. One between two digits is part of a number, and one after a
 * backslash is a plain comma. Older browsers cannot open a page with the regular expression for it.
 */
function apart(answers: string): string[] {
  const isDigit = (sign = "") => /^[0-9]$/.test(sign);
  const found = [""];
  for (let at = 0; at < answers.length; at++) {
    const [before, sign, after] = [answers[at - 1], answers[at]!, answers[at + 1]];
    const isComma = sign === "," && before !== "\\" && !(isDigit(before) && isDigit(after));
    if (isComma || "،，、".includes(sign)) found.push("");
    else found[found.length - 1] += sign;
  }
  return found;
}

/** What matters of an answer: its letters and digits, whatever their case. */
function bare(text: string): string {
  const found = text
    .toLowerCase()
    .replaceAll("ς", "σ")
    .replace(/['’‘`´]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
  // An answer such as "?" is nothing but signs.
  return found || text.trim();
}

/** Whether what the player typed is one of the answers, which have commas between them. */
export function accepts(answers: string, typed: string): boolean {
  const given = bare(typed);
  return given !== "" && apart(answers).some((answer) => bare(answer) === given);
}

/**
 * The option that what was typed picks: the first that accepts it, or else the
 * first for any other answer. Without one the player is asked again.
 */
export function answered(
  { options }: ChoiceBlock,
  offered: string[],
  typed: string,
  say: (option: ChoiceOption) => string,
): ChoiceOption | undefined {
  if (!typed.trim()) return undefined;
  const open = options.filter(({ id }) => offered.includes(id));
  return open.find((o) => !o.anyOther && accepts(say(o), typed)) ?? open.find((o) => o.anyOther);
}

export const anyOtherAnswer = "Any other answer";

/** What an option is called where the author sees it. */
export function optionName(option: ChoiceOption, world: World): string {
  return option.anyOther ? anyOtherAnswer : inShort(option.text, world) || "Untitled option";
}
