import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";

/** Reports a new value. Changes with the same `merge` key undo together. */
export type Change<T> = (next: T, merge?: string) => void;

export const box =
  "min-w-0 rounded-[3px] bg-field px-2.5 hover:bg-field-hover focus:bg-paper " +
  "focus:outline-2 focus:-outline-offset-2 focus:outline-mark placeholder:text-muted";

/** Labels an input. */
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block font-medium">{label}</span>
      {children}
    </label>
  );
}

/** Titles something that labels itself, such as a picker or several inputs. */
export function Titled({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 font-medium">{title}</p>
      {children}
    </div>
  );
}

interface TextProps {
  value: string;
  onChange: Change<string>;
  /** Needed when there is no visible label. */
  label?: string;
  placeholder?: string;
  /** Replaces the full width. */
  className?: string;
}

export function TextInput({ value, onChange, label, placeholder, className = "w-full" }: TextProps) {
  const merge = useId();
  return (
    <input
      type="text"
      dir="auto"
      className={`${box} h-9 ${className}`}
      aria-label={label}
      placeholder={placeholder}
      value={value}
      onChange={(event) => onChange(event.target.value, merge)}
    />
  );
}

/** Grows with what is written in it. */
export function TextArea({ value, onChange, label, placeholder, rows = 2, className = "w-full" }: TextProps & { rows?: 1 | 2 }) {
  const merge = useId();
  return (
    <textarea
      rows={rows}
      className={`${box} field-sizing-content block ${rows === 1 ? "min-h-9" : "min-h-15"} resize-none py-1.5 ${className}`}
      aria-label={label}
      placeholder={placeholder}
      value={value}
      onChange={(event) => onChange(event.target.value, merge)}
    />
  );
}

interface NumberProps {
  value: number;
  onChange: Change<number>;
  label?: string;
  min?: number;
  max?: number;
  className?: string;
  /** There is no room on its right for what is wrong. */
  isAtEdge?: boolean;
}

/** The largest amounts the story format can hold. */
const largest = 2_147_483_647;

/** What is wrong with what was typed, but not when it is only half there. */
function whyNot(text: string, min: number, max: number): string | null {
  const typed = text.trim();
  if (typed === "" || typed === "-") return null;
  if (!/^-?\d+$/.test(typed)) return "Only whole numbers.";
  if (Number(typed) > max) return `At most ${max.toLocaleString("en")}.`;
  if (Number(typed) >= min) return null;
  return min === -largest ? `At least ${min.toLocaleString("en")}.` : `Only ${min} or more.`;
}

export function NumberInput(props: NumberProps) {
  const { value, onChange, label, min = -largest, max = largest, className = "w-full", isAtEdge } = props;
  const merge = useId();
  // Half-typed numbers, such as "-", stay here until they mean something.
  // They give way when the value changes some other way, such as by undo.
  const [draft, setDraft] = useState<{ text: string; value: number } | null>(null);
  const shown = draft?.value === value ? draft.text : String(value);
  const problem = draft && whyNot(shown, min, max);
  return (
    <span className={`relative block ${className}`}>
      <input
        type="text"
        inputMode="numeric"
        className={`${box} h-9 w-full text-right tabular-nums`}
        aria-label={label}
        aria-invalid={problem ? true : undefined}
        value={shown}
        onChange={(event) => {
          const text = event.target.value;
          const isNumber = /\d/.test(text) && whyNot(text, min, max) === null;
          setDraft({ text, value: isNumber ? Number(text) : value });
          if (isNumber) onChange(Number(text), merge);
        }}
        onBlur={() => setDraft(null)}
      />
      {problem && (
        <span
          role="alert"
          className={`absolute top-full z-10 mt-1 w-max max-w-40 ${isAtEdge ? "right-0" : "left-1/2 -translate-x-1/2"} rounded-[3px] border border-line bg-paper px-2 py-1 text-left font-normal text-ink shadow-xl`}
        >
          {problem}
        </span>
      )}
    </span>
  );
}

