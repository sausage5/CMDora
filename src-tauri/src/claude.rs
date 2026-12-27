//! Learns Claude Code's latest response from Claude itself.
//!
//! The terminal shows a response as styled text with no marks around it, so its
//! start and end cannot be found there. Claude Code instead runs CMDora's hook,
//! which is this same program started with [`HOOK_ARGUMENT`], when a prompt is
//! sent and when the response ends. The hook saves the result to a file that only
//! one terminal uses. Only shells started by CMDora get the variables that load
//! the hook, so Claude elsewhere and the user's settings are not affected.
//!
//! ```text
//! %LOCALAPPDATA%\app.cmdora.terminal\claude\
//!   <process id>-<process start>\     one running CMDora
//!     plugin\                         loads the hook, for these terminals only
//!     on                              present while the feature is turned on
//!     <terminal id>\<run>-<time>.json one event of one command in that terminal
//! ```
//!
//! Every event gets a new file, and the newest one counts. A file that another
//! program holds open can therefore never keep an outdated response current. The
//! times count from when Windows started, so changing the clock has no effect.

use portable_pty::CommandBuilder;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    env,
    ffi::OsStr,
    fmt, fs,
    io::{self, Read, Seek, SeekFrom},
    mem,
    os::windows::ffi::OsStrExt,
    path::{Path, PathBuf},
    process, ptr,
    sync::OnceLock,
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use windows_sys::Wdk::System::Threading::{NtQueryInformationProcess, PROCESSINFOCLASS};
use windows_sys::Win32::{
    Foundation::{
        CloseHandle, ERROR_ACCESS_DENIED, FILETIME, GetLastError, INVALID_HANDLE_VALUE, LocalFree,
        WAIT_TIMEOUT,
    },
    Security::{
        Authorization::{ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1},
        SECURITY_ATTRIBUTES,
    },
    Storage::FileSystem::CreateDirectoryW,
    System::{
        Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
            TH32CS_SNAPPROCESS,
        },
        Performance::{QueryPerformanceCounter, QueryPerformanceFrequency},
        Registry::{HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ, RegGetValueW},
        Threading::{
            GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
            WaitForSingleObject,
        },
    },
};

/// Starts CMDora as the hook instead of opening a window.
pub const HOOK_ARGUMENT: &str = "--claude-hook";
/// The folder for one terminal's responses.
const FOLDER_VARIABLE: &str = "CMDORA_CLAUDE_DIR";
/// The command's number and the shell's process id, as "3-1234".
/// shell_integration.ps1 sets it before each command.
const RUN_VARIABLE: &str = "CMDORA_RUN";
/// The plugin folder. shell_integration.ps1 passes it on to Claude Code.
const PLUGIN_VARIABLE: &str = "CMDORA_CLAUDE_PLUGIN";
/// Claude Code's own list of folders with plugins, separated by semicolons.
const PLUGIN_LIST_VARIABLE: &str = "CLAUDE_CODE_PLUGIN_DIRS";
const HOOK_TIMEOUT_SECONDS: u32 = 5;
/// How long the hook keeps trying to save. Shorter than its own timeout.
const SAVE_FOR: Duration = Duration::from_millis(2500);
const READ_FOR: Duration = Duration::from_millis(400);
const DELETE_FOR: Duration = Duration::from_secs(1);
/// How much of the end of Claude's session file is searched for the last turn.
const SESSION_TAIL: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum State {
    /// Started or cleared, with no prompt sent yet.
    Idle,
    Responding,
    Done,
    /// The turn ended with an API error, not a response.
    Failed,
    Interrupted,
    /// An administrator does not allow the plugin. Never saved.
    Blocked,
}

/// What the page needs to know about the latest response.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Reply {
    pub state: State,
    /// Milliseconds since Claude reported this. The page has a different zero
    /// point for its times, so it gets an age instead of a time.
    pub age: f64,
    /// Claude's session file shows that the turn ended with this response. False
    /// means only that the file does not show it.
    pub ended: bool,
    /// Claude's final message as Markdown. Empty unless `state` is `Done`.
    pub text: String,
}

/// Identifies a process even after Windows reuses its number.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct ProcessId {
    pid: u32,
    started: u64,
}

#[derive(Serialize, Deserialize)]
struct Record {
    owner: ProcessId,
    state: State,
    text: String,
    /// Claude's own file of the session.
    session: Option<PathBuf>,
}

/// The files of one running CMDora. Does nothing until it is enabled.
#[derive(Default)]
pub struct Integration {
    /// `None` if the folder could not be made.
    root: OnceLock<Option<PathBuf>>,
    blocked: OnceLock<bool>,
}

impl Integration {
    /// Makes the files in `base`, once, and turns the feature on or off. A failure
    /// only means that responses cannot be copied, so terminals work anyway.
    pub fn enable(&self, base: &Path, on: bool) {
        self.root.get_or_init(|| {
            prepare(base)
                .inspect_err(|e| eprintln!("Claude responses cannot be copied: {e}"))
                .ok()
        });
        self.turn(on);
    }

    /// Takes effect with the next command in every terminal.
    pub fn turn(&self, on: bool) {
        let Some(Some(root)) = self.root.get() else {
            return;
        };
        let file = root.join("on");
        if on && !*self.blocked.get_or_init(blocked_by_administrator) {
            let _ = fs::write(file, "");
        } else {
            let _ = fs::remove_file(file);
        }
    }

