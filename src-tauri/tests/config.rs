use cmdora_lib::config::{BackupReason, ConfigStore};
use std::{env, fs, process};

#[test]
fn saves_loads_and_backs_up() {
    let dir = env::temp_dir().join(format!("cmdora-config-test-{}", process::id()));
    let store = ConfigStore::new(dir.join("nested"));
    assert_eq!(store.load(), Ok(None));
    assert!(store.back_up(BackupReason::Invalid).is_err());

    store.save("{\"name\":\"é中😀\"}").unwrap();
    store.save("{\"name\":\"مرحبا\"}").unwrap();
    assert_eq!(store.load(), Ok(Some("{\"name\":\"مرحبا\"}".into())));

    let upgrade = store.back_up(BackupReason::Upgrade).unwrap();
    let backup = store.back_up(BackupReason::Invalid).unwrap();
    assert_ne!(upgrade, backup);
    assert_eq!(fs::read_to_string(backup).unwrap(), "{\"name\":\"مرحبا\"}");

    // A path that cannot be a folder is reported, not ignored.
    let blocked = ConfigStore::new(dir.join("nested").join("settings.json"));
    assert!(blocked.save("{}").unwrap_err().contains("Could not save"));
    fs::remove_dir_all(dir).unwrap();
}
