#![cfg(windows)]

use cmdora_lib::open::{PathKind, check};
use std::{env, fs, process};

#[test]
fn accepts_only_existing_full_paths_of_the_right_kind() {
    let dir = env::temp_dir().join(format!("cmdora open é中 {}", process::id()));
    fs::create_dir_all(&dir).unwrap();
    let file = dir.join("notes.txt");
    fs::write(&file, "x").unwrap();
    let (dir, file) = (dir.to_str().unwrap(), file.to_str().unwrap());

    assert_eq!(check(dir, PathKind::Folder), Ok(format!("{dir}\\")));
    assert_eq!(
        check(&format!("{dir}\\"), PathKind::Folder),
        Ok(format!("{dir}\\"))
    );
    assert_eq!(check(file, PathKind::File), Ok(file.to_owned()));
    assert!(check(dir, PathKind::File).is_err());
    assert!(check(file, PathKind::Folder).is_err());
    for path in [
        "",
        "notepad.exe",
        "https://example.com",
        "shell:startup",
        "..",
        "C:",
    ] {
        assert!(check(path, PathKind::File).is_err(), "{path}");
        assert!(check(path, PathKind::Folder).is_err(), "{path}");
    }
    fs::remove_dir_all(dir).unwrap();
}
