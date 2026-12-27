//! Interactive shell sessions on Windows ConPTY.
//!
//! Each session has two threads: one reads output, one waits for the shell to
//! exit. ConPTY keeps the output pipe open after the shell ends, so the waiting
//! thread closes the pseudoconsole itself, lets the reader drain what is left,
//! and only then reports the exit. Output therefore always precedes the exit.

use std::{
    collections::HashMap,
    env,
    ffi::c_void,
    io::{Read, Write},
    path::PathBuf,
    ptr,
    sync::{
        Arc, Condvar, Mutex, MutexGuard, PoisonError,
        atomic::{AtomicU32, Ordering},
    },
    thread,
};

use crate::claude::{self, Integration};
use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::Serialize;

/// Reading pauses while this much output is waiting to be drawn.
pub const MAX_UNACKED_BYTES: usize = 1024 * 1024;

const SHELL_INTEGRATION: &str = include_str!("shell_integration.ps1");

type Result<T> = std::result::Result<T, String>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StartInfo {
    pub id: u32,
    pub pid: Option<u32>,
    pub shell: &'static str,
    /// False when the requested folder is missing and the home folder was used.
    pub folder_found: bool,
    /// xterm.js needs the build number to match ConPTY's line-wrapping behaviour.
    pub windows_build: u32,
}

#[derive(Default)]
pub struct Terminals {
    next_id: AtomicU32,
    sessions: Arc<Mutex<HashMap<u32, Arc<Session>>>>,
    pub claude: Arc<Integration>,
}

struct Session {
    pid: Option<u32>,
    master: Mutex<Option<Box<dyn MasterPty + Send>>>,
    writer: Mutex<Box<dyn Write + Send>>,
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    flow: Flow,
}

/// Limits output in flight between the reader thread and the display.
#[derive(Default)]
struct Flow {
    state: Mutex<FlowState>,
    changed: Condvar,
}

#[derive(Default)]
struct FlowState {
    unacked: usize,
    stopped: bool,
}

/// A panic in one thread must not make every other session unusable.
fn lock<T: ?Sized>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Flow {
    /// Waits for room, then records `bytes` as sent. Returns false once stopped.
    fn reserve(&self, bytes: usize) -> bool {
        let mut state = self
            .changed
            .wait_while(lock(&self.state), |s| {
                !s.stopped && s.unacked >= MAX_UNACKED_BYTES
            })
            .unwrap_or_else(PoisonError::into_inner);
        state.unacked += bytes;
        !state.stopped
    }

    fn ack(&self, bytes: usize) {
        let mut state = lock(&self.state);
        state.unacked = state.unacked.saturating_sub(bytes);
        self.changed.notify_all();
    }

    fn stop(&self) {
        lock(&self.state).stopped = true;
        self.changed.notify_all();
    }
}

impl Session {
    fn stop(&self) {
        // Release a paused reader first: closing ConPTY can wait for a drain.
        self.flow.stop();
        // Closing the pseudoconsole ends every console program attached to it.
        drop(lock(&self.master).take());
        // Covers a shell that ignores the close request. The result is unusable:
        // portable-pty 0.9.0 returns Err on success. The waiting thread is what
        // confirms the exit.
        let _ = lock(&self.killer).kill();
    }
}

impl Terminals {
    /// Starts PowerShell in `folder`, or in the home folder if there is none.
    ///
    /// `on_output` returns false when nobody is listening any more. Delivered
    /// bytes must be passed to [`Terminals::ack`] or output will pause.
    pub fn start(
        &self,
        cols: u16,
        rows: u16,
        folder: Option<PathBuf>,
        on_output: impl Fn(&[u8]) -> bool + Send + 'static,
        on_exit: impl FnOnce(u32) + Send + 'static,
    ) -> Result<StartInfo> {
        allow_ctrl_c();
        let (shell, path) = find_powershell()?;
        let mut command = CommandBuilder::new(path);
        command.args(["-NoLogo", "-NoExit", "-Command", SHELL_INTEGRATION]);
        command.env("TERM_PROGRAM", "CMDora");
        command.env("COLORTERM", "truecolor");
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        self.claude.add_to(&mut command, id);
        let requested = folder.is_some();
        let folder = folder.filter(|folder| folder.is_dir());
        let folder_found = !requested || folder.is_some();
        if let Some(folder) = folder.or_else(env::home_dir) {
            command.cwd(folder);
        }

        let pty = native_pty_system()
            .openpty(size(cols, rows)?)
            .map_err(|e| format!("Windows could not create a terminal: {e:#}"))?;
        let mut reader = pty
            .master
            .try_clone_reader()
            .map_err(|e| format!("Could not read from the terminal: {e:#}"))?;
        let writer = pty
            .master
            .take_writer()
            .map_err(|e| format!("Could not write to the terminal: {e:#}"))?;
        let mut child = pty
            .slave
            .spawn_command(command)
            .map_err(|e| format!("Could not start {shell}: {e:#}"))?;
        // The slave also holds the pseudoconsole open.
        drop(pty.slave);

        let pid = child.process_id();
        let session = Arc::new(Session {
            pid,
            master: Mutex::new(Some(pty.master)),
            writer: Mutex::new(writer),
            killer: Mutex::new(child.clone_killer()),
            flow: Flow::default(),
        });
        lock(&self.sessions).insert(id, session.clone());

        let reading = session.clone();
        let reader_thread = thread::spawn(move || {
            let mut buffer = vec![0; 64 * 1024];
            // Keep reading after a stop so ConPTY can finish closing.
            while let Ok(count @ 1..) = reader.read(&mut buffer) {
                if reading.flow.reserve(count) && !on_output(&buffer[..count]) {
                    reading.flow.stop();
                }
            }
        });

        let sessions = self.sessions.clone();
        let responses = self.claude.clone();
        thread::spawn(move || {
            let code = child.wait().map_or(u32::MAX, |status| status.exit_code());
            drop(lock(&session.master).take());
            let _ = reader_thread.join();
            lock(&sessions).remove(&id);
            responses.forget(id);
            on_exit(code);
        });

        Ok(StartInfo {
            id,
            pid,
            shell,
            folder_found,
            windows_build: windows_version::OsVersion::current().build,
        })
    }

