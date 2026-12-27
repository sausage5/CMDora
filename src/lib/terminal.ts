import { Channel, invoke } from "@tauri-apps/api/core";
import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Terminal } from "@xterm/xterm";
import { readAll, trackCommandOutput } from "./bufferText.ts";
import { changeFolderCommand } from "./commands.ts";
import type { Theme } from "./config.ts";
import { trackPrompt, type PromptState } from "./promptState.ts";
import { createSerialSender } from "./serialSender.ts";
import { clipboardShortcut } from "./shortcuts.ts";
import { contrast, terminalThemes } from "./themes.ts";

export type TerminalStatus =
  | { state: "starting" }
  | { state: "running"; shell: string; pid: number | null }
  | { state: "exited"; shell: string; code: number }
  | { state: "failed"; message: string };

export interface Notice {
  kind: "success" | "info" | "error";
  text: string;
}

export interface TerminalHandle {
  focus: () => void;
  copySelection: () => void;
  copyOutput: () => void;
  copyAll: () => void;
  clear: () => void;
  setTheme: (theme: Theme) => void;
  /** Explains why a command cannot run now, and returns false if so. */
  checkReady: () => boolean;
  /** Types one command at the prompt and runs it. Does nothing if not ready. */
  run: (command: string) => void;
  changeFolder: (folder: string) => boolean;
  /** Ends the session and removes the view. */
  dispose: () => void;
}

interface TerminalOptions {
  theme: Theme;
  /** Where the session starts. Null means the home folder. */
  folder: string | null;
  onStatus: (status: TerminalStatus) => void;
  onNotice: (notice: Notice) => void;
  /** The shell's current folder, or null when it is not in the file system. */
  onFolder: (folder: string | null) => void;
}

const NOT_READY: Record<Exclude<PromptState, "ready">, string> = {
  starting: "PowerShell is still starting. Try again in a moment.",
  typing: "There is unfinished text at the prompt. Run it or clear it first.",
  busy: "The terminal is busy. Wait for the running program, or press Ctrl+C to stop it.",
};

interface StartInfo {
  id: number;
  pid: number | null;
  shell: string;
  folderFound: boolean;
  windowsBuild: number;
}

/** Must stay well below MAX_UNACKED_BYTES in src-tauri/src/terminal.rs. */
const ACK_BATCH_BYTES = 128 * 1024;

/** Lets a window drag or sidebar animation finish, so the shell redraws once. */
const RESIZE_DELAY_MS = 80;

/**
 * Shows a new PowerShell session in `container`.
 */