    /// Lets Claude Code in this shell report its responses.
    pub fn add_to(&self, command: &mut CommandBuilder, terminal: u32) {
        // Starting CMDora from one of its own terminals would pass these on. The
        // other CMDora's plugin would then work even if this one has it turned off.
        let list = command
            .get_env(PLUGIN_LIST_VARIABLE)
            .and_then(OsStr::to_str);
        let inherited = command.get_env(PLUGIN_VARIABLE).and_then(OsStr::to_str);
        if let (Some(list), Some(inherited)) = (list, inherited) {
            let others: Vec<_> = list
                .split(';')
                .filter(|folder| !folder.eq_ignore_ascii_case(inherited))
                .collect();
            let others = others.join(";");
            if others.is_empty() {
                command.env_remove(PLUGIN_LIST_VARIABLE);
            } else {
                command.env(PLUGIN_LIST_VARIABLE, others);
            }
        }
        for name in [FOLDER_VARIABLE, RUN_VARIABLE, PLUGIN_VARIABLE] {
            command.env_remove(name);
        }
        let Some(Some(root)) = self.root.get() else {
            return;
        };
        let folder = root.join(terminal.to_string());
        if fs::create_dir(&folder).is_ok() {
            command.env(FOLDER_VARIABLE, folder);
            command.env(PLUGIN_VARIABLE, root.join("plugin"));
        }
    }

    /// Returns `None` when Claude has reported nothing for this command.
    pub fn read(&self, terminal: u32, run: u32) -> Result<Option<Reply>, String> {
        let Some(folder) = self.folder(terminal) else {
            return Ok(None);
        };
        let latest = retry(READ_FOR, || latest(&folder, run))
            .map_err(|e| format!("Could not read Claude's response: {e}"))?;
        Ok(match latest {
            Some((time, record)) => Some(Reply {
                state: record.state,
                ended: record
                    .session
                    .is_some_and(|file| ended_with(&file, &record.text)),
                age: now().saturating_sub(time) as f64 / 1e6,
                text: record.text,
            }),
            None if self.blocked.get() == Some(&true) => Some(Reply {
                state: State::Blocked,
                age: 0.0,
                ended: false,
                text: String::new(),
            }),
            None => None,
        })
    }

    /// Deletes a closed terminal's responses. What cannot be deleted now is
    /// removed when CMDora closes, or by [`prepare`] next time.
    pub fn forget(&self, terminal: u32) {
        if let Some(folder) = self.folder(terminal) {
            remove(&folder);
        }
    }

    pub fn remove_all(&self) {
        if let Some(Some(root)) = self.root.get() {
            remove(root);
        }
    }

    fn folder(&self, terminal: u32) -> Option<PathBuf> {
        let root = self.root.get()?.as_ref()?;
        Some(root.join(terminal.to_string()))
    }
}

/// Repeats what fails because another program, such as a virus scanner, has the
/// file open. A missing file or folder is final.
fn retry<T>(limit: Duration, mut action: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    let start = Instant::now();
    let mut pause = Duration::from_millis(10);
    loop {
        match action() {
            Err(e) if e.kind() != io::ErrorKind::NotFound && start.elapsed() + pause < limit => {
                thread::sleep(pause);
                pause = (pause * 2).min(Duration::from_millis(250));
            }
            result => return result,
        }
    }
}

fn remove(folder: &Path) {
    let _ = retry(DELETE_FOR, || fs::remove_dir_all(folder));
}

/// Whether Claude Code would refuse to start with a plugin from CMDora. These are
/// the places its documentation lists for an administrator's settings. If one is
/// missed, Claude says so when it starts, and `terminal.ts` turns the plugin off.
fn blocked_by_administrator() -> bool {
    let programs = env::var_os("ProgramFiles").map(PathBuf::from);
    let own = env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from);
    let own = own.or_else(|| Some(env::home_dir()?.join(".claude")));
    let policy = |hive| registry_text(hive, r"SOFTWARE\Policies\ClaudeCode", "Settings");
    [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER]
        .into_iter()
        .filter_map(policy)
        .chain(managed_files(programs.as_deref(), own.as_deref()))
        .any(|text| blocks_plugins(&text))
}

fn blocks_plugins(settings: &str) -> bool {
    serde_json::from_str::<Value>(settings.trim_start_matches('\u{feff}'))
        .is_ok_and(|settings| settings["disableSideloadFlags"] == true)
}

/// Reads the settings files of an administrator, and the last settings received
/// from the organization's server.
fn managed_files(programs: Option<&Path>, own: Option<&Path>) -> Vec<String> {
    let mut files = Vec::new();
    if let Some(folder) = programs.map(|programs| programs.join("ClaudeCode")) {
        files.push(folder.join("managed-settings.json"));
        let extra = fs::read_dir(folder.join("managed-settings.d"));
        files.extend(
            extra
                .into_iter()
                .flatten()
                .flatten()
                .map(|file| file.path()),
        );
    }
    files.extend(own.map(|folder| folder.join("remote-settings.json")));
    files
        .iter()
        .filter_map(|file| fs::read_to_string(file).ok())
        .collect()
}

fn registry_text(hive: HKEY, key: &str, name: &str) -> Option<String> {
    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (key, name) = (wide(key), wide(name));
    let read = |buffer: *mut u16, bytes: &mut u32| {
        // SAFETY: the names end in a null, and Windows writes at most `bytes`
        // bytes to `buffer`, or only the needed size if it is null.
        let status = unsafe {
            RegGetValueW(
                hive,
                key.as_ptr(),
                name.as_ptr(),
                RRF_RT_REG_SZ,
                ptr::null_mut(),
                buffer.cast(),
                bytes,
            )
        };
        (status == 0).then_some(())
    };
    let mut bytes = 0;
    read(ptr::null_mut(), &mut bytes)?;
    let mut text = vec![0u16; bytes as usize / 2 + 1];
    bytes = text.len() as u32 * 2;
    read(text.as_mut_ptr(), &mut bytes)?;
    let end = text.iter().position(|&unit| unit == 0)?;
    String::from_utf16(&text[..end]).ok()
}

