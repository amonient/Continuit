export function TopBar() {
  return (
    <header className="col-span-3 flex items-center gap-6 border-b border-line px-4">
      <div className="flex items-center gap-2.5 text-navy">
        <Logo />
        <h1 className="text-2xl font-semibold">Continuit</h1>
      </div>
      <p className="text-muted">No project open</p>
      <button
        type="button"
        disabled
        title="Open a project to export it"
        className="ml-auto h-[38px] rounded-[3px] bg-navy px-4 font-semibold text-white hover:bg-navy-hover disabled:bg-field disabled:text-muted"
      >
        Export
      </button>
    </header>
  );
}

/** One path splitting into two: the same mark as the app icon. */
function Logo() {
  return (
    <svg viewBox="0 0 24 24" className="size-7" aria-hidden="true">
      <path
        d="M5 12h4c4 0 4-6 8-6h2M9 12c4 0 4 6 8 6h2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      />
      <circle cx="4.5" cy="12" r="3.5" fill="currentColor" />
      <circle cx="19.5" cy="6" r="3" fill="currentColor" />
      <circle cx="19.5" cy="18" r="3" fill="currentColor" />
    </svg>
  );
}
