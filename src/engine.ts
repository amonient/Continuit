import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";

/** Mirrors `EngineInfo` in crates/continuit-core. */
export interface EngineInfo {
  version: string;
}

export type EngineStatus =
  | { state: "starting" }
  | { state: "ready"; info: EngineInfo }
  | { state: "unavailable" };

export function useEngineStatus(): EngineStatus {
  const [status, setStatus] = useState<EngineStatus>({ state: "starting" });

  useEffect(() => {
    let current = true;
    // The async wrapper also catches the error thrown outside the desktop app.
    (async () => invoke<EngineInfo>("engine_info"))().then(
      (info) => current && setStatus({ state: "ready", info }),
      () => current && setStatus({ state: "unavailable" }),
    );
    return () => {
      current = false;
    };
  }, []);

  return status;
}