/// Makes this process's private folder and removes those left by a crash.
fn prepare(base: &Path) -> io::Result<PathBuf> {
    fs::create_dir_all(base)?;
    for entry in fs::read_dir(base)?.flatten() {
        let name = entry.file_name();
        let owner = name.to_str().and_then(ProcessId::parse);
        if owner.is_some_and(|owner| !owner.is_running()) {
            remove(&entry.path());
        }
    }

    let me = ProcessId::of(process::id()).ok_or_else(io::Error::last_os_error)?;
    let root = base.join(me.to_string());
    create_private_dir(&root)?;
    let plugin = root.join("plugin");
    fs::create_dir_all(plugin.join(".claude-plugin"))?;
    fs::create_dir_all(plugin.join("hooks"))?;
    let manifest = json!({
        "name": "cmdora",
        "version": env!("CARGO_PKG_VERSION"),
        "description": "Lets CMDora copy Claude's latest response",
    });
    fs::write(
        plugin.join(r".claude-plugin\plugin.json"),
        manifest.to_string(),
    )?;
    let hook = json!([{ "hooks": [{
        "type": "command",
        "command": env::current_exe()?,
        "args": [HOOK_ARGUMENT],
        "timeout": HOOK_TIMEOUT_SECONDS,
    }]}]);
    let hooks = json!({ "hooks": {
        "SessionStart": hook,
        "UserPromptSubmit": hook,
        "Stop": hook,
        "StopFailure": hook,
        "Interrupt": hook,
    }});
    fs::write(plugin.join(r"hooks\hooks.json"), hooks.to_string())?;
    Ok(root)
}

/// Creates a folder that only its owner and Windows itself can open. Everything
/// made inside it inherits that.
fn create_private_dir(path: &Path) -> io::Result<()> {
    let wide = |text: &OsStr| text.encode_wide().chain([0]).collect::<Vec<u16>>();
    // Protected (P) from the parent's rules. Full access (FA) for the owner (OW)
    // and the system (SY), inherited by files (OI) and folders (CI).
    let rules = wide("D:P(A;OICI;FA;;;OW)(A;OICI;FA;;;SY)".as_ref());
    let path = wide(path.as_os_str());
    let mut descriptor = ptr::null_mut();
    // SAFETY: both strings end in a null, and `descriptor` receives a pointer
    // that is freed below, after its only use.
    unsafe {
        if ConvertStringSecurityDescriptorToSecurityDescriptorW(
            rules.as_ptr(),
            SDDL_REVISION_1,
            &mut descriptor,
            ptr::null_mut(),
        ) == 0
        {
            return Err(io::Error::last_os_error());
        }
        let attributes = SECURITY_ATTRIBUTES {
            nLength: mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: descriptor,
            bInheritHandle: 0,
        };
        let created = CreateDirectoryW(path.as_ptr(), &attributes);
        let error = io::Error::last_os_error();
        LocalFree(descriptor);
        if created == 0 { Err(error) } else { Ok(()) }
    }
}

/// Runs as the hook. It prints nothing, because Claude would act on it.
pub fn run_hook() {
    let time = now();
    let Some(folder) = env::var_os(FOLDER_VARIABLE).map(PathBuf::from) else {
        return;
    };
    // Turned off since Claude started, or never on in this CMDora.
    if !is_on(&folder) {
        return;
    }
    let run = env::var(RUN_VARIABLE).ok();
    let Some((run, shell)) = run.as_deref().and_then(|value| {
        let (run, shell) = value.split_once('-')?;
        Some((run.parse().ok()?, shell.parse().ok()?))
    }) else {
        return;
    };
    let mut input = Vec::new();
    let read = io::stdin().read_to_end(&mut input);
    // Checked last, because Claude may close the terminal at any time.
    let Some(owner) = Processes::now().and_then(|all| all.claude_in(shell)) else {
        return;
    };
    let saved = read.and_then(|_| record(&folder, run, &input, owner, time));
    if let Err(e) = saved
        && folder.is_dir()
    {
        eprintln!("CMDora could not save Claude's response: {e}");
        process::exit(1);
    }
}

/// Whether the CMDora that owns a terminal's folder has the feature turned on.
fn is_on(folder: &Path) -> bool {
    folder.with_file_name("on").exists()
}

fn record(folder: &Path, run: u32, input: &[u8], owner: ProcessId, time: u64) -> io::Result<()> {
    let input: Value = serde_json::from_slice(input)?;
    let field = |name: &str| input[name].as_str().unwrap_or_default();
    // A teammate or subagent, not the conversation in the terminal.
    if !input["agent_id"].is_null() {
        return Ok(());
    }
    let (state, text) = match field("hook_event_name") {
        // Compacting happens in the middle of a conversation.
        "SessionStart" if field("source") == "compact" => return Ok(()),
        "SessionStart" => (State::Idle, ""),
        "UserPromptSubmit" => (State::Responding, ""),
        "Stop" => (State::Done, field("last_assistant_message")),
        "StopFailure" => (State::Failed, ""),
        "Interrupt" => (State::Interrupted, ""),
        _ => return Ok(()),
    };

    // An unreadable last event is treated as missing, which refuses more copies
    // but never allows a wrong one.
    let last = retry(READ_FOR, || latest(folder, run)).ok().flatten();
    if let Some((last_time, last)) = &last {
        // If two Claudes run in one command, the first keeps the terminal. A hook
        // that was delayed must not replace a later event.
        if (last.owner != owner && last.owner.is_running()) || *last_time > time {
            return Ok(());
        }
    }
    let session = input["transcript_path"].as_str();
    let bytes = serde_json::to_vec(&Record {
        owner,
        state,
        text: text.to_owned(),
        session: session.filter(|_| state == State::Done).map(PathBuf::from),
    })?;
    let saved = save(&folder.join(format!("{run}-{time:020}.json")), &bytes);
    // Also after a failure: no response is better than an outdated one.
    for file in fs::read_dir(folder)?.flatten() {
        let name = file.file_name();
        let old = event(&name).is_some_and(|event| event < (run, time));
        if old || is_abandoned(&name) {
            let _ = fs::remove_file(file.path());
        }
    }
    saved
}

