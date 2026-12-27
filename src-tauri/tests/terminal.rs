//! These tests run a real PowerShell inside a real pseudoconsole.
#![cfg(windows)]

use cmdora_lib::terminal::{MAX_UNACKED_BYTES, StartInfo, Terminals};
use std::{
    env, fs,
    path::PathBuf,
    process::{self, Command},
    sync::{Arc, Mutex, mpsc},
    thread,
    time::{Duration, Instant},
};

const TIMEOUT: Duration = Duration::from_secs(40);

struct Shell {
    terminals: Arc<Terminals>,
    info: StartInfo,
    output: Arc<Mutex<Vec<u8>>>,
    exit: mpsc::Receiver<u32>,
}

impl Shell {
    fn start(auto_ack: bool) -> Self {
        Self::start_in(None, auto_ack)
    }

    fn start_in(folder: Option<PathBuf>, auto_ack: bool) -> Self {
        let terminals = Arc::new(Terminals::default());
        let output = Arc::new(Mutex::new(Vec::new()));
        let (exit_tx, exit) = mpsc::channel();
        let sink = output.clone();
        let info = terminals
            .start(
                100,
                30,
                folder,
                move |bytes| {
                    sink.lock().unwrap().extend_from_slice(bytes);
                    true
                },
                move |code| exit_tx.send(code).unwrap(),
            )
            .unwrap();
        let shell = Self {
            terminals,
            info,
            output,
            exit,
        };
        // ConPTY asks where the cursor is before it starts; xterm.js answers this.
        shell.wait_for("\x1b[6n");
        shell.write("\x1b[1;1R");
        if auto_ack {
            let (terminals, id) = (shell.terminals.clone(), shell.info.id);
            thread::spawn(move || {
                loop {
                    terminals.ack(id, usize::MAX);
                    thread::sleep(Duration::from_millis(20));
                }
            });
        }
        shell
    }

    fn write(&self, text: &str) {
        self.terminals.write(self.info.id, text.as_bytes()).unwrap();
    }

    fn text(&self) -> String {
        String::from_utf8_lossy(&self.output.lock().unwrap()).into_owned()
    }

    fn wait_for(&self, needle: &str) {
        wait_until(
            || self.text().contains(needle),
            || format!("{needle:?} never appeared in {:?}", self.text()),
        );
    }
}

impl Drop for Shell {
    fn drop(&mut self) {
        self.terminals.stop_all();
    }
}

fn wait_until(done: impl Fn() -> bool, message: impl Fn() -> String) {
    let start = Instant::now();
    while !done() {
        assert!(start.elapsed() < TIMEOUT, "{}", message());
        thread::sleep(Duration::from_millis(30));
    }
}

fn is_running(pid: u32) -> bool {
    let list = Command::new("tasklist")
        .args(["/NH", "/FO", "CSV", "/FI", &format!("PID eq {pid}")])
        .output()
        .unwrap();
    String::from_utf8_lossy(&list.stdout).contains(&format!("\"{pid}\""))
}

// Expected values are computed by the shell so the echoed input cannot match.

#[test]
fn runs_commands_and_keeps_state_and_colour() {
    let shell = Shell::start(true);
    shell.write("$n = 6 * 7\r");
    shell.write("\"n=<$n>\"\r");
    shell.wait_for("n=<42>");
    shell.write("\"$([char]27)[38;2;10;20;30mcol$(1+1)\"\r");
    // ConPTY may put a line break between the colour and the text.
    shell.wait_for("\x1b[38;2;10;20;30m");
    shell.wait_for("col2");
}

#[test]
fn resize_reaches_the_shell() {
    let shell = Shell::start(true);
    let report = "$s = $Host.UI.RawUI.WindowSize; \"size=$($s.Width)x$($s.Height)\"\r";
    shell.write(report);
    shell.wait_for("size=100x30");
    shell.terminals.resize(shell.info.id, 73, 19).unwrap();
    shell.write(report);
    shell.wait_for("size=73x19");
    assert!(shell.terminals.resize(shell.info.id, 0, 19).is_err());
}

