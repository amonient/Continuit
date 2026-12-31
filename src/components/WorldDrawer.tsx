import { worldSections, type WorldSectionId } from "../world";

interface Props {
  selected: WorldSectionId;
  onSelect: (id: WorldSectionId) => void;
}

export function WorldDrawer({ selected, onSelect }: Props) {
  return (
    <nav
      aria-label="Project and world"
      className="overflow-y-auto border-r border-line pt-2.5"
    >
      <ul>
        {worldSections.map(({ id, label }) => (
          <li key={id}>
            <button
              type="button"
              aria-current={id === selected}
              onClick={() => onSelect(id)}
              className="h-[42px] w-full px-4 text-left font-medium -outline-offset-2 hover:bg-field aria-[current=true]:bg-navy aria-[current=true]:text-white"
            >
              {label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
