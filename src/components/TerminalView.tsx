import { useEffect, useRef, type RefObject } from "react";
import type { Theme } from "../lib/config.ts";
import {
  openTerminal,
  type Notice,
  type TerminalHandle,
  type TerminalStatus,
} from "../lib/terminal.ts";

interface Props {
  status: TerminalStatus;
  /** Used when the session starts. Later changes do not restart it. */
  theme: Theme;
  folder: string | null;
  handle: RefObject<TerminalHandle | null>;
  /** Callbacks must be stable: a new function starts a new session. */
  copyClaude: () => boolean;
  onClaudeBlocked: () => void;
  onStatus: (status: TerminalStatus) => void;
  onNotice: (notice: Notice) => void;
  onFolder: (folder: string | null) => void;
  onRestart: () => void;
}

export function TerminalView(props: Props) {
  const { status, handle, copyClaude, onClaudeBlocked, onStatus, onNotice, onFolder, onRestart } = props;
  const container = useRef<HTMLDivElement>(null);
  const initial = useRef({ theme: props.theme, folder: props.folder });

  useEffect(() => {
    if (!container.current) return;
    const terminal = openTerminal(container.current, {
      ...initial.current,
      copyClaude,
      onClaudeBlocked,
      onStatus,
      onNotice,
      onFolder,
    });
    handle.current = terminal;
    return () => {
      handle.current = null;
      terminal.dispose();
    };
  }, [handle, copyClaude, onClaudeBlocked, onStatus, onNotice, onFolder]);

  return (
    <main className="flex min-w-0 flex-1 flex-col bg-screen">
      <div className="min-h-0 flex-1 py-3 pr-1 pl-4">
        <div ref={container} data-terminal className="h-full overflow-hidden" />
      </div>
      {(status.state === "exited" || status.state === "failed") && (
        <div
          role="status"
          data-session-ended
          className="flex items-center gap-4 border-t border-line bg-chrome px-4 py-2"
        >
          <p className="min-w-0 flex-1 select-text">
            {status.state === "exited"
              ? `${status.shell} ended with exit code ${status.code}.`
              : status.message}
          </p>
          <button
            type="button"
            autoFocus
            onClick={onRestart}
            className="rounded bg-gold px-3 py-1 font-medium text-screen hover:brightness-110"
          >
            Start new session
          </button>
        </div>
      )}
    </main>
  );
}
