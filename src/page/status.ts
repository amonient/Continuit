/** What the reader has and how they are doing, in a window of its own. */

import type { Fact } from "../simulator/model";
import type { World } from "../story/model";
import type { PageWord } from "./words";

interface Needs {
  world: Partial<World>;
  /** The IDs of what the author keeps to themselves. */
  hidden: readonly string[];
  own: (tag: "p" | "h2" | "button", className: string, name: PageWord) => HTMLElement;
  written: (tag: "span", className: string, key: string, text: string) => HTMLElement;
}

/** Opens the window. `facts` is everything that is not as in a new game. */
export function showStatus({ world, hidden, own, written }: Needs, facts: readonly Fact[]) {
  const now = new Map<string, number>();
  for (const fact of facts) {
    if (fact.type === "item" || fact.type === "stat" || fact.type === "faction") now.set(fact.id, fact.value);
  }
  const { items = [], stats = [], factions = [] } = world;
  /** Each thing with a name that is not hidden, and how much of it there is. */
  const list = (things: { id: string; name: string; start?: number }[], says: (amount: number) => string | undefined) => {
    const rows = things.flatMap(({ id, name, start = 0 }) => {
      const amount = says(now.get(id) ?? start);
      if (amount === undefined || !name || hidden.includes(id)) return [];
      const row = document.createElement("li");
      row.className = "has";
      const shown = document.createElement("span");
      shown.textContent = amount;
      row.append(written("span", "", id, name), " ", shown);
      return [row];
    });
    if (rows.length === 0) return [];
    const element = document.createElement("ul");
    element.append(...rows);
    return [element];
  };
  // What the reader does not have yet would give things away.
  const held = list(items, (amount) => (amount > 1 ? `× ${amount}` : amount === 1 ? "" : undefined));
  const scores = list([...stats, ...factions], String);

  const dialog = document.createElement("dialog");
  const close = own("button", "small", "close") as HTMLButtonElement;
  close.type = "button";
  close.onclick = () => dialog.close();
  dialog.append(
    own("h2", "", "status"),
    ...(held.length + scores.length > 0 ? [...scores, ...held] : [own("p", "aside", "nothingYet")]),
    close,
  );
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
