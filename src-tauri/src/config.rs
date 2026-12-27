//! Stores the settings file. Its contents are checked by `src/lib/config.ts`.

use serde::Deserialize;
use std::{
    env, fs,
    io::{ErrorKind, Write},
    path::PathBuf,
};

/// Why the settings are copied before being replaced.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum BackupReason {
    Invalid,
    Upgrade,
}

pub struct ConfigStore {
    dir: PathBuf,
}

impl ConfigStore {
    /// Uses `default_dir` unless `CMDORA_CONFIG_DIR` names another folder.
    pub fn new(default_dir: PathBuf) -> Self {
        let dir = env::var_os("CMDORA_CONFIG_DIR").map_or(default_dir, PathBuf::from);
        Self { dir }
    }

    fn file(&self) -> PathBuf {
        self.dir.join("settings.json")
    }

    /// Returns `None` when nothing has been saved yet.
    pub fn load(&self) -> Result<Option<String>, String> {
        match fs::read_to_string(self.file()) {
            Ok(text) => Ok(Some(text)),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(format!("Could not read {}: {e}", self.file().display())),
        }
    }

    /// Replaces the file in one step, so a crash cannot leave half of it.
    pub fn save(&self, text: &str) -> Result<(), String> {
        let temporary = self.dir.join("settings.json.tmp");
        fs::create_dir_all(&self.dir)
            .and_then(|()| fs::File::create(&temporary))
            .and_then(|mut file| {
                file.write_all(text.as_bytes())?;
                file.sync_all()
            })
            .and_then(|()| fs::rename(&temporary, self.file()))
            .map_err(|e| format!("Could not save {}: {e}", self.file().display()))
    }

    /// Copies the file before it is overwritten and returns the copy's path.
    pub fn back_up(&self, reason: BackupReason) -> Result<String, String> {
        let backup = self.dir.join(match reason {
            BackupReason::Invalid => "settings.backup.json",
            BackupReason::Upgrade => "settings.v1.json",
        });
        fs::copy(self.file(), &backup)
            .map(|_| backup.display().to_string())
            .map_err(|e| format!("Could not back up the settings: {e}"))
    }
}