/// Reads the command and time from the name of an event's file.
fn event(name: &OsStr) -> Option<(u32, u64)> {
    let (run, time) = name.to_str()?.strip_suffix(".json")?.split_once('-')?;
    Some((run.parse().ok()?, time.parse().ok()?))
}

/// Whether this is the temporary file of a hook that was stopped while saving. A
/// hook that still runs, for whichever Claude, keeps its file.
fn is_abandoned(name: &OsStr) -> bool {
    let writer = name.to_str().and_then(|name| {
        let (_, writer) = name.strip_suffix(".tmp")?.split_once('.')?;
        ProcessId::parse(writer)
    });
    writer.is_some_and(|writer| !writer.is_running())
}

/// Whether Claude's session file shows that its last turn is over and ended with
/// `text`. Claude also reports a response when another hook then makes it go on,
/// and only this file tells the two apart if the title cannot. Its format is not
/// documented, so anything unexpected counts as no.
fn ended_with(session: &Path, text: &str) -> bool {
    let read = || {
        let mut file = fs::File::open(session)?;
        let start = file.metadata()?.len().saturating_sub(SESSION_TAIL);
        file.seek(SeekFrom::Start(start))?;
        let mut tail = Vec::new();
        file.read_to_end(&mut tail).map(|_| tail)
    };
    let Ok(tail) = read() else { return false };
    let (mut ended, mut last, mut message) = (false, String::new(), Value::Null);
    // The first line may be cut off, and is then skipped as unreadable.
    for line in tail.split(|&byte| byte == b'\n') {
        let Ok(entry) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        if entry["isSidechain"] == true {
            continue; // A subagent.
        }
        let content = &entry["message"]["content"];
        match entry["type"].as_str() {
            Some("assistant") => {
                ended = false;
                // Each part of a message is an entry of its own.
                if entry["message"]["id"] != message {
                    message = entry["message"]["id"].clone();
                    last.clear();
                }
                for block in content.as_array().into_iter().flatten() {
                    last += block["text"].as_str().unwrap_or_default();
                }
            }
            // Commands such as /model and /exit do not start a turn.
            Some("user") => {
                ended &= content.as_str().is_some_and(|text| {
                    text.starts_with("<command-name>") || text.starts_with("<local-command-")
                });
            }
            Some("system") if entry["subtype"] == "turn_duration" => ended = true,
            _ => {}
        }
    }
    let is_last = || {
        let last = last.split_whitespace().flat_map(str::chars);
        text.split_whitespace().flat_map(str::chars).eq(last)
    };
    ended && is_last()
}

/// Reads the newest event of a command. If that fails, older ones are not used.
fn latest(folder: &Path, run: u32) -> io::Result<Option<(u64, Record)>> {
    loop {
        let files = match fs::read_dir(folder) {
            Ok(files) => files.flatten(),
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        let newest = files
            .filter_map(|file| Some((event(&file.file_name())?, file.path())))
            .filter(|((of, _), _)| *of == run)
            .max_by_key(|((_, time), _)| *time);
        let Some(((_, time), file)) = newest else {
            return Ok(None);
        };
        match fs::read(file) {
            Ok(bytes) => return Ok(Some((time, serde_json::from_slice(&bytes)?))),
            // Replaced by a newer event since the folder was listed.
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => return Err(e),
        }
    }
}

/// Makes the file appear in one step, so a reader never sees half of it.
fn save(file: &Path, bytes: &[u8]) -> io::Result<()> {
    // Names its writer, so that others can tell when nobody will finish it.
    let me = ProcessId::of(process::id()).ok_or_else(io::Error::last_os_error)?;
    let temporary = file.with_extension(format!("{me}.tmp"));
    let start = Instant::now();
    retry(SAVE_FOR, || fs::write(&temporary, bytes))
        .and_then(|()| {
            let left = SAVE_FOR.saturating_sub(start.elapsed());
            retry(left, || fs::rename(&temporary, file))
        })
        .inspect_err(|_| {
            let _ = fs::remove_file(&temporary);
        })
}

/// Nanoseconds since Windows started, the same in every process. Unlike the clock
/// it never goes back. The page's `performance.now()` runs on the same counter.
fn now() -> u64 {
    let (mut count, mut per_second) = (0, 0);
    // SAFETY: both only write to a local variable. They cannot fail on the
    // Windows versions that have ConPTY.
    unsafe {
        QueryPerformanceCounter(&mut count);
        QueryPerformanceFrequency(&mut per_second);
    }
    (count as u128 * 1_000_000_000 / per_second.max(1) as u128) as u64
}

impl fmt::Display for ProcessId {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(f, "{}-{}", self.pid, self.started)
    }
}

impl ProcessId {
    fn parse(text: &str) -> Option<Self> {
        let (pid, started) = text.split_once('-')?;
        Some(Self {
            pid: pid.parse().ok()?,
            started: started.parse().ok()?,
        })
    }

