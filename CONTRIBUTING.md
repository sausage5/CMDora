# Contributing to CMDora

Thank you for helping. For anything larger than a small fix, please open an issue first so we can agree on the approach.

## Set up

Follow [Development](README.md#development) in the README. [docs/architecture.md](docs/architecture.md) explains how the parts fit together and why.

To keep your own CMDora settings separate while you work, use another settings folder:

```powershell
$env:CMDORA_CONFIG_DIR = "$env:TEMP\cmdora-dev"
npm run tauri dev
```

## Before you open a pull request

Run these checks:

```powershell
npm run typecheck
npm test
cd src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

Then try the change in the running app. Terminal behaviour, the clipboard and Ctrl+C are not fully covered by the automated tests.

## Guidelines

- Keep each pull request to one change.
- Commands run only after a clear user action, and only at an empty prompt. Do not bypass those checks.
- Explain what a new dependency is for and what license it has. Update `THIRD-PARTY-NOTICES.txt` when a package that ships in the app is added, removed or updated.
- Do not commit build output, installers, settings files or secrets.

By contributing, you agree that your work is available under the [MIT License](LICENSE).

## Release builds

`npm run tauri build` creates the executable and installer. The `trim-paths` setting in `src-tauri/Cargo.toml` keeps the Windows user name and folders of whoever built it out of the executable.

The installer includes `LICENSE` and `THIRD-PARTY-NOTICES.txt`. When publishing the executable on its own, publish both files with it.
