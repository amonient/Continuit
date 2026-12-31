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
}

/** Finds scenes by what is in them, and steps through what is pointed out. */
export function FindBar(props: Props) {
  const { input, search, onSearch, found, count, onStep, onClear } = props;
  return (
    <div className="w-64 max-w-full rounded-[3px] border border-control bg-white">
      <input
        ref={input}
        type="search"
        aria-label="Search scenes"
        placeholder="Search names and script"
        title="Ctrl+F"
        className="block h-[34px] w-full rounded-[3px] px-2.5 focus:outline-2 focus:-outline-offset-2 focus:outline-navy placeholder:text-muted"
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
          <IconButton icon="up" label="Previous scene" disabled={count === 0} onClick={() => onStep(-1)} />
          <IconButton icon="down" label="Next scene" disabled={count === 0} onClick={() => onStep(1)} />
          <IconButton icon="remove" label="Stop pointing out" onClick={onClear} />
        </div>
      )}
    </div>
  );
}
