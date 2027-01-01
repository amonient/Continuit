/** The odds of what can come up by chance. */

interface Odds {
  weight: number;
}

const sum = (outcomes: readonly Odds[]) => outcomes.reduce((all, { weight }) => all + weight, 0);

/** How likely an outcome is among the others, such as "30%". */
export function share({ weight }: Odds, outcomes: readonly Odds[]): string {
  const percent = (weight / sum(outcomes)) * 100;
  if (percent === 100) return "100%";
  if (percent < 1) return "under 1%";
  if (percent > 99) return "over 99%";
  return `${Number(percent.toFixed(percent < 10 ? 1 : 0))}%`;
}

/** Whether the odds can be read as percentages just as they are. */
export function arePercentages(outcomes: readonly Odds[]): boolean {
  return sum(outcomes) === 100;
}

/** Any number, for the words that vary at random in one playthrough. */
export function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 32);
}

/** Picks an outcome by its odds, or nothing when there are none. */
export function roll<T extends Odds>(outcomes: readonly T[]): T | undefined {
  let left = Math.random() * sum(outcomes);
  return outcomes.find(({ weight }) => (left -= weight) < 0) ?? outcomes.at(-1);
}
