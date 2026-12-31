import { useId, useRef, useState, type KeyboardEvent } from "react";
import type { Change } from "./fields";

export interface PickerOption {
  id: string;
  name: string;
}

interface Props {
  label: string;
  /** The ID of what is chosen. It need not be one of the options. */
  value: string;
  /** What to show when the value is not one of the options. */
  otherwise: string;
  options: PickerOption[];
  onChange: Change<string>;
  /** Makes something new with this name, and chooses it. */
  onCreate?: (name: string) => void;
  /** What `onCreate` makes, such as "flag". */
  creates?: string;
  /**
   * What is chosen still needs the author's attention. That goes for nothing
   * being chosen too, unless this says otherwise.
   */
  unfinished?: boolean;
  className?: string;
}

const mostShown = 100;

/** Chooses one thing by name from what may be a very long list. */
export function Picker(props: Props) {
  const { label, value, otherwise, options, onChange, onCreate, creates, unfinished, className = "" } =
    props;
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const chosen = options.find((option) => option.id === value);
  const wanted = typed.trim().toLowerCase();
  const matches = options.filter((option) => option.name.toLowerCase().includes(wanted));
  const shown = matches.slice(0, mostShown);
  const canCreate =
    onCreate !== undefined &&
    wanted !== "" &&
    !options.some((option) => option.name.toLowerCase() === wanted);
  const count = shown.length + (canCreate ? 1 : 0);

  function show() {
    if (open) return;
    setTyped("");
    setActive(Math.max(0, options.slice(0, mostShown).findIndex((o) => o.id === value)));
    setOpen(true);
  }

  function choose(index: number) {
    setOpen(false);
    const option = shown[index];
    if (option) {
      if (option.id !== value) onChange(option.id);
    } else if (canCreate) {
      onCreate(typed.trim());
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return show();
      const step = event.key === "ArrowDown" ? 1 : -1;
      if (count > 0) setActive((active + step + count) % count);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (open) choose(active);
      else show();
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
    }
  }

  return (
    <div className={`relative min-w-0 ${className}`}>
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && count > 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        className={`select h-9 w-full min-w-0 truncate rounded-[3px] bg-field pr-7 pl-2.5 hover:bg-field-hover focus:bg-white focus:outline-2 focus:-outline-offset-2 focus:outline-navy placeholder:text-muted ${open || !(unfinished ?? !chosen) ? "" : "text-warning-ink"}`}
        value={open ? typed : (chosen?.name ?? otherwise)}
        placeholder={open ? (chosen?.name ?? "Type to search") : undefined}
        title={open ? undefined : chosen?.name}
        onClick={show}
        onChange={(event) => {
          setTyped(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
      />
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          // Keeps the focus, so that a click lands before the list closes.
          onMouseDown={(event) => event.preventDefault()}
          className="absolute inset-x-0 top-full z-10 mt-1 max-h-64 min-w-44 overflow-y-auto rounded-[3px] border border-control bg-white py-1 shadow-lg"
        >
          {shown.map((option, index) => (
            <Option key={option.id} id={`${listId}-${index}`} active={index === active} onPick={() => choose(index)}>
              {option.name || "Untitled"}
            </Option>
          ))}
          {canCreate && (
            <Option
              id={`${listId}-${shown.length}`}
              active={active === shown.length}
              onPick={() => choose(shown.length)}
            >
              New {creates}: “{typed.trim()}”
            </Option>
          )}
          {matches.length > shown.length && (
            <li className="px-2.5 py-1 text-muted">Type to see more</li>
          )}
          {count === 0 && (
            <li className="px-2.5 py-1 text-muted">
              {onCreate ? `Type a name to make a new ${creates}` : "Nothing found"}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

interface OptionProps {
  id: string;
  active: boolean;
  onPick: () => void;
  children: React.ReactNode;
}

function Option({ id, active, onPick, children }: OptionProps) {
  return (
    <li
      id={id}
      role="option"
      aria-selected={active}
      ref={(element) => {
        if (active) element?.scrollIntoView?.({ block: "nearest" });
      }}
      onClick={onPick}
      className="cursor-default truncate px-2.5 py-1 hover:bg-field aria-selected:bg-navy aria-selected:text-white"
    >
      {children}
    </li>
  );
}
