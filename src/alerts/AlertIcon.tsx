import type { Severity } from "./model";

const looks = {
  // Different shapes, so that nobody has to go by the colour.
  broken: { shape: "M5.2 1h5.6L15 5.2v5.6L10.8 15H5.2L1 10.8V5.2z", color: "text-broken" },
  warning: { shape: "M8 1.3 15.4 14.5H.6z", color: "text-warning" },
  fine: { shape: "M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1", color: "text-story" },
  unproven: { shape: "M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1", color: "text-muted" },
};

const marks = {
  broken: "M8 4.2v4.4M8 11.5h.01",
  warning: "M8 6v3.9M8 12.2h.01",
  fine: "M5 8.3l2.1 2.1L11 6",
};

interface Props {
  kind: Severity | "fine" | "unproven";
  /** Read out loud, and shown on hover. Left out where the text says it. */
  label?: string;
  className?: string;
}

export function AlertIcon({ kind, label, className = "size-4" }: Props) {
  const { shape, color } = looks[kind];
  const isQuestion = kind === "unproven";
  return (
    <svg
      viewBox="0 0 16 16"
      className={`shrink-0 ${color} ${className}`}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={!label}
    >
      {label && <title>{label}</title>}
      <path
        d={shape}
        fill={isQuestion ? "var(--color-paper)" : "currentColor"}
        stroke="currentColor"
        strokeWidth={isQuestion ? 1.5 : 1}
        strokeLinejoin="round"
      />
      {kind === "unproven" ? (
        <path
          d="M6 6.3a2 2 0 1 1 2.9 1.8c-.6.3-.9.7-.9 1.3M8 11.6h.01"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      ) : (
        <path
          d={marks[kind]}
          fill="none"
          stroke="var(--color-paper)"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