interface SelectProps<T extends string> {
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: Change<T>;
  label?: string;
  className?: string;
  /** What is chosen still needs the author's attention. */
  unfinished?: boolean;
}

export function Select<T extends string>(props: SelectProps<T>) {
  const { value, options, onChange, label, className = "w-full", unfinished } = props;
  return (
    <select
      className={`${box} select h-9 pr-7 ${unfinished ? "text-warning-ink" : ""} ${className}`}
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as T)}
    >
      {options.map(([id, name]) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );
}

interface ToggleProps {
  checked: boolean;
  onChange: Change<boolean>;
  children: ReactNode;
}

export function Toggle({ checked, onChange, children }: ToggleProps) {
  return (
    <label className="flex min-h-9 items-center justify-between gap-3 font-medium">
      {children}
      <input
        type="checkbox"
        role="switch"
        className="toggle"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement>;

export function Button({ className = "", ...props }: ButtonProps) {
  return (
    <button
      type="button"
      className={`h-9 shrink-0 rounded-[3px] border border-control bg-paper px-3 font-medium hover:bg-field disabled:border-line disabled:text-muted disabled:hover:bg-paper ${className}`}
      {...props}
    />
  );
}

export function PrimaryButton({ className = "", ...props }: ButtonProps) {
  return (
    <button
      type="button"
      className={`h-9 shrink-0 rounded-[3px] bg-navy px-4 font-semibold text-white hover:bg-navy-hover disabled:bg-field disabled:text-muted ${className}`}
      {...props}
    />
  );
}

/** A quiet button for adding one more of something. */
export function AddButton({ children, icon = "plus", className = "", ...props }: ButtonProps & { icon?: keyof typeof icons }) {
  return (
    <button
      type="button"
      className={`flex h-8 items-center gap-1.5 rounded-[3px] pr-2 pl-1 font-medium text-story hover:bg-field ${className}`}
      {...props}
    >
      <Icon name={icon} />
      {children}
    </button>
  );
}

const icons = {
  plus: "M8 3v10M3 8h10",
  minus: "M3 8h10",
  remove: "M4 4l8 8M12 4l-8 8",
  up: "M4 10l4-4 4 4",
  down: "M4 6l4 4 4-4",
  right: "M6 4l4 4-4 4",
  left: "M10 4L6 8l4 4",
  undo: "M6 3L3 6l3 3M3 6h6a4 4 0 010 8H6",
  redo: "M10 3l3 3-3 3M13 6H7a4 4 0 000 8h3",
  grip: "M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01",
  search: "M7 2.5a4.5 4.5 0 100 9 4.5 4.5 0 000-9M10.5 10.5L14 14",
  copy: "M6 6h7v7H6zM10 3H3v7",
  delete: "M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 8.5h6l.5-8.5",
};

export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg viewBox="0 0 16 16" className="size-4 shrink-0" aria-hidden="true">
      <path
        d={icons[name]}
        fill="none"
        stroke="currentColor"
        strokeWidth={name === "grip" ? 2 : 1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface IconButtonProps extends ButtonProps {
  icon: keyof typeof icons;
  label: string;
}

export function IconButton({ icon, label, className = "", ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`grid size-8 shrink-0 place-items-center rounded-[3px] text-muted hover:bg-field hover:text-ink disabled:opacity-40 disabled:hover:bg-transparent ${className}`}
      {...props}
    >
      <Icon name={icon} />
    </button>
  );
}

interface DialogProps {
  title: string;
  children: ReactNode;
  onClose: () => void;
  /** Cannot be closed now, because something is going on. */
  isBusy?: boolean;
}

export function Dialog({ title, children, onClose, isBusy = false }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className="m-auto w-[460px] rounded-[3px] bg-paper p-5 text-ink shadow-xl backdrop:bg-veil"
      onClose={(event) => {
        // Escape closes it without asking.
        if (isBusy) event.currentTarget.showModal();
        else onClose();
      }}
    >
      <h2 id={titleId} className="text-xl font-semibold">
        {title}
      </h2>
      {children}
    </dialog>
  );
}
