import type { WorldSection } from "../world";

export function Inspector({ section }: { section: WorldSection }) {
  return (
    <aside
      aria-label="Inspector"
      className="overflow-y-auto border-l border-line px-[18px] py-5"
    >
      <h2 className="text-xl font-semibold">{section.label}</h2>
      <p className="mt-1 text-muted">{section.description}</p>
    </aside>
  );
}
