import type { RefObject } from "react";
import { IconButton } from "../components/fields";

interface Props {
  input: RefObject<HTMLInputElement | null>;
  search: string;
  onSearch: (search: string) => void;
  /** What was found, in words. Empty when nothing is being looked for. */
  found: string;
  count: number;
  onStep: (by: 1 | -1) => void;
  onClear: () => void;
  /** Picks everything that was found. */
  onPickAll?: () => void;
  label?: string;
  placeholder?: string;
  /** What it steps through. */
  steps?: string;
}

/** Finds scenes by what is in them, and steps through what is pointed out. */
export function FindBar(props: Props) {
  const { input, search, onSearch, found, count, onStep, onClear, onPickAll } = props;
  const { label = "Search scenes", placeholder = "Search names and script", steps = "scene" } = props;
  return (
    <div className="w-64 max-w-full rounded-[3px] border border-control bg-paper">
      <input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        title="Ctrl+F"
        className="block h-[34px] w-full rounded-[3px] px-2.5 focus:outline-2 focus:-outline-offset-2 focus:outline-mark placeholder:text-muted"
        value={search}
        onChange={(event) => onSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onStep(event.shiftKey ? -1 : 1);
          } else if (event.key === "Escape") {
            event.preventDefault();
            onClear();
          }
        }}
      />
      {found && (
        <div className="flex items-center border-t border-line pl-2.5">
          <p role="status" className="min-w-0 flex-1 truncate py-1.5 text-[15px]" title={found}>
            {found}
          </p>
          {onPickAll && (
            <button
              type="button"
              title="Pick these scenes, to change them together"
              className="h-8 shrink-0 rounded-[3px] px-1.5 text-[15px] font-medium text-story hover:bg-field"
              onClick={onPickAll}
            >
              Pick all
            </button>
          )}
          <IconButton icon="up" label={`Previous ${steps}`} disabled={count === 0} onClick={() => onStep(-1)} />
          <IconButton icon="down" label={`Next ${steps}`} disabled={count === 0} onClick={() => onStep(1)} />
          <IconButton icon="remove" label="Stop pointing out" onClick={onClear} />
        </div>
      )}
    </div>
  );
}
