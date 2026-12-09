//! Crash-recovery copies of unsaved changes.
//!
//! These used to live in the web view's localStorage: kept indefinitely, outside the note's own
//! folder permissions or encryption, and silently lost for notes over about 5 MB. Now each
//! unsaved tab has one file in the app's data folder (`drafts/<id>.md`, a private folder on
//! macOS and Linux). A draft is deleted as soon as its tab is saved, discarded or closed, any
//! left behind are deleted after `MAX_AGE_SECS`, and Settings → Privacy can clear them all or
//! turn recovery off.

use crate::files::atomic_write;
use std::path::PathBuf;
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Manager};

/// The largest draft kept, the same as the largest note the app opens.
pub const MAX_DRAFT: usize = crate::files::MAX_READ as usize;
/// Drafts not touched for this long are deleted at start-up.
pub const MAX_AGE_SECS: u64 = 30 * 24 * 60 * 60;

/// A draft's id: what the page gave it, 1–64 letters, digits, `-` or `_`. Nothing else, so an
/// id can never name a file outside the drafts folder.
pub fn valid_id(id: &str) -> bool {
    (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn drafts_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("drafts");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700));
    }
    Ok(dir)
}

fn draft_file(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err("Not a draft id".into());
    }
    Ok(drafts_dir(app)?.join(format!("{id}.md")))
}

/// The ids of the drafts in `dir`.
fn ids_in(dir: &std::path::Path) -> Vec<(String, PathBuf)> {
    std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .filter_map(|e| {
                    let p = e.path();
                    let name = p.file_name()?.to_str()?.to_string();
                    Some((name.strip_suffix(".md").unwrap_or(&name).to_string(), p))
                })
                .collect()
        })
        .unwrap_or_default()
}

/// Deletes the drafts not in `keep`, and any temporary files left by an interrupted write.
pub fn delete_others(dir: &std::path::Path, keep: &[String]) {
    for (id, path) in ids_in(dir) {
        if !keep.contains(&id) || !path.extension().is_some_and(|e| e == "md") {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// Deletes drafts older than `max_age`.
pub fn expire(dir: &std::path::Path, max_age: Duration) {
    for (_, path) in ids_in(dir) {
        let old = std::fs::metadata(&path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| SystemTime::now().duration_since(t).ok())
            .is_some_and(|age| age > max_age);
        if old {
            let _ = std::fs::remove_file(path);
        }
    }
}

/// At start-up: delete drafts nobody came back for.
pub fn expire_old(app: &AppHandle) {
    if let Ok(dir) = drafts_dir(app) {
        expire(&dir, Duration::from_secs(MAX_AGE_SECS));
    }
}

#[tauri::command]
pub async fn draft_save(app: AppHandle, id: String, text: String) -> Result<(), String> {
    if text.len() > MAX_DRAFT {
        return Err("This note is too large to keep a recovery copy of".into());
    }
    let file = draft_file(&app, &id)?;
    tauri::async_runtime::spawn_blocking(move || atomic_write(&file, text.as_bytes()).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn draft_load(app: AppHandle, id: String) -> Result<Option<String>, String> {
    let file = draft_file(&app, &id)?;
    match crate::files::read_capped(&file, MAX_DRAFT as u64) {
        Ok(bytes) => Ok(Some(crate::files::page_text(&bytes))),
        Err(e) if e.kind == "io" && !file.exists() => Ok(None),
        Err(e) => Err(e.message),
    }
}

/// Keeps the drafts named in `ids` and deletes every other one.
#[tauri::command]
pub fn drafts_keep(app: AppHandle, ids: Vec<String>) -> Result<(), String> {
    let dir = drafts_dir(&app)?;
    delete_others(&dir, &ids);
    Ok(())
}

/// Deletes every draft.
#[tauri::command]
pub fn drafts_clear(app: AppHandle) -> Result<(), String> {
    let dir = drafts_dir(&app)?;
    delete_others(&dir, &[]);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn scratch(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("mf-drafts-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn ids_cannot_name_other_files() {
        for ok in ["a", "d1k3x9-2", "A_b-C", &"x".repeat(64)] {
            assert!(valid_id(ok), "{ok}");
        }
        for bad in ["", "../x", "a/b", "a\\b", "a.md", "C:", "..", " ", &"x".repeat(65)] {
            assert!(!valid_id(bad), "{bad}");
        }
    }

    #[test]
    fn only_kept_drafts_survive() {
        let d = scratch("keep");
        for n in ["a.md", "b.md", "c.md", ".c.md.1-2.mf-tmp"] {
            fs::write(d.join(n), "x").unwrap();
        }
        delete_others(&d, &["b".to_string()]);
        let left: Vec<_> = fs::read_dir(&d).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(left, vec![std::ffi::OsString::from("b.md")]);
        delete_others(&d, &[]);
        assert_eq!(fs::read_dir(&d).unwrap().count(), 0);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn fresh_drafts_are_not_expired() {
        let d = scratch("expire");
        fs::write(d.join("a.md"), "x").unwrap();
        expire(&d, Duration::from_secs(3600));
        assert!(d.join("a.md").exists());
        expire(&d, Duration::ZERO);
        std::thread::sleep(Duration::from_millis(20));
        expire(&d, Duration::ZERO);
        assert!(!d.join("a.md").exists());
        fs::remove_dir_all(&d).unwrap();
    }
}
