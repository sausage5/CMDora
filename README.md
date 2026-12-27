# CMDora

A lightweight Windows terminal, built with Tauri 2, React and xterm.js. It runs a real PowerShell session through Windows ConPTY.

- **Commands:** run Claude, Git and terminal commands from the sidebar, and add your own. Categories can be created, renamed, reordered, collapsed and deleted.
- **Toolbar:** press **+** to add commands, folders, files and built-in actions. Drag to reorder, and right-click to edit or remove.
- **Project folder:** switch the terminal to another folder without starting a new session.
- **Sidebar:** expanded, compact or hidden.
- **Copy:** the selection, the last command's output or everything.

Commands run only at an empty PowerShell prompt, so a click never types into a running program such as Claude.

Settings and commands are saved in `%APPDATA%\app.cmdora.terminal\settings.json`. Set `CMDORA_CONFIG_DIR` to use another folder.

## Requirements

- Windows 10 1809 or later, with the WebView2 runtime (included with Windows 11)
- Node.js 22.18 or later
- Rust 1.94 or later, from [rustup.rs](https://rustup.rs)
- Visual Studio Build Tools with the "Desktop development with C++" workload

## Commands

| Command | Purpose |
| --- | --- |
| `npm install` | Install frontend packages |
| `npm run tauri dev` | Run with live reload |
| `npm run tauri build` | Build the app and installer into `src-tauri/target/release` |
| `npm test` | Frontend tests |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Terminal tests, which start real PowerShell sessions |

See [docs/architecture.md](docs/architecture.md) for how it works and why.
