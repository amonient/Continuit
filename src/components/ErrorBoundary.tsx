import { Component, type ReactNode } from "react";
import { editor, useEditor } from "../editor/editor";
import { close } from "../editor/session";
import { asFailure } from "../platform";
import { Button, PrimaryButton } from "./fields";

interface BoundaryProps {
  children: ReactNode;
  /** What is on show. Something else may well work, so it is tried again. */
  shown: readonly unknown[];
  fallback: (message: string, retry: () => void) => ReactNode;
}

/** React removes the whole app when drawing any of it fails, unless one of these is around it. */
class Boundary extends Component<BoundaryProps, { failed: { message: string } | null }> {
  override state = { failed: null as { message: string } | null };

  static getDerivedStateFromError(error: unknown) {
    return { failed: { message: asFailure(error).message } };
  }

  override componentDidUpdate(before: BoundaryProps, { failed }: Boundary["state"]) {
    // Not right after failing, or it would fail for ever.
    if (!failed || !this.state.failed) return;
    if (before.shown.some((part, index) => part !== this.props.shown[index])) this.retry();
  }

  retry = () => this.setState({ failed: null });

  override render() {
    const { failed } = this.state;
    return failed ? this.props.fallback(failed.message, this.retry) : this.props.children;
  }
}

/** What was chosen is often what fails, so it is let go of. */
function startOver(retry: () => void) {
  editor.select(null);
  editor.clearHighlight();
  retry();
}

function useShown() {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const highlight = useEditor((s) => s.highlight);
  return [project, selection, highlight];
}

/** Keeps the rest of the app when one pane fails. */
export function PaneBoundary({ children }: { children: ReactNode }) {
  return (
    <Boundary
      shown={useShown()}
      fallback={(message, retry) => (
        <div role="alert" className="min-w-0 overflow-y-auto border-l border-line bg-paper px-[18px] py-5">
          <h2 className="text-xl font-semibold">This part stopped working</h2>
          <p className="mt-2">
            Your story is still here. Choose something else, undo your last change, or try again.
          </p>
          <WhatFailed message={message} />
          <PrimaryButton className="mt-4" onClick={() => startOver(retry)}>
            Try again
          </PrimaryButton>
        </div>
      )}
    >
      {children}
    </Boundary>
  );
}

/** The last resort, when what fails is not in a pane. */
export function AppBoundary({ children }: { children: ReactNode }) {
  return (
    <Boundary
      shown={useShown()}
      fallback={(message, retry) => <AppFailed message={message} retry={retry} />}
    >
      {children}
    </Boundary>
  );
}

function AppFailed({ message, retry }: { message: string; retry: () => void }) {
  const isOpen = useEditor((s) => s.project !== null);
  const unsaved = useEditor((s) => (s.save.state === "failed" ? s.save.failure.message : null));
  return (
    <div role="alert" className="grid h-full place-content-center overflow-y-auto p-6">
      <div className="max-w-md">
        <h1 className="text-xl font-semibold">Continuit ran into a problem</h1>
        <p className="mt-2">
          {isOpen
            ? "Your story is still here. Try again, or close the project and open it again."
            : "Try again. If that does not help, restart Continuit."}
        </p>
        <WhatFailed message={message} />
        {unsaved !== null && <p className="mt-2">Your last changes are not saved. {unsaved}</p>}
        <div className="mt-4 flex gap-2">
          <PrimaryButton onClick={() => startOver(retry)}>Try again</PrimaryButton>
          {isOpen && <Button onClick={() => void close()}>Close project</Button>}
        </div>
      </div>
    </div>
  );
}

/** For when the author reports it. */
function WhatFailed({ message }: { message: string }) {
  return <p className="mt-2 text-muted select-text wrap-anywhere">What went wrong: {message}</p>;
}
