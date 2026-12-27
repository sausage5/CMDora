pub mod claude;
pub mod config;
pub mod open;
pub mod terminal;

use config::{BackupReason, ConfigStore};
use open::PathKind;
use std::path::PathBuf;
use tauri::{
    AppHandle, Manager, RunEvent, State,
    ipc::{Channel, InvokeResponseBody},
    webview::PageLoadEvent,
};
use tauri_plugin_opener::OpenerExt;
use terminal::{StartInfo, Terminals};

// These are `async` so that a slow pipe or process launch never blocks the UI
// thread. The frontend sends one write or resize at a time to keep them ordered.

#[tauri::command(async)]
#[allow(clippy::too_many_arguments)] // The page passes them by name.
fn terminal_start(
    app: AppHandle,
    terminals: State<'_, Terminals>,
    cols: u16,
    rows: u16,
    folder: Option<PathBuf>,
    copy_claude: bool,
    on_output: Channel<InvokeResponseBody>,
    on_exit: Channel<u32>,
) -> Result<StartInfo, String> {
    if let Ok(folder) = app.path().app_local_data_dir() {
        terminals.claude.enable(&folder.join("claude"), copy_claude);
    }
    terminals.start(
        cols,
        rows,
        folder,
        move |bytes| {
            on_output
                .send(InvokeResponseBody::Raw(bytes.to_vec()))
                .is_ok()
        },
        move |code| {
            // Fails only if the window is already gone.
            let _ = on_exit.send(code);
        },
    )
}

#[tauri::command(async)]
fn terminal_write(terminals: State<'_, Terminals>, id: u32, data: String) -> Result<(), String> {
    terminals.write(id, data.as_bytes())
}

#[tauri::command(async)]
fn terminal_resize(
    terminals: State<'_, Terminals>,
    id: u32,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    terminals.resize(id, cols, rows)
}

#[tauri::command(async)]
fn terminal_ack(terminals: State<'_, Terminals>, id: u32, bytes: usize) {
    terminals.ack(id, bytes);
}

#[tauri::command(async)]
fn terminal_stop(terminals: State<'_, Terminals>, id: u32) {
    terminals.stop(id);
}

/// Claude Code's latest response in one command of a terminal.
#[tauri::command(async)]
fn claude_reply(
    terminals: State<'_, Terminals>,
    id: u32,
    run: u32,
) -> Result<Option<claude::Reply>, String> {
    terminals.claude.read(id, run)
}

/// Turns copying Claude's responses on or off, from the next command on.
#[tauri::command(async)]
fn claude_turn(terminals: State<'_, Terminals>, on: bool) {
    terminals.claude.turn(on);
}

/// Whether Claude Code started in a terminal within the last `age` milliseconds and
/// still runs.
#[tauri::command(async)]
fn claude_runs(terminals: State<'_, Terminals>, id: u32, age: u64) -> bool {
    terminals.runs_claude(id, age)
}

fn config_store(app: &AppHandle) -> Result<ConfigStore, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Could not find the settings folder: {e}"))?;
    Ok(ConfigStore::new(dir))
}

#[tauri::command(async)]
fn config_load(app: AppHandle) -> Result<Option<String>, String> {
    config_store(&app)?.load()
}

#[tauri::command(async)]
fn config_save(app: AppHandle, text: String) -> Result<(), String> {
    config_store(&app)?.save(&text)
}

#[tauri::command(async)]
fn config_back_up(app: AppHandle, reason: BackupReason) -> Result<String, String> {
    config_store(&app)?.back_up(reason)
}

/// Opens a folder in Explorer or a file in its default app.
#[tauri::command(async)]
fn open_path(app: AppHandle, path: String, kind: PathKind) -> Result<(), String> {
    let target = open::check(&path, kind)?;
    app.opener()
        .open_path(target, None::<&str>)
        .map_err(|e| format!("Windows could not open {path}: {e}"))
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Terminals::default())
        .invoke_handler(tauri::generate_handler![
            terminal_start,
            terminal_write,
            terminal_resize,
            terminal_ack,
            terminal_stop,
            claude_reply,
            claude_turn,
            claude_runs,
            config_load,
            config_save,
            config_back_up,
            open_path
        ])
        .on_page_load(|webview, payload| {
            // A reload discards the page that owned the sessions.
            if payload.event() == PageLoadEvent::Started {
                webview.state::<Terminals>().stop_all();
            }
        })
        .build(tauri::generate_context!())
        .expect("CMDora could not start")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                let terminals = app.state::<Terminals>();
                terminals.stop_all();
                terminals.claude.remove_all();
            }
        });
}
