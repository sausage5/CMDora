# CMDora

CMDora is a lightweight Windows terminal for developers, with one-click buttons for the commands you run most. It runs a real PowerShell session, and comes with buttons for Git and [Claude Code](https://claude.com/claude-code) that you can change, remove or add to.

![CMDora showing git status and git log, with command buttons in the sidebar and toolbar](docs/images/main.png)

## Features

- **Real PowerShell.** Uses PowerShell 7 if it is installed, otherwise the Windows PowerShell included with Windows. Interactive programs such as Claude Code work.
- **Command sidebar.** Run commands with a click, and organize them into your own categories. The sidebar can be expanded, compact or hidden.
- **Custom toolbar.** Press **+** to add commands, folders, files and built-in actions. Drag to reorder, and right-click to edit or remove.
- **Copy output.** Copy the selection, the last command's output or everything. In Claude Code, copy its latest response.
- **Project folder.** Switch the terminal to another folder without starting a new session.
- **Dark and light themes.**

| Customize the toolbar | Manage commands |
| --- | --- |
| ![Dialog for adding and arranging toolbar items](docs/images/toolbar.png) | ![Dialog listing commands by category](docs/images/commands.png) |

### Keyboard shortcuts

| Keys | Action |
| --- | --- |
| Ctrl+C | Copy the selected text. With nothing selected, interrupt the running command. |
| Ctrl+Shift+C | Copy the selected text |
| Ctrl+V | Paste |

### How commands run

- A button runs its command only at an empty PowerShell prompt, so a click never types into a running program.
- CMDora asks first for common destructive commands, such as `Remove-Item` and `git reset --hard`. It recognizes known patterns, so treat this as a safety net and not a guarantee.

### Copying Claude Code's responses

**Copy output** copies Claude's latest finished response as Markdown. If CMDora cannot be sure which response is the latest, it says so and copies nothing. Claude's own `/copy` command always works.

- It needs Claude Code 2.1.280 or later, and 2.1.335 or later to notice interruptions.
- CMDora confirms that a response is final from the window title Claude sets, or else from the file Claude keeps of the session. With titles turned off, or slow `Stop` hooks of your own, only that file can confirm it. A future Claude version may change its format, and copying is then refused in those cases.
- After you enter a command such as `/model`, copying waits for Claude's next response.
- Only Claude's final message is copied, not what it wrote before using a tool.
- Claude sessions in the background, on another computer or in WSL are not supported.
- To make this work, CMDora loads a small plugin into Claude sessions started in its terminals. Your Claude settings are not changed. If your organization does not allow such plugins, CMDora leaves it out so that Claude can start.
- To turn it off, set **Copy output in Claude** to **Off** in CMDora's settings. This stops it at once. After turning it on, start Claude again.

See [Privacy](#privacy) for what is stored.

### Current limits

- One terminal session per window. There are no tabs or split panes.
- Only PowerShell is supported.
- There are no automatic updates.

## Installation

Download `CMDora_0.1.2_x64-setup.exe` from this repository's Releases page and run it. It installs for your Windows account only.

The installer is not code-signed, so Windows may show a warning before it runs. You can also [build CMDora yourself](#build).

### Requirements

- 64-bit (x64) Windows. CMDora has been tested only on Windows 11. It relies on ConPTY, which needs Windows 10 version 1809 or later, but Windows 10 has not been tested.
- The Microsoft Edge WebView2 runtime. It is included with Windows 11, and the installer downloads it if it is missing.
- Git and Claude Code are optional and installed separately. Their buttons need them.

## Settings

Settings and commands are saved in `%APPDATA%\app.cmdora.terminal\settings.json`. Set the `CMDORA_CONFIG_DIR` environment variable to use another folder.

## Privacy

To copy Claude Code's responses, CMDora saves them on your computer for a short time.

- **What:** the text of Claude's latest finished response in each terminal, where Claude keeps the file of that session, and when a prompt or response came. Your prompts, files and the rest of the conversation are not saved.
- **What is only read:** when you click **Copy output**, CMDora may read the end of the file in which Claude keeps the session, to check that the response is the last one. It saves nothing from it and never changes it.
- **Where:** `%LOCALAPPDATA%\app.cmdora.terminal\claude`, in files that are not encrypted. Only your Windows account and Windows itself have access. Administrators, and other programs you run, can still get to them.
- **How long:** a new prompt or response replaces the previous one. The files are deleted when the terminal ends, the page reloads or CMDora closes.
- **After a crash or a sudden shutdown:** the files stay until you next start CMDora, which deletes them. If you do not plan to start it again, delete the folder yourself. Deleted files are not wiped, so recovery tools may still find them.
- **If another program keeps a file open:** it is deleted later, with the next prompt or response, when the terminal ends, or at the latest when CMDora next starts.

Turning **Copy output in Claude** off stops this at once. Claude Code keeps its own history separately.

CMDora has no telemetry and makes no network requests of its own. Commands you run can use the network as usual, and the WebView2 runtime is a separate Microsoft component with its own behaviour.

## Development

You need:

- Node.js 22.18 or later
- Rust 1.101 or later, from [rustup.rs](https://rustup.rs)
- Visual Studio Build Tools with the "Desktop development with C++" workload

Clone the repository, then run these in its folder:

| Command | Purpose |
| --- | --- |
| `npm ci` | Install the frontend packages |
| `npm run tauri dev` | Run with live reload |
| `npm run typecheck` | Check types |
| `npm test` | Run the frontend tests |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Run the Rust tests, which start real PowerShell sessions |

### Build

```powershell
npm run tauri build
```

This creates `src-tauri\target\release\cmdora.exe` and an installer in `src-tauri\target\release\bundle\nsis`.

### Technology

- [Tauri 2](https://tauri.app) and Rust for the app and its processes
- [portable-pty](https://crates.io/crates/portable-pty) for Windows ConPTY
- [React](https://react.dev), TypeScript, [Tailwind CSS](https://tailwindcss.com) and Vite for the interface
- [xterm.js](https://xtermjs.org) for the terminal display, and [Lucide](https://lucide.dev) for icons

[docs/architecture.md](docs/architecture.md) explains how it works and why.

## Contributing

Bug reports, ideas and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md), and report security problems as described in [SECURITY.md](SECURITY.md).

## License

CMDora is available under the [MIT License](LICENSE). The software it includes keeps its own licenses, listed in [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).

CMDora is an independent project. It is not affiliated with or endorsed by Anthropic or Microsoft. Claude is a trademark of Anthropic, and Windows and PowerShell are trademarks of Microsoft.
