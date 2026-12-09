//! Which files and folders the app may open again after a restart.
//!
//! A folder or file the user picks in a dialog is added to the file-system scope for this run.
//! The app used to keep every such grant forever (tauri-plugin-persisted-scope), so a folder
//! opened once, years ago, stayed readable and its notes writable on every launch, with no way
//! to see or revoke that. Now the app remembers only the most recent ones, for a limited time,
//! in a small list the user can clear (Settings → Privacy → Forget folder access).
//!
//! The page can only *refresh* an entry for something already in scope this run; it can never
//! add access of its own.

use crate::files::atomic_write;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};
use tauri_plugin_fs::FsExt;

const STORE: &str = "folder-access.json";
/// The old plugin's store, deleted at start-up.
const OLD_STORES: [&str; 2] = [".persisted-scope", ".persisted-scope-asset"];
pub const MAX_FOLDERS: usize = 10;
pub const MAX_FILES: usize = 30;
/// Access not used for this long is forgotten.
pub const MAX_AGE_SECS: u64 = 60 * 24 * 60 * 60;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Entry {
    pub path: PathBuf,
    pub folder: bool,
    /// When it was last opened, in seconds since 1970.
    pub used: u64,
}

#[derive(Serialize, Deserialize, Default)]
struct Store {
    entries: Vec<Entry>,
}

/// Load, change and save happen one at a time.
static LOCK: Mutex<()> = Mutex::new(());

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// The newest entries within the limits: none older than `MAX_AGE_SECS`, one per path, at most
/// `MAX_FOLDERS` folders and `MAX_FILES` files.
pub fn prune(mut entries: Vec<Entry>, now: u64) -> Vec<Entry> {
    entries.retain(|e| now.saturating_sub(e.used) <= MAX_AGE_SECS && e.path.is_absolute());
    entries.sort_by(|a, b| b.used.cmp(&a.used));
    let mut seen = HashSet::new();
    entries.retain(|e| seen.insert(e.path.clone()));
    let (mut folders, mut files) = (0, 0);
    entries.retain(|e| {
        let n = if e.folder { &mut folders } else { &mut files };
        *n += 1;
        *n <= if e.folder { MAX_FOLDERS } else { MAX_FILES }
    });
    entries
}

/// `entries` with `path` marked as used now.
pub fn touched(mut entries: Vec<Entry>, path: &Path, folder: bool, now: u64) -> Vec<Entry> {
    entries.retain(|e| e.path != path);
    entries.push(Entry { path: path.to_path_buf(), folder, used: now });
    prune(entries, now)
}

fn store_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join(STORE))
}

fn load(app: &AppHandle) -> Vec<Entry> {
    store_path(app)
        .and_then(|p| std::fs::read(p).ok())
        .and_then(|b| serde_json::from_slice::<Store>(&b).ok())
        .map(|s| s.entries)
        .unwrap_or_default()
}

fn save(app: &AppHandle, entries: &[Entry]) -> Result<(), String> {
    let p = store_path(app).ok_or("No app data folder")?;
    if let Some(dir) = p.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_vec_pretty(&Store { entries: entries.to_vec() }).map_err(|e| e.to_string())?;
    atomic_write(&p, &json).map_err(|e| e.to_string())
}

/// At start-up, before the page loads: grant what is remembered, drop what is too old, and
/// delete the old plugin's store.
pub fn restore(app: &AppHandle) {
    let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    if let Ok(dir) = app.path().app_data_dir() {
        for old in OLD_STORES {
            let _ = std::fs::remove_file(dir.join(old));
        }
    }
    let scope = app.fs_scope();
    // The list itself is never readable by the page.
    if let Some(p) = store_path(app) {
        let _ = scope.forbid_file(&p);
    }
    let entries = prune(load(app), now());
    for e in &entries {
        let _ = if e.folder { scope.allow_directory(&e.path, true) } else { scope.allow_file(&e.path) };
    }
    let _ = save(app, &entries);
}

/// Remembers a file or folder the user opened, so it can be reopened after a restart. It must
/// already be open to the app this run (picked in a dialog, or remembered from before).
#[tauri::command]
pub fn remember_access(app: AppHandle, path: String) -> Result<(), String> {
    let p = PathBuf::from(path);
    if !p.is_absolute() || !app.fs_scope().is_allowed(&p) {
        return Err("Only files and folders you have opened are remembered".into());
    }
    let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let entries = touched(load(&app), &p, p.is_dir(), now());
    save(&app, &entries)
}

/// The remembered folders and files, newest first, for Settings.
#[tauri::command]
pub fn remembered_access(app: AppHandle) -> Vec<Entry> {
    let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    prune(load(&app), now())
}

/// Forgets every remembered folder and file. What is open now stays open until the app closes;
/// after a restart, each folder has to be opened again through a dialog.
#[tauri::command]
pub fn forget_access(app: AppHandle) -> Result<(), String> {
    let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    save(&app, &[])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(s: &str) -> PathBuf {
        if cfg!(windows) { PathBuf::from(format!("C:\\{s}")) } else { PathBuf::from(format!("/{s}")) }
    }
    fn e(s: &str, folder: bool, used: u64) -> Entry {
        Entry { path: p(s), folder, used }
    }

    #[test]
    fn old_entries_are_forgotten() {
        let now = MAX_AGE_SECS + 1000;
        let kept = prune(vec![e("new", true, now), e("old", true, 999), e("edge", false, 1000)], now);
        assert_eq!(kept.iter().map(|x| x.path.clone()).collect::<Vec<_>>(), vec![p("new"), p("edge")]);
    }

    #[test]
    fn only_the_newest_are_kept() {
        let mut all = Vec::new();
        for i in 0..25 {
            all.push(e(&format!("dir{i}"), true, 1000 + i));
        }
        for i in 0..50 {
            all.push(e(&format!("file{i}"), false, 1000 + i));
        }
        let kept = prune(all, 2000);
        assert_eq!(kept.iter().filter(|x| x.folder).count(), MAX_FOLDERS);
        assert_eq!(kept.iter().filter(|x| !x.folder).count(), MAX_FILES);
        assert!(kept.contains(&e("dir24", true, 1024)));
        assert!(!kept.iter().any(|x| x.path == p("dir0")));
    }

    #[test]
    fn opening_again_moves_an_entry_to_the_front() {
        let list = touched(vec![e("a", true, 10), e("b", true, 20)], &p("a"), true, 30);
        assert_eq!(list, vec![e("a", true, 30), e("b", true, 20)]);
    }

    #[test]
    fn relative_paths_are_never_kept() {
        let list = prune(vec![Entry { path: PathBuf::from("notes"), folder: true, used: 5 }], 5);
        assert!(list.is_empty());
    }
}