#[test]
fn ctrl_c_interrupts_a_running_command() {
    let shell = Shell::start(true);
    shell.write("\"be$('gin')\"; Start-Sleep 300; \"not$('reached')\"\r");
    shell.wait_for("begin");
    shell.write("\x03");
    // PowerShell discards input typed before it is back at the prompt.
    let prompt_returned = || {
        let text = shell.text();
        text.split_once("begin\r\n")
            .is_some_and(|(_, rest)| rest.contains("PS "))
    };
    wait_until(prompt_returned, || shell.text());
    shell.write("\"af$('ter')\"\r");
    shell.wait_for("after");
    assert!(!shell.text().contains("notreached"));
}

#[test]
fn command_output_is_marked_without_changing_the_prompt() {
    let shell = Shell::start(true);
    shell.wait_for("\x1b]133;A\x07PS ");
    shell.write("\r");
    shell.write("\"ma$('rk')\"\r");
    shell.wait_for("mark\r\n\x1b]133;D\x07");
    let text = shell.text();
    // The empty line is not a command, so there is one start mark.
    assert_eq!(text.matches("\x1b]133;C\x07").count(), 1, "{text:?}");
    assert!(
        !text.contains("__cmdora"),
        "setup must stay invisible: {text:?}"
    );
}

#[test]
fn starts_in_the_requested_folder_and_reports_changes() {
    let folder = env::temp_dir().join(format!("cmdora it's [é中] {}", process::id()));
    fs::create_dir_all(&folder).unwrap();
    let shell = Shell::start_in(Some(folder.clone()), true);
    assert!(shell.info.folder_found);
    shell.wait_for(&format!("\x1b]9;9;{}\x07", folder.display()));
    shell.write("cd $env:SystemRoot\r");
    let windows = env::var("SystemRoot").unwrap();
    wait_until(
        || {
            shell
                .text()
                .to_lowercase()
                .contains(&format!("\x1b]9;9;{}\x07", windows.to_lowercase()))
        },
        || shell.text(),
    );
    drop(shell);

    let missing = Shell::start_in(Some(folder.join("missing")), true);
    assert!(!missing.info.folder_found);
    missing.wait_for("PS ");
    // The first shell may take a moment to release the folder.
    wait_until(
        || fs::remove_dir_all(&folder).is_ok(),
        || "folder stayed in use".into(),
    );
}

#[test]
fn exit_reports_code_after_all_output() {
    let shell = Shell::start(true);
    shell.write("\"la$('st')\"; exit 7\r");
    assert_eq!(shell.exit.recv_timeout(TIMEOUT).unwrap(), 7);
    assert!(shell.text().contains("last"));
    assert!(shell.terminals.write(shell.info.id, b"x").is_err());
    shell.terminals.stop(shell.info.id);
}

#[test]
fn stop_ends_the_shell_and_its_children() {
    let shell = Shell::start(true);
    shell.write(
        "$p = Start-Process ping '-n 300 127.0.0.1' -NoNewWindow -PassThru; \"child=<$($p.Id)>\"\r",
    );
    let child_pid = || {
        let text = shell.text();
        text.split("child=<")
            .filter_map(|rest| rest.split_once('>')?.0.parse::<u32>().ok())
            .next()
    };
    wait_until(|| child_pid().is_some(), || shell.text());
    let (child, pid) = (child_pid().unwrap(), shell.info.pid.unwrap());
    assert!(is_running(child) && is_running(pid));

    shell.terminals.stop(shell.info.id);
    shell.exit.recv_timeout(TIMEOUT).unwrap();
    wait_until(
        || !is_running(child) && !is_running(pid),
        || {
            format!(
                "still running: shell {}, child {}",
                is_running(pid),
                is_running(child)
            )
        },
    );
}

#[test]
fn output_pauses_until_acknowledged_and_can_be_stopped_while_paused() {
    let shell = Shell::start(false);
    shell.write("$l = 'x' * 90; 1..60000 | % { $l }; \"do$('ne')\"\r");
    let len = || shell.output.lock().unwrap().len();
    wait_until(
        || len() >= MAX_UNACKED_BYTES,
        || format!("only {} bytes", len()),
    );
    thread::sleep(Duration::from_millis(500));
    let paused = len();
    thread::sleep(Duration::from_secs(1));
    assert_eq!(len(), paused, "output continued without acknowledgement");

    shell.terminals.ack(shell.info.id, paused);
    wait_until(|| len() > paused, || "output did not resume".into());

    shell.terminals.stop(shell.info.id);
    shell.exit.recv_timeout(TIMEOUT).unwrap();
}
