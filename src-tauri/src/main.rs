#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use cmdora_lib::claude;

fn main() {
    // Claude Code runs this program again to report its responses.
    if std::env::args_os()
        .nth(1)
        .is_some_and(|arg| arg == claude::HOOK_ARGUMENT)
    {
        claude::run_hook();
    } else {
        cmdora_lib::run();
    }
}
