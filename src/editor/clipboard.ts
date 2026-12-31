import { useSyncExternalStore } from "react";
import type { Block } from "../story/model";
import { editor } from "./editor";

/** Copied blocks, and the project they are from: another has none of its IDs. */
let copied: { path: string; blocks: readonly Block[] } | null = null;
const listeners = new Set<() => void>();
const none: readonly Block[] = [];

export function copy(blocks: readonly Block[]) {
  copied = { path: editor.state.path, blocks };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The blocks that can be pasted here. */
export function useCopied(): readonly Block[] {
  return useSyncExternalStore(subscribe, () =>
    copied?.path === editor.state.path ? copied.blocks : none,
  );
}
