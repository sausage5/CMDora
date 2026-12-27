# Architecture

## Responsibilities

- **Rust (`src-tauri/src/terminal.rs`)** owns every process: starting, input, output, resizing, stopping and exit detection. It does not depend on Tauri, so tests run it directly.
- **Tauri commands (`src-tauri/src/lib.rs`)** connect that module to the window.
- **`src/lib/terminal.ts`** connects xterm.js to those commands.
- **React components** draw the layout and session status. They never handle terminal data.

## Decision: portable-pty for ConPTY

Reviewed December 2026.

| Option | Outcome |
| --- | --- |
| `portable-pty` 0.9 | Chosen. WezTerm's ConPTY layer, widely used, active repository. |
| `tauri-plugin-pty` | Wraps the same crate but hides the lifecycle and flow control. |
| `conpty` | No release since 2024. |
| `windows` crate directly | Means maintaining our own unsafe process code. |

Known issue: in 0.9.0 the killer returned by `clone_killer` reports an error when it succeeds. It is fixed upstream but was unreleased at review time. CMDora ignores that result and relies on the thread that waits for the process.

## Behaviour worth knowing

- **Exit order.** ConPTY keeps its output pipe open after the shell exits. CMDora closes the pseudoconsole, drains the remaining output, then reports the exit.
- **Flow control.** Rust stops reading when 1 MB is waiting to be drawn, and xterm.js acknowledges what it has drawn. Heavy output slows the command instead of freezing the window.
- **Input order.** Backend calls run in parallel, so `serialSender.ts` sends one at a time and merges what queues up.
- **Ctrl+C.** Some launchers, including Git Bash, start programs with Ctrl+C ignored, and child processes inherit that. CMDora clears it before starting a shell.
- **Keyboard focus.** Clicks outside the terminal must not take focus from it, or Ctrl+C goes nowhere. `App.tsx` handles this for the whole window. Unavailable buttons use `aria-disabled`, because the browser hides clicks on `disabled` ones.
- **Ctrl+C and selections.** With text selected, Ctrl+C copies and always clears the selection, so the next press interrupts. With no selection it goes straight to the shell.
- **Command output marks.** `shell_integration.ps1` runs after the user's profile and wraps the prompt to send OSC 133 marks. `bufferText.ts` uses them to find the last command's output.
- **Clipboard.** Access goes through the official Tauri plugin, limited to plain text in `capabilities/default.json`. Failures appear as a notification.
- **Running commands.** Buttons type a command at the prompt of the existing session. `promptState.ts` uses the prompt marks to allow this only at an empty prompt. Otherwise the text could reach a running program or join a half-typed line.
- **Destructive commands.** `isRisky` in `commands.ts` spots common ones and asks first. It is a safety net, not a guarantee.
- **Folders.** The prompt reports the current folder with OSC 9;9. Choosing a folder sends a visible, quoted `Set-Location`, so the session is kept.
- **Settings.** One JSON file. `config.rs` replaces it in a single step, and `config.ts` checks every value. Invalid entries are skipped after the original is copied to `settings.backup.json`. Icons are stored as names from the fixed list in `icons.ts`. If the file cannot be read at all, nothing is saved, so it is never replaced by defaults.
- **Settings versions.** Files without a `version` are version 1. They are copied to `settings.v1.json`, then saved as version 2, which adds `categories` and `toolbar`. The default categories use the version 1 ids, so commands stay where they were.
- **Commands and the toolbar.** `workspace.ts` holds categories, commands and toolbar items. A toolbar item refers to a command by id, so there is one definition for both places. A command whose category is missing moves to Uncategorized instead of being lost.
- **Opening files and folders.** `open.rs` accepts only full paths that exist, then the official opener plugin hands them to Windows. The page cannot call the plugin directly. Files that run as programs need confirmation.
- **Drag and drop.** `useDragSort.ts` uses pointer events, because Tauri handles native file drops itself and that disables the browser's version. Arrow keys on a handle do the same.
- **Character widths.** ConPTY counts emoji as two columns, so xterm.js uses its Unicode 11 table. The two must agree or lines break in the wrong place.
- **Resizing.** The terminal resizes once movement stops, so PowerShell redraws once per sidebar change or window drag.
- **Stopping.** Closing the pseudoconsole ends the console programs attached to it. This happens on restart, page reload and window close.
- **Content security policy.** Tauri's rewriting is off for `style-src` only, because xterm.js adds style elements at runtime.
