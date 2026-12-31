import type { EngineStatus } from "../engine";

export function StatusBar({ engine }: { engine: EngineStatus }) {
  return (
    <footer className="col-span-3 flex items-center justify-between border-t border-line px-4 text-[15px] text-muted">
      <span>No scenes to check</span>
      <span role="status">{describe(engine)}</span>
    </footer>
  );
}

function describe(engine: EngineStatus): string {
  switch (engine.state) {
    case "starting":
      return "Starting story engine";
    case "ready":
      return `Story engine ${engine.info.version} ready`;
    case "unavailable":
      return "Story engine unavailable. Restart Continuit.";
  }
}
