import type { ChoiceBlock, ChoiceOption } from "./model";

/** How long the player has for a choice, and what is picked for them after that. */
export interface Limit {
  seconds: number;
  option: ChoiceOption;
}

/**
 * The time limit of a choice. There is none while the option that it would pick
 * is not one of those offered, so that time never makes something happen that
 * the story rules out.
 */
export function limitOf({ timeLimit, options }: ChoiceBlock, offered?: string[]): Limit | undefined {
  const option = options.find((each) => each.id === timeLimit?.option);
  if (!timeLimit || !option || (offered && !offered.includes(option.id))) return undefined;
  return { seconds: timeLimit.seconds, option };
}

export const inSeconds = (seconds: number) => `${seconds.toLocaleString("en")} ${seconds === 1 ? "second" : "seconds"}`;