    pub fn write(&self, id: u32, data: &[u8]) -> Result<()> {
        let session = self.get(id)?;
        let mut writer = lock(&session.writer);
        writer
            .write_all(data)
            .and_then(|()| writer.flush())
            .map_err(|e| format!("Could not send input: {e}"))
    }

    pub fn resize(&self, id: u32, cols: u16, rows: u16) -> Result<()> {
        let size = size(cols, rows)?;
        match &*lock(&self.get(id)?.master) {
            Some(master) => master
                .resize(size)
                .map_err(|e| format!("Could not resize the terminal: {e:#}")),
            None => Err(ENDED.into()),
        }
    }

    /// Reports that `bytes` of output have been drawn.
    pub fn ack(&self, id: u32, bytes: usize) {
        if let Ok(session) = self.get(id) {
            session.flow.ack(bytes);
        }
    }

    /// Ends a session. Does nothing if it has already ended.
    pub fn stop(&self, id: u32) {
        if let Ok(session) = self.get(id) {
            session.stop();
        }
    }

    pub fn stop_all(&self) {
        let sessions: Vec<_> = lock(&self.sessions).values().cloned().collect();
        for session in sessions {
            session.stop();
        }
    }

    /// Whether Claude Code started in this terminal within the last `age`
    /// milliseconds and still runs.
    pub fn runs_claude(&self, id: u32, age: u64) -> bool {
        let shell = self.get(id).ok().and_then(|session| session.pid);
        shell.is_some_and(|shell| claude::runs_in(shell, age))
    }

    fn get(&self, id: u32) -> Result<Arc<Session>> {
        lock(&self.sessions)
            .get(&id)
            .cloned()
            .ok_or_else(|| ENDED.into())
    }
}

const ENDED: &str = "This terminal session has ended.";

fn size(cols: u16, rows: u16) -> Result<PtySize> {
    // ConPTY takes signed 16-bit dimensions.
    let valid = 1..=i16::MAX as u16;
    if !valid.contains(&cols) || !valid.contains(&rows) {
        return Err(format!("Invalid terminal size: {cols}x{rows}"));
    }
    Ok(PtySize {
        cols,
        rows,
        ..PtySize::default()
    })
}

/// Clears the "ignore Ctrl+C" flag, which some launchers (Git Bash, for example)
/// set and every child inherits. With it set, Ctrl+C does nothing in the shell.
fn allow_ctrl_c() {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn SetConsoleCtrlHandler(handler: *const c_void, add: i32) -> i32;
    }
    // SAFETY: a null handler with FALSE only resets this process's flag.
    // Failure leaves the inherited behaviour, so there is nothing to handle.
    unsafe { SetConsoleCtrlHandler(ptr::null(), 0) };
}

/// Prefers PowerShell 7 and falls back to the version included with Windows.
fn find_powershell() -> Result<(&'static str, PathBuf)> {
    let path = env::var_os("PATH").unwrap_or_default();
    // Microsoft Store installs live here, which is not always on PATH.
    let store =
        env::var_os("LOCALAPPDATA").map(|dir| PathBuf::from(dir).join(r"Microsoft\WindowsApps"));
    let modern = env::split_paths(&path)
        .chain(store)
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join("pwsh.exe"))
        .find(|file| file.exists());
    if let Some(path) = modern {
        return Ok(("PowerShell", path));
    }
    env::var_os("SystemRoot")
        .map(|root| PathBuf::from(root).join(r"System32\WindowsPowerShell\v1.0\powershell.exe"))
        .filter(|file| file.exists())
        .map(|path| ("Windows PowerShell", path))
        .ok_or_else(|| "PowerShell was not found on this computer.".into())
}
