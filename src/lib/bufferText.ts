import { readTitle, trackSubmissions } from "./claudeReply.ts";
import type { IBuffer, IBufferLine, IDisposable, IMarker, Terminal } from "@xterm/xterm";

interface Position {
  row: number;
  column: number;
}

/**
 * A wide character that does not fit at the end of a row moves to the next one
 * and leaves a gap. xterm.js leaves the cell empty, while ConPTY writes a space.
 * That space looks like a typed one, so it counts as a gap only between two wide
 * characters, where typed spaces are rare.
 */
function endsWithPadding(line: IBufferLine, next: IBufferLine): boolean {
  const last = line.getCell(line.length - 1);
  if (last?.getWidth() !== 1 || next.getCell(0)?.getWidth() !== 2) return false;
  const followsWide = line.getCell(line.length - 2)?.getWidth() === 0;
  return last.getChars() === "" || (last.getChars() === " " && followsWide);
}

/**
 * Reads plain text from the terminal buffer, up to but not including `end`.
 * Colours are stored separately from characters, so no escape codes appear.
 */
export function readBuffer(buffer: IBuffer, start: Position, end: Position): string {
  let text = "";
  for (let row = start.row; row <= end.row; row++) {
    const line = buffer.getLine(row);
    if (!line) break;
    const next = row < end.row ? buffer.getLine(row + 1) : undefined;
    const wraps = next?.isWrapped ?? false;
    let part = line.translateToString(
      !wraps,
      row === start.row ? start.column : 0,
      row === end.row ? end.column : undefined,
    );
    if (next && wraps && endsWithPadding(line, next)) part = part.slice(0, -1);
    text += wraps ? part : `${part}\r\n`;
  }
  return text.replace(/\s+$/, "");
}

export function readAll(buffer: IBuffer): string {
  return readBuffer(buffer, { row: 0, column: 0 }, { row: buffer.length, column: 0 });
}

export type CommandOutput =
  | { state: "none" }
  | { state: "cleared" }
  | { state: "found"; text: string; truncated: boolean };

interface Mark {
  /** Undefined when the position is the top of the buffer. */
  marker: IMarker | undefined;
  rowsBelow: number;
  column: number;
}

/** One command typed at the prompt. */
export interface Command {
  /** The number shell_integration.ps1 gave it. */
  run: number;
  /** Whether it is known to run Claude Code. */
  claude: boolean;
  /** Whether it took typed input, as Claude Code does and `claude --help` does not. */
  interactive: boolean;
  running: boolean;
  /** When it started, from `performance.now()` like every time here, because the clock can be changed. */
  startedAt: number;
  /** When Enter was last pressed in it. */
  submittedAt: number;
  /** When Enter was last pressed in it on what may have been a prompt. */
  promptedAt: number;
  /** Whether Claude works, according to the terminal's title, since when, and when it last started to. */
  title?: { busy: boolean; since: number; busyAt: number };
}

interface Listeners {
  /** A program whose command does not mention Claude Code started to take input. */
  onInteractive?: (command: Command) => void;
  onFinished?: (command: Command) => void;
}

/**
 * Follows the OSC 133 marks sent by shell_integration.ps1. `read` returns the
 * output of the command that finished most recently, and `command` describes the
 * command that a copy is about.
 */
export function trackCommandOutput(
  term: Terminal,
  { onInteractive, onFinished }: Listeners = {},
): IDisposable & {
  read: () => CommandOutput;
  command: () => Command | undefined;
  noteInput: (data: string) => void;
} {
  let started: Mark | undefined;
  let finished: { start: Mark; end: Mark } | undefined;
  let current: Command | undefined;
  let last: Command | undefined;
  let submissions = trackSubmissions();

  const mark = (): Mark => ({
    marker: term.registerMarker(0),
    rowsBelow: 0,
    column: term.buffer.normal.cursorX,
  });

  const handler = term.parser.registerOscHandler(133, (data) => {
    if (data.startsWith("C")) {
      started?.marker?.dispose();
      started = mark();
      submissions = trackSubmissions();
      current = {
        run: Number(/;run=(\d+)/.exec(data)?.[1] ?? 0),
        claude: data.includes(";claude=1"),
        interactive: false,
        running: true,
        startedAt: performance.now(),
        submittedAt: 0,
        promptedAt: 0,
      };
    } else if (data.startsWith("D") && started) {
      finished?.start.marker?.dispose();
      finished?.end.marker?.dispose();
      finished = { start: started, end: mark() };
      started = undefined;
      last = current;
      current = undefined;
      if (last) {
        last.running = false;
        onFinished?.(last);
      }
    }
    return true;
  });

  // Programs that take typed text turn on bracketed paste (2004), and turn it off
  // when they exit. PowerShell and ordinary commands do not.
  const modeHandler = term.parser.registerCsiHandler({ prefix: "?", final: "h" }, (params) => {
    if (current && params.includes(2004)) {
      current.interactive = true;
      if (!current.claude) onInteractive?.(current);
    }
    return false; // xterm.js still sets the mode.
  });

  // Also finds Claude Code behind a script or on another computer.
  const titleHandler = term.onTitleChange((title) => {
    if (!current) return;
    const { claude, busy } = readTitle(title);
    if (claude) current.claude = true;
    if (busy !== undefined && busy !== current.title?.busy) {
      const since = performance.now();
      current.title = { busy, since, busyAt: busy ? since : (current.title?.busyAt ?? 0) };
    }
  });

  // When a running command clears the screen, its output starts again from the
  // top, so mark the row above. ConPTY sends `cls` as line erases, a move to the
  // top and "clear scrollback" (3); other programs send "clear screen" (2).
  const clearHandler = term.parser.registerCsiHandler({ final: "J" }, (params) => {
    const { baseY, cursorY } = term.buffer.normal;
    if (started && term.buffer.active.type === "normal") {
      const movedAboveStart = baseY + cursorY < (started.marker?.line ?? 0);
      if (params[0] === 2 || (params[0] === 3 && movedAboveStart)) {
        started.marker?.dispose();
        const marker = baseY > 0 ? term.registerMarker(-cursorY - 1) : undefined;
        started = { marker, rowsBelow: 1, column: 0 };
      }
    }
    return false; // xterm.js still does the clearing.
  });

  return {
    dispose: () => {
      handler.dispose();
      clearHandler.dispose();
      modeHandler.dispose();
      titleHandler.dispose();
    },
    command: () => (current?.interactive || current?.claude ? current : last),
    noteInput: (data) => {
      if (!current) return;
      submissions.note(data, performance.now());
      Object.assign(current, submissions.read());
    },
    read: () => {
      if (!finished) return { state: "none" };
      const { start, end } = finished;
      if (!end.marker || end.marker.isDisposed) return { state: "cleared" };
      const buffer = term.buffer.normal;
      const kept = start.marker && !start.marker.isDisposed ? start.marker : undefined;
      // Output longer than the scrollback pushes its own start out.
      const truncated = !kept && buffer.length >= term.rows + (term.options.scrollback ?? 0);
      const text = readBuffer(
        buffer,
        kept ? { row: kept.line + start.rowsBelow, column: start.column } : { row: 0, column: 0 },
        { row: end.marker.line, column: end.column },
      );
      return { state: "found", text, truncated };
    },
  };
}