    /// Whether this process started before `other`. `started` comes from the clock,
    /// which may have been set back in between, so it is only the second choice.
    fn is_older_than(self, other: Self) -> bool {
        match (self.started_after_boot(), other.started_after_boot()) {
            (Some(this), Some(other)) => this < other,
            _ => self.started < other.started,
        }
    }

    /// When the process started, counted from when Windows did.
    fn started_after_boot(self) -> Option<u64> {
        // Not in Microsoft's documentation, but in every Windows 10 and 11: the
        // fourth value is `CreateInterruptTime`. The names after it need the space.
        const TELEMETRY_ID: PROCESSINFOCLASS = 64;
        let mut buffer = [0u64; 1024];
        // SAFETY: the handle is checked, used only here and closed once. Windows
        // writes at most the given size to the buffer.
        let status = unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, self.pid);
            if handle.is_null() {
                return None;
            }
            let status = NtQueryInformationProcess(
                handle,
                TELEMETRY_ID,
                buffer.as_mut_ptr().cast(),
                mem::size_of_val(&buffer) as u32,
                ptr::null_mut(),
            );
            CloseHandle(handle);
            status
        };
        // The third value is the start by the clock, which shows that this is the
        // expected layout and process.
        (status == 0 && buffer[2] == self.started && buffer[3] > 0).then_some(buffer[3])
    }

    /// Returns `None` if the process has ended or cannot be opened.
    fn of(pid: u32) -> Option<Self> {
        Self::look_up(pid).ok()
    }

    /// Fails with a Windows error code, or 0 if the process has ended.
    fn look_up(pid: u32) -> Result<Self, u32> {
        let zero = FILETIME {
            dwLowDateTime: 0,
            dwHighDateTime: 0,
        };
        let (mut started, mut exited, mut kernel, mut user) = (zero, zero, zero, zero);
        // SAFETY: the handle is checked, used only here and closed once. The
        // other pointers are to local variables.
        let found = unsafe {
            let access = PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE;
            let handle = OpenProcess(access, 0, pid);
            if handle.is_null() {
                return Err(GetLastError());
            }
            let found = WaitForSingleObject(handle, 0) == WAIT_TIMEOUT
                && GetProcessTimes(handle, &mut started, &mut exited, &mut kernel, &mut user) != 0;
            CloseHandle(handle);
            found
        };
        if !found {
            return Err(0);
        }
        Ok(Self {
            pid,
            started: u64::from(started.dwHighDateTime) << 32 | u64::from(started.dwLowDateTime),
        })
    }

    fn is_running(self) -> bool {
        match Self::look_up(self.pid) {
            Ok(found) => found == self,
            // It may run as administrator, or the number now belongs to Windows.
            Err(ERROR_ACCESS_DENIED) => Processes::now().is_some_and(|all| {
                let name = all.0.get(&self.pid).map(|(_, name)| name.as_str());
                matches!(name, Some("cmdora.exe" | "claude.exe"))
            }),
            Err(_) => false,
        }
    }
}

/// The processes that are running now: each one's parent and lower-case name.
struct Processes(HashMap<u32, (u32, String)>);

impl Processes {
    fn now() -> Option<Self> {
        let mut all = HashMap::new();
        // SAFETY: the snapshot is checked, used only here and closed once. `entry`
        // is a plain structure whose size is set as Windows requires.
        unsafe {
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snapshot == INVALID_HANDLE_VALUE {
                return None;
            }
            let mut entry: PROCESSENTRY32W = mem::zeroed();
            entry.dwSize = mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut more = Process32FirstW(snapshot, &mut entry);
            while more != 0 {
                let name = &entry.szExeFile;
                let end = name.iter().position(|&c| c == 0).unwrap_or(name.len());
                let name = String::from_utf16_lossy(&name[..end]).to_lowercase();
                all.insert(entry.th32ProcessID, (entry.th32ParentProcessID, name));
                more = Process32NextW(snapshot, &mut entry);
            }
            CloseHandle(snapshot);
        }
        Some(Self(all))
    }

    /// The parents of a process, nearest first. Stops at one that has ended, whose
    /// number may belong to another process by now.
    fn parents(&self, pid: u32) -> impl Iterator<Item = ProcessId> {
        let mut child = ProcessId::of(pid);
        std::iter::from_fn(move || {
            let current = child?;
            let (parent, _) = self.0.get(&current.pid)?;
            child = ProcessId::of(*parent).filter(|parent| parent.is_older_than(current));
            child
        })
    }

    fn is_claude(&self, pid: u32) -> bool {
        self.0
            .get(&pid)
            .is_some_and(|(_, name)| name == "claude.exe")
    }

    /// The Claude Code that started this hook, if it is the one the user sees in
    /// the terminal of `shell`. A background session does not descend from the
    /// shell, and a nested one descends from another Claude.
    fn claude_in(&self, shell: u32) -> Option<ProcessId> {
        let mut parents = self.parents(process::id());
        let owner = parents.next()?;
        for parent in parents {
            if parent.pid == shell {
                return Some(owner);
            }
            if self.is_claude(parent.pid) {
                return None;
            }
        }
        None
    }
}

