import type { IDisposable, IMarker, Terminal } from "@xterm/xterm";
import { readBuffer } from "./bufferText.ts";

export type PromptState = "starting" | "ready" | "typing" | "busy";

/** Reports the terminal sends by itself: focus changes and cursor positions. */
const AUTOMATIC_INPUT = /^\x1b\[(?:[IO]|\d+;\d+R)$/;

/**
 * Follows whether PowerShell is waiting at an empty prompt, using the marks from
 * shell_integration.ps1. Commands from buttons are sent only in that state, so
 * they cannot end up inside a running program or a half-typed line.
 */
export function trackPrompt(term: Terminal, onFolder: (folder: string | null) => void) {
  let state: "starting" | "prompt" | "busy" = "starting";
  let input: { marker: IMarker; column: number } | undefined;
  let typed = false;

  const handlers: IDisposable[] = [
    term.parser.registerOscHandler(133, (data) => {
      if (data.startsWith("B")) {
        input?.marker.dispose();
        input = { marker: term.registerMarker(0), column: term.buffer.normal.cursorX };
        state = "prompt";
        typed = false;
      } else if (data.startsWith("C")) {
        state = "busy";
      }
      return false; // Command output tracking reads these marks as well.
    }),
    term.parser.registerOscHandler(9, (data) => {
      if (!data.startsWith("9;")) return false;
      onFolder(data.slice(2) || null);
      return true;
    }),
  ];

  const hasText = () => {
    if (!typed || !input) return false;
    if (input.marker.isDisposed) return true; // The screen was cleared: assume so.
    const buffer = term.buffer.normal;
    const start = { row: input.marker.line, column: input.column };
    return readBuffer(buffer, start, { row: buffer.length, column: 0 }).trim() !== "";
  };

  return {
    read: (): PromptState => {
      if (state !== "prompt") return state;
      return hasText() ? "typing" : "ready";
    },
    /** Call for everything sent to the shell. Enter always leaves the prompt. */
    noteInput: (data: string) => {
      if (AUTOMATIC_INPUT.test(data)) return;
      typed = true;
      if (state === "prompt" && data.includes("\r")) state = "busy";
    },
    dispose: () => handlers.forEach((handler) => handler.dispose()),
  };
}
