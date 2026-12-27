//! Checks a path before Windows opens it.

use serde::Deserialize;
use std::path::Path;

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PathKind {
    Folder,
    File,
}

/// Returns the path to open, or explains why it cannot be opened.
///
/// Only full paths to something that exists are accepted, so a web address or a
/// program name is never passed on.
pub fn check(path: &str, kind: PathKind) -> Result<String, String> {
    let target = Path::new(path);
    if !target.is_absolute() {
        return Err(format!("{path} is not a full path."));
    }
    match kind {
        PathKind::Folder if !target.is_dir() => Err(format!("The folder {path} was not found.")),
        PathKind::File if !target.is_file() => Err(format!("The file {path} was not found.")),
        // Without the final backslash, Windows may run C:\tool.exe for C:\tool.
        PathKind::Folder if !path.ends_with(['\\', '/']) => Ok(format!("{path}\\")),
        _ => Ok(path.to_owned()),
    }
}
