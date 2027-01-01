/** Finds out whether there is a newer Continuit. Nothing here runs unless it is asked to. */

const latest = "https://api.github.com/repos/amonient/Continuit/releases/latest";

function numbers(version: unknown): number[] | null {
  const match = typeof version === "string" && /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match ? match.slice(1).map(Number) : null;
}

/** Gives the newest version, or `null` when this is it. */
export async function newerThan(current: string): Promise<string | null> {
  // No cookies and no address of the page: only what any request has.
  const answer = await fetch(latest, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!answer.ok) throw new Error(`GitHub answered ${answer.status}`);
  const { tag_name } = (await answer.json()) as { tag_name?: unknown };
  const [there, here] = [numbers(tag_name), numbers(current)];
  if (!there || !here) throw new Error("This is not a version");
  const first = there.findIndex((number, index) => number !== here[index]);
  return first >= 0 && there[first]! > here[first]! ? there.join(".") : null;
}
