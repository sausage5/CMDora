# CMDora

CMDora is a lightweight Windows terminal for developers, with one-click buttons for the commands you run most. It runs a real PowerShell session, and comes with buttons for Git and [Claude Code](https://claude.com/claude-code) that you can change, remove or add to.

![CMDora showing git status and git log, with command buttons in the sidebar and toolbar](docs/images/main.png)

## Features

- **Real PowerShell.** Uses PowerShell 7 if it is installed, otherwise the Windows PowerShell included with Windows. Interactive programs such as Claude Code work.
- **Command sidebar.** Run commands with a click, and organize them into your own categories. The sidebar can be expanded, compact or hidden.
- **Custom toolbar.** Press **+** to add commands, folders, files and built-in actions. Drag to reorder, and right-click to edit or remove.
- **Copy output.** Copy the selection, the last command's output or everything.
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

### Current limits

- One terminal session per window. There are no tabs or split panes.
- Only PowerShell is supported.
- There are no automatic updates.

## Installation

Download `CMDora_0.1.1_x64-setup.exe` from this repository's Releases page and run it. It installs for your Windows account only.

The installer is not code-signed, so Windows may show a warning before it runs. You can also [build CMDora yourself](#build).

### Requirements

- 64-bit (x64) Windows. CMDora has been tested only on Windows 11. It relies on ConPTY, which needs Windows 10 version 1809 or later, but Windows 10 has not been tested.
- The Microsoft Edge WebView2 runtime. It is included with Windows 11, and the installer downloads it if it is missing.
- Git and Claude Code are optional and installed separately. Their buttons need them.

## Settings

Settings and commands are saved in `%APPDATA%\app.cmdora.terminal\settings.json`. Set the `CMDORA_CONFIG_DIR` environment variable to use another folder.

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
