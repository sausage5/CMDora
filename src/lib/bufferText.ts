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

/**
 * Follows the OSC 133 marks sent by shell_integration.ps1. `read` returns the
 * output of the command that finished most recently.
 */
export function trackCommandOutput(term: Terminal): IDisposable & { read: () => CommandOutput } {
  let started: Mark | undefined;
  let finished: { start: Mark; end: Mark } | undefined;

  const mark = (): Mark => ({
    marker: term.registerMarker(0),
    rowsBelow: 0,
    column: term.buffer.normal.cursorX,
  });

  const handler = term.parser.registerOscHandler(133, (data) => {
    if (data.startsWith("C")) {
      started?.marker?.dispose();
      started = mark();
    } else if (data.startsWith("D") && started) {
      finished?.start.marker?.dispose();
      finished?.end.marker?.dispose();
      finished = { start: started, end: mark() };
      started = undefined;
    }
    return true;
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