/// Whether Claude Code runs in this shell and started within the last `age`
/// milliseconds. Finds it behind scripts that hide its name.
pub fn runs_in(shell: u32, age: u64) -> bool {
    /// From 1601, where Windows starts counting, to 1970, in milliseconds.
    const EPOCH: u64 = 11_644_473_600_000;
    let clock = SystemTime::now().duration_since(UNIX_EPOCH);
    let since = clock.map_or(0, |time| {
        (time.as_millis() as u64 + EPOCH).saturating_sub(age)
    });
    let Some(all) = Processes::now() else {
        return false;
    };
    all.0.keys().any(|&pid| {
        all.is_claude(pid)
            && ProcessId::of(pid).is_some_and(|it| it.started / 10_000 >= since)
            && all.parents(pid).any(|parent| parent.pid == shell)
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs::OpenOptions, os::windows::fs::OpenOptionsExt};

    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            let path = env::temp_dir().join(format!("cmdora-{name}-{}", process::id()));
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn state(&self) -> Option<(State, String)> {
            let latest = latest(&self.0, 1).unwrap();
            latest.map(|(_, record)| (record.state, record.text))
        }

        /// Reports an event at a time in milliseconds.
        fn send(&self, owner: ProcessId, at: u64, event: &str, text: &str) -> io::Result<()> {
            let input = json!({ "hook_event_name": event, "last_assistant_message": text });
            self.send_raw(owner, at, &input)
        }

        fn send_raw(&self, owner: ProcessId, at: u64, input: &Value) -> io::Result<()> {
            record(
                &self.0,
                1,
                input.to_string().as_bytes(),
                owner,
                at * 1_000_000,
            )
        }

        fn files(&self) -> usize {
            fs::read_dir(&self.0).unwrap().count()
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn me() -> ProcessId {
        ProcessId::of(process::id()).unwrap()
    }

    fn parent() -> ProcessId {
        Processes::now()
            .unwrap()
            .parents(process::id())
            .next()
            .unwrap()
    }

    /// Opens a file as a program that does not let others replace or delete it.
    fn lock(file: &Path) -> fs::File {
        const SHARE_READ: u32 = 1;
        OpenOptions::new()
            .read(true)
            .share_mode(SHARE_READ)
            .open(file)
            .unwrap()
    }

    #[test]
    fn a_new_prompt_or_an_interruption_replaces_the_old_response() {
        let folder = Folder::new("turns");
        let steps = [
            ("SessionStart", State::Idle, ""),
            ("UserPromptSubmit", State::Responding, ""),
            ("Stop", State::Done, "one é中😀\n"),
            ("UserPromptSubmit", State::Responding, ""),
            ("Interrupt", State::Interrupted, ""),
            ("StopFailure", State::Failed, ""),
        ];
        for (at, (event, state, text)) in (1..).zip(steps) {
            folder.send(me(), at, event, "one é中😀\n").unwrap();
            assert_eq!(folder.state(), Some((state, text.into())));
            assert_eq!(folder.files(), 1);
        }
    }

    #[test]
    fn a_second_claude_cannot_replace_the_response() {
        let folder = Folder::new("nested");
        folder.send(parent(), 1, "Stop", "first").unwrap();
        folder.send(me(), 2, "Stop", "second").unwrap();
        assert_eq!(folder.state(), Some((State::Done, "first".into())));
        // Once the first has ended, another may.
        let ended = ProcessId {
            started: 1,
            ..parent()
        };
        fs::remove_dir_all(&folder.0).unwrap();
        fs::create_dir(&folder.0).unwrap();
        folder.send(ended, 3, "Stop", "ended").unwrap();
        folder.send(me(), 4, "Stop", "next").unwrap();
        assert_eq!(folder.state(), Some((State::Done, "next".into())));
    }

    #[test]
    fn a_delayed_event_cannot_replace_a_later_one() {
        let folder = Folder::new("delayed");
        folder.send(me(), 5, "UserPromptSubmit", "").unwrap();
        folder.send(me(), 4, "Stop", "old").unwrap();
        assert_eq!(folder.state(), Some((State::Responding, String::new())));
    }

    #[test]
    fn ignores_subagents_compaction_and_other_events() {
        let folder = Folder::new("ignored");
        folder.send(me(), 1, "Stop", "kept").unwrap();
        for input in [
            json!({ "hook_event_name": "Stop", "agent_id": "b" }),
            json!({ "hook_event_name": "SessionStart", "source": "compact" }),
            json!({ "hook_event_name": "Notification" }),
            json!([1]),
        ] {
            folder.send_raw(me(), 2, &input).unwrap();
        }
        assert_eq!(folder.state(), Some((State::Done, "kept".into())));
        assert!(record(&folder.0, 1, b"{ broken", me(), 3).is_err());
    }

    #[test]
    fn a_locked_old_response_is_replaced_anyway() {
        let folder = Folder::new("locked");
        folder.send(me(), 1, "Stop", "old").unwrap();
        let held = lock(&folder.0.join(format!("1-{:020}.json", 1_000_000)));
        folder.send(me(), 2, "UserPromptSubmit", "").unwrap();
        assert_eq!(folder.state(), Some((State::Responding, String::new())));
        folder.send(me(), 3, "Stop", "new").unwrap();
        assert_eq!(folder.state(), Some((State::Done, "new".into())));
        assert_eq!(folder.files(), 2);
        drop(held);
        folder.send(me(), 4, "Stop", "newer").unwrap();
        assert_eq!(folder.files(), 1);
    }

    #[test]
    fn saving_waits_for_a_lock_but_not_forever() {
        let folder = Folder::new("retry");
        let file = folder.0.join("target");
        fs::write(&file, "old").unwrap();
        let held = lock(&file);
        let release = thread::spawn(move || {
            thread::sleep(Duration::from_millis(300));
            drop(held);
        });
        save(&file, b"new").unwrap();
        release.join().unwrap();
        assert_eq!(fs::read(&file).unwrap(), b"new");

        let held = lock(&file);
        let start = Instant::now();
        assert!(save(&file, b"never").is_err());
        assert!(start.elapsed() >= SAVE_FOR / 2 && start.elapsed() < SAVE_FOR * 2);
        drop(held);
        assert_eq!(fs::read(&file).unwrap(), b"new");
        assert_eq!(folder.files(), 1, "no temporary file is left");
        // A closed terminal is not worth waiting for.
        let start = Instant::now();
        assert!(save(&folder.0.join(r"gone\file"), b"x").is_err());
        assert!(start.elapsed() < Duration::from_millis(200));
    }

    #[test]
    fn an_unreadable_newest_event_never_reveals_an_older_one() {
        let folder = Folder::new("unreadable");
        folder.send(me(), 1, "Stop", "old").unwrap();
        fs::write(folder.0.join(format!("1-{:020}.json", 2_000_000)), "{ half").unwrap();
        assert!(latest(&folder.0, 1).is_err());
    }

    #[test]
    fn finds_the_process_chain() {
        let all = Processes::now().unwrap();
        assert!(all.parents(process::id()).any(|it| it == parent()));
        // The test was not started by a hook in this shell.
        assert_eq!(all.claude_in(process::id()), None);
        assert!(me().is_running());
        assert!(!ProcessId { started: 1, ..me() }.is_running());
    }

    #[test]
    fn times_do_not_come_from_the_clock() {
        // Counted from the start of Windows, not from 1970.
        let clock = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
        let before = now();
        assert!(u128::from(before) < clock.as_nanos() / 2);
        thread::sleep(Duration::from_millis(20));
        let passed = now() - before;
        assert!((20_000_000..5_000_000_000).contains(&passed), "{passed}");

        // Windows still reports the other start time, which the order relies on.
        let (parent, me) = (parent(), me());
        assert!(parent.started_after_boot().unwrap() < me.started_after_boot().unwrap());
        assert!(parent.is_older_than(me) && !me.is_older_than(parent));
        // Without it, the clock decides.
        let unknown = ProcessId { started: 1, ..me };
        assert_eq!(unknown.started_after_boot(), None);
        assert!(unknown.is_older_than(me));
    }

    #[test]
    fn only_a_finished_turn_confirms_its_last_response() {
        let folder = Folder::new("session");
        let file = folder.0.join("session.jsonl");
        let said = |id: &str, text: &str| {
            let content = json!([{ "type": "text", "text": text }]);
            json!({ "type": "assistant", "message": { "id": id, "content": content } })
        };
        let user = |text: &str| json!({ "type": "user", "message": { "content": text } });
        let system = |kind: &str| json!({ "type": "system", "subtype": kind });
        let ended = |entries: &[Value], text: &str| {
            let lines: Vec<_> = entries.iter().map(Value::to_string).collect();
            fs::write(&file, lines.join("\n")).unwrap();
            ended_with(&file, text)
        };
        let end = || system("turn_duration");

        let one = [user("hi"), said("1", "é one\n"), end()];
        assert!(ended(&one, "é one"));
        assert!(!ended(&one, "older") && !ended(&one, "") && !ended(&one, "not é one"));
        assert!(!ended(&one[..2], "é one"), "the turn has not ended");
        // Another hook made Claude go on.
        let feedback = [
            said("1", "one"),
            user("Stop hook feedback"),
            system("stop_hook_summary"),
        ];
        assert!(!ended(&feedback, "one"));
        let went_on = [&feedback[..], &[said("2", "two"), end()]].concat();
        assert!(!ended(&went_on, "one") && ended(&went_on, "two"));
        // A later turn, reported by nobody.
        let later = [&one[..], &[user("<task-notification>")]].concat();
        assert!(!ended(&later, "é one"));
        // Leaving Claude is not a turn, and a subagent is not Claude.
        let mut subagent = said("9", "sub");
        subagent["isSidechain"] = json!(true);
        let left = [
            &one[..],
            &[subagent, user("<command-name>/exit</command-name>")],
        ]
        .concat();
        assert!(ended(&left, "é one"));
        // One message in two parts, after one that only used a tool.
        let tool = json!({ "type": "assistant", "message": { "id": "1", "content": [{ "type": "tool_use" }] } });
        assert!(ended(
            &[tool.clone(), said("2", "a"), said("2", "b"), end()],
            "a\n\nb"
        ));
        assert!(!ended(&[said("0", "a"), tool, end()], "a"));

        // Only the end of a long session is read, and nothing else is trusted.
        let long = format!("{}\n", "x".repeat(SESSION_TAIL as usize + 9));
        let lines: Vec<_> = one.iter().map(Value::to_string).collect();
        fs::write(&file, long + &lines.join("\n")).unwrap();
        assert!(ended_with(&file, "é one"));
        fs::write(&file, "{}\n[1]\nnot json").unwrap();
        assert!(!ended_with(&file, "é one") && !ended_with(Path::new("gone"), "é one"));
    }

    #[test]
    fn removes_only_abandoned_temporary_files() {
        let folder = Folder::new("temporary");
        let add = |time: u64, writer: ProcessId| {
            let file = folder.0.join(format!("1-{time:020}.{writer}.tmp"));
            fs::write(&file, "text").unwrap();
            file
        };
        // The number of a running process that is not the writer.
        let ended = ProcessId {
            started: 1,
            ..parent()
        };
        let (old, newer) = (add(1, ended), add(9_000_000_000, ended));
        // Another hook is writing this one, although its event is outdated.
        let active = add(2, parent());
        let unrelated = folder.0.join("notes.tmp");
        fs::write(&unrelated, "").unwrap();
        folder.send(me(), 5, "UserPromptSubmit", "").unwrap();
        assert!(!old.exists() && !newer.exists());
        assert!(active.exists() && unrelated.exists());
        assert_eq!(folder.state(), Some((State::Responding, String::new())));
    }

    #[test]
    fn a_cmdora_started_from_another_does_not_use_its_plugin() {
        let base = Folder::new("inherited");
        for on in [true, false] {
            let integration = Integration::default();
            integration.blocked.set(false).unwrap();
            integration.enable(&base.0, on);
            for (list, expected) in [
                (r"C:\outer\plugin", None),
                (r"c:\OUTER\plugin;C:\own", Some(r"C:\own")),
                (r"C:\own;C:\outer\plugin;D:\b", Some(r"C:\own;D:\b")),
            ] {
                let mut command = CommandBuilder::new("x");
                command.env(PLUGIN_VARIABLE, r"C:\outer\plugin");
                command.env(PLUGIN_LIST_VARIABLE, list);
                integration.add_to(&mut command, 1);
                let left = command.get_env(PLUGIN_LIST_VARIABLE);
                assert_eq!(left, expected.map(OsStr::new));
                assert_ne!(
                    command.get_env(PLUGIN_VARIABLE),
                    Some(OsStr::new(r"C:\outer\plugin"))
                );
            }
            // Whatever started the hook, it saves only while this one is on.
            let root = integration.root.get().unwrap().clone().unwrap();
            assert_eq!(is_on(&root.join("1")), on);
            integration.remove_all();
        }
    }

    #[test]
    fn folders_are_separate_and_removed() {
        let base = Folder::new("folders");
        let crashed = base.0.join("4-1");
        let unrelated = base.0.join("notes");
        fs::create_dir(&crashed).unwrap();
        fs::write(crashed.join("1-1.json"), "secret").unwrap();
        fs::create_dir(&unrelated).unwrap();

        let integration = Integration::default();
        integration.blocked.set(false).unwrap();
        integration.enable(&base.0, true);
        let mut command = CommandBuilder::new("x");
        command.env(RUN_VARIABLE, "7-7");
        integration.add_to(&mut command, 1);
        integration.add_to(&mut CommandBuilder::new("x"), 2);
        assert!(!crashed.exists() && unrelated.exists());

        let root = integration.root.get().unwrap().clone().unwrap();
        assert_eq!(
            command.get_env(PLUGIN_VARIABLE).unwrap(),
            root.join("plugin")
        );
        assert_eq!(command.get_env(FOLDER_VARIABLE).unwrap(), root.join("1"));
        assert_eq!(command.get_env(RUN_VARIABLE), None);
        assert!(root.join("on").exists());
        integration.turn(false);
        assert!(!root.join("on").exists());

        let session = base.0.join("session.jsonl");
        let entries = r#"{"type":"assistant","message":{"content":[{"text":"hi"}]}}
            {"type":"system","subtype":"turn_duration"}"#;
        fs::write(&session, entries).unwrap();
        let input = json!({
            "hook_event_name": "Stop", "last_assistant_message": "hi", "transcript_path": session,
        });
        let reported = now();
        record(
            &root.join("1"),
            3,
            input.to_string().as_bytes(),
            me(),
            reported,
        )
        .unwrap();
        thread::sleep(Duration::from_millis(30));
        let reply = integration.read(1, 3).unwrap().unwrap();
        assert_eq!((reply.text.as_str(), reply.ended), ("hi", true));
        assert!((30.0..5000.0).contains(&reply.age), "{}", reply.age);
        assert_eq!(integration.read(1, 4), Ok(None));
        assert_eq!(integration.read(2, 3), Ok(None));

        integration.forget(1);
        assert_eq!(integration.read(1, 3), Ok(None));
        assert!(!root.join("1").exists());
        integration.remove_all();
        assert!(!root.exists());
    }

    #[test]
    fn finds_an_administrators_block() {
        assert!(blocks_plugins("\u{feff}{\"disableSideloadFlags\": true}"));
        for text in [
            "",
            "[]",
            "{}",
            r#"{"disableSideloadFlags":false}"#,
            "{ broken",
        ] {
            assert!(!blocks_plugins(text), "{text}");
        }
        let folder = Folder::new("managed");
        let programs = folder.0.join("ClaudeCode");
        fs::create_dir_all(programs.join("managed-settings.d")).unwrap();
        fs::write(programs.join("managed-settings.json"), "a").unwrap();
        fs::write(programs.join(r"managed-settings.d\20-x.json"), "b").unwrap();
        fs::write(folder.0.join("remote-settings.json"), "c").unwrap();
        assert_eq!(
            managed_files(Some(&folder.0), Some(&folder.0)),
            ["a", "b", "c"]
        );
        assert!(managed_files(None, None).is_empty());

        let windows = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion";
        let folder = registry_text(HKEY_LOCAL_MACHINE, windows, "SystemRoot").unwrap();
        assert_eq!(
            folder.to_lowercase(),
            env::var("SystemRoot").unwrap().to_lowercase()
        );
        assert_eq!(
            registry_text(HKEY_LOCAL_MACHINE, windows, "no such value"),
            None
        );
    }

    #[test]
    fn a_blocked_plugin_stays_off_and_says_so() {
        let base = Folder::new("blocked");
        let integration = Integration::default();
        integration.blocked.set(true).unwrap();
        integration.enable(&base.0, true);
        let root = integration.root.get().unwrap().clone().unwrap();
        assert!(!root.join("on").exists());
        assert_eq!(
            integration.read(1, 1).unwrap().unwrap().state,
            State::Blocked
        );
    }
}