export function openTerminal(
  container: HTMLElement,
  { theme, folder, onStatus, onNotice, onFolder }: TerminalOptions,
): TerminalHandle {
  let disposed = false;
  let ended = false;
  const report = (status: TerminalStatus) => {
    if (!disposed) onStatus(status);
  };

  const term = new Terminal({
    allowProposedApi: true, // Needed for `unicode` below.
    cursorBlink: true,
    fontFamily: '"Cascadia Mono", "Cascadia Code", Consolas, monospace',
    fontSize: 14,
    lineHeight: 1.2,
    scrollback: 10_000,
    theme: terminalThemes[theme],
    minimumContrastRatio: contrast[theme],
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  // ConPTY counts emoji as two columns. The default table counts one, which
  // would misplace the cursor and break lines in the wrong place.
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = "11";
  term.open(container);
  fit.fit();
  const commandOutput = trackCommandOutput(term);
  const prompt = trackPrompt(term, onFolder);

  const copy = async (text: string, success: Notice) => {
    try {
      await writeText(text);
      onNotice(success);
    } catch (error) {
      onNotice({ kind: "error", text: `Could not copy. ${String(error)}` });
    }
  };
  const copySelection = (hint = "") => {
    const text = term.getSelection();
    if (text.trim()) void copy(text, { kind: "success", text: `Selection copied.${hint}` });
    else onNotice({ kind: "info", text: "Select some text to copy first." });
  };
  const copyOutput = () => {
    const output = commandOutput.read();
    if (output.state === "none") {
      onNotice({ kind: "info", text: "No command has finished yet." });
    } else if (output.state === "cleared") {
      onNotice({ kind: "info", text: "The last output was cleared from the terminal." });
    } else if (!output.text.trim()) {
      onNotice({ kind: "info", text: "The last command had no output." });
    } else {
      void copy(output.text, {
        kind: "success",
        text: output.truncated
          ? "Output copied, except the start, which is no longer in the terminal."
          : "Output copied.",
      });
    }
  };
  const copyAll = () => {
    const text = readAll(term.buffer.active);
    if (text) void copy(text, { kind: "success", text: "Terminal contents copied." });
    else onNotice({ kind: "info", text: "The terminal is empty." });
  };
  const paste = async () => {
    try {
      const text = await readText();
      if (!disposed && !ended) term.paste(text);
    } catch (error) {
      onNotice({ kind: "error", text: `Could not paste. ${String(error)}` });
    }
  };

  // Holding Ctrl+C to copy must not go on to interrupt the running command.
  let heldAfterCopy = false;
  term.attachCustomKeyEventHandler((event) => {
    const action = clipboardShortcut(event);
    if (!action) return true;
    if (!event.repeat) heldAfterCopy = false;
    if (action === "copy-or-interrupt" && !heldAfterCopy) {
      // Without a visible selection this is a normal interrupt for xterm.js.
      if (!term.getSelection().trim()) return true;
      copySelection(" Press Ctrl+C again to interrupt.");
      // Cleared even if copying fails, so the next Ctrl+C always interrupts.
      term.clearSelection();
      heldAfterCopy = true;
    } else if (!event.repeat) {
      if (action === "copy") copySelection();
      else if (action === "paste") void paste();
    }
    event.preventDefault();
    return false;
  });

  const onExit = new Channel<number>();
  const onOutput = new Channel<ArrayBuffer>();
  report({ state: "starting" });
  const session = invoke<StartInfo>("terminal_start", {
    cols: term.cols,
    rows: term.rows,
    folder,
    onOutput,
    onExit,
  });

  const onSendError = (error: unknown) => {
    // Input can race with the shell exiting; the exit itself is reported.
    if (!disposed && !ended) console.error(error);
  };
  const call = async (command: string, args: Record<string, unknown>) => {
    const { id } = await session;
    if (!ended) await invoke(command, { id, ...args });
  };
  const sendInput = createSerialSender<string>(
    (data) => call("terminal_write", { data }),
    (pending, next) => pending + next,
    onSendError,
  );
  const sendSize = createSerialSender<{ cols: number; rows: number }>(
    (size) => call("terminal_resize", size),
    (_, latest) => latest,
    onSendError,
  );
  const sendAck = createSerialSender<number>(
    (bytes) => call("terminal_ack", { bytes }),
    (pending, next) => pending + next,
    onSendError,
  );

  let drawn = 0;
  onOutput.onmessage = (chunk) => {
    if (disposed) return;
    const bytes = new Uint8Array(chunk);
    term.write(bytes, () => {
      drawn += bytes.length;
      if (drawn >= ACK_BATCH_BYTES) {
        sendAck(drawn);
        drawn = 0;
      }
    });
  };

  term.onData((data) => {
    prompt.noteInput(data);
    sendInput(data);
  });
  term.onResize(({ cols, rows }) => sendSize({ cols, rows }));

  session.then(
    ({ shell, pid, folderFound, windowsBuild }) => {
      if (disposed) return;
      term.options.windowsPty = { backend: "conpty", buildNumber: windowsBuild };
      report({ state: "running", shell, pid });
      if (!folderFound) {
        onNotice({
          kind: "error",
          text: `The project folder ${folder} was not found, so the terminal started in your home folder.`,
        });
      }
      term.focus();
    },
    (error: unknown) => report({ state: "failed", message: String(error) }),
  );
  onExit.onmessage = async (code) => {
    // The shell can exit before the start call has returned.
    const { shell } = await session;
    ended = true;
    if (disposed) return;
    term.options.disableStdin = true;
    term.options.cursorBlink = false;
    report({ state: "exited", shell, code });
  };

  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  const observer = new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      // Minimising reports a zero size, which must not reach the shell.
      if (container.clientWidth > 0 && container.clientHeight > 0) fit.fit();
    }, RESIZE_DELAY_MS);
  });
  observer.observe(container);

  const checkReady = () => {
    const state = prompt.read();
    if (!ended && state === "ready") return true;
    const text =
      ended || state === "ready" ? "This session has ended. Start a new one first." : NOT_READY[state];
    onNotice({ kind: "info", text });
    return false;
  };
  const run = (command: string) => {
    if (!checkReady()) return false;
    prompt.noteInput(`${command}\r`);
    sendInput(`${command}\r`);
    term.scrollToBottom();
    return true;
  };
  const clear = () => {
    const clearScrollback = () => term.write("\x1b[3J");
    const state = prompt.read();
    if (ended) {
      term.write("\x1b[H\x1b[2J\x1b[3J");
    } else if (state === "ready" || state === "typing") {
      // PowerShell clears its own screen, which keeps unfinished text and stays
      // in step with ConPTY. The scrollback exists only in xterm.js.
      const redrawn = term.onWriteParsed(() => {
        redrawn.dispose();
        clearScrollback();
      });
      sendInput("\x0c");
    } else {
      clearScrollback();
      onNotice({ kind: "info", text: "Scrollback cleared. The running program keeps its screen." });
    }
  };

  return {
    clear,
    checkReady,
    run,
    changeFolder: (target) => run(changeFolderCommand(target)),
    setTheme: (next) => {
      term.options.theme = terminalThemes[next];
      term.options.minimumContrastRatio = contrast[next];
    },
    focus: () => term.focus(),
    copySelection: () => copySelection(),
    copyOutput,
    copyAll,
    dispose: () => {
      disposed = true;
      observer.disconnect();
      clearTimeout(resizeTimer);
      commandOutput.dispose();
      prompt.dispose();
      term.dispose();
      session.then(({ id }) => invoke("terminal_stop", { id })).catch(() => {
        // Nothing to stop: the session never started, which was already reported.
      });
    },
  };
}
