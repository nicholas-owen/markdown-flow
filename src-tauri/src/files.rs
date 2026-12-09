//! Reading and saving notes. These are the app's only ways to read or write a file's content.
//!
//! Reading is limited to notes (by extension), outside the protected folders below, and to a
//! size the page can hold: script in the page cannot read `.env` files, keys or settings from
//! an opened folder, and a huge file cannot freeze the app.
//!
//! The page used to write through the file-system plugin, which can write *any* file below a
//! folder the user has opened: `.git/hooks/pre-commit`, `.vscode/tasks.json` and so on. Here
//! the page can only save documents and exports (by extension), never into version-control,
//! credential or editor-settings folders, only inside what the user opened or picked, and
//! always atomically: a crash, a full disk or a cloud-sync clash never leaves a half-written
//! note behind.

use serde::Serialize;
use std::ffi::OsStr;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use tauri::AppHandle;
use tauri_plugin_fs::FsExt;

/// What may be saved: notes, plus the HTML pages and SVG images the app exports.
const SAVE_EXTENSIONS: [&str; 7] = ["md", "markdown", "mdx", "txt", "html", "htm", "svg"];

/// What may be read: the notes the app opens.
const READ_EXTENSIONS: [&str; 4] = ["md", "markdown", "mdx", "txt"];

/// The largest note the app opens. Bigger files are refused rather than loaded whole.
pub const MAX_READ: u64 = 20 * 1024 * 1024;

/// Folders the app never reads or writes into, at any depth. Writing there could change what other
/// programs run or trust (version control, editors) or touch credentials.
const DENIED_FOLDERS: [&str; 11] = [
    ".git", ".hg", ".svn", ".ssh", ".gnupg", ".aws", ".azure", ".kube", ".docker", ".vscode", ".idea",
];

/// Note-type files that tools run or install from, never written: a build script
/// (CMakeLists.txt) or a Python dependency list (requirements*.txt, constraints*.txt).
pub fn is_denied_file(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    n == "cmakelists.txt"
        || ((n.starts_with("requirements") || n.starts_with("constraints")) && n.ends_with(".txt"))
}

/// Why a read or save did not happen. The page tells these apart by `kind`.
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct SaveError {
    /// "conflict": the file changed on disk since it was read; "refused": not a file the app
    /// may read or write; "too_large": over `MAX_READ`; "io": the system failed.
    pub kind: &'static str,
    pub message: String,
}

impl SaveError {
    pub(crate) fn refused(message: impl Into<String>) -> Self {
        SaveError { kind: "refused", message: message.into() }
    }
    pub(crate) fn io(e: io::Error) -> Self {
        SaveError { kind: "io", message: e.to_string() }
    }
}

/// Checks the name and location of a file to be saved, before anything touches the disk.
pub fn check_save_path(path: &Path) -> Result<(), SaveError> {
    if !path.is_absolute() {
        return Err(SaveError::refused("Only full paths can be saved"));
    }
    let ext = path.extension().and_then(OsStr::to_str).map(str::to_ascii_lowercase);
    if !ext.as_deref().is_some_and(|e| SAVE_EXTENSIONS.contains(&e)) {
        return Err(SaveError::refused(format!(
            "markdown-flow only saves notes and exports ({})",
            SAVE_EXTENSIONS.map(|e| format!(".{e}")).join(", ")
        )));
    }
    if path.file_name().and_then(OsStr::to_str).is_some_and(is_denied_file) {
        return Err(SaveError::refused("markdown-flow does not save build or dependency files"));
    }
    check_location(path, "save")
}

/// Checks the name and location of a note to be read.
pub fn check_read_path(path: &Path) -> Result<(), SaveError> {
    if !path.is_absolute() {
        return Err(SaveError::refused("Only full paths can be opened"));
    }
    let ext = path.extension().and_then(OsStr::to_str).map(str::to_ascii_lowercase);
    if !ext.as_deref().is_some_and(|e| READ_EXTENSIONS.contains(&e)) {
        return Err(SaveError::refused("markdown-flow only opens notes (.md, .markdown, .mdx, .txt)"));
    }
    check_location(path, "open")
}

/// An absolute path with no "..", outside the protected folders. `verb` names what was refused.
pub fn check_location(path: &Path, verb: &str) -> Result<(), SaveError> {
    if !path.is_absolute() {
        return Err(SaveError::refused("Only full paths are accepted"));
    }
    for c in path.components() {
        match c {
            Component::ParentDir => return Err(SaveError::refused(format!("markdown-flow does not {verb} paths with \"..\"",))),
            Component::Normal(name) => {
                let name = name.to_string_lossy();
                if DENIED_FOLDERS.iter().any(|d| name.eq_ignore_ascii_case(d)) {
                    return Err(SaveError::refused(format!("markdown-flow does not {verb} files inside {name} folders")));
                }
            }
            _ => {}
        }
    }
    Ok(())
}

/// Reads at most `max` bytes of a regular file, refusing anything larger.
pub fn read_capped(path: &Path, max: u64) -> Result<Vec<u8>, SaveError> {
    let meta = fs::metadata(path).map_err(SaveError::io)?;
    if !meta.is_file() {
        return Err(SaveError::refused("That is not a file"));
    }
    let too_large = |n: u64| SaveError {
        kind: "too_large",
        message: format!("The file is {:.1} MB; markdown-flow opens files up to {} MB", n as f64 / 1_048_576.0, max / 1_048_576),
    };
    if meta.len() > max {
        return Err(too_large(meta.len()));
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    // The file may grow between the size check and the read: never take more than `max`.
    fs::File::open(path).map_err(SaveError::io)?.take(max + 1).read_to_end(&mut bytes).map_err(SaveError::io)?;
    if bytes.len() as u64 > max {
        return Err(too_large(bytes.len() as u64));
    }
    Ok(bytes)
}

/// Opens a note: only notes, outside protected folders, inside what the user opened, and up
/// to `MAX_READ`. The text is decoded the way the conflict check decodes it.
#[tauri::command]
pub async fn read_document(app: AppHandle, path: String) -> Result<String, SaveError> {
    let path = PathBuf::from(path);
    check_read_path(&path)?;
    if !app.fs_scope().is_allowed(&path) {
        return Err(SaveError::refused("markdown-flow can only open files inside files and folders you have opened"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let target = real_path(&path)?;
        check_read_path(&target)?;
        Ok(page_text(&read_capped(&target, MAX_READ)?))
    })
    .await
    .map_err(|e| SaveError { kind: "io", message: e.to_string() })?
}

/// Text as the page sees it: decoded as UTF-8 with bad bytes replaced, and without the byte
/// order mark, which the page's own file reader drops.
pub fn page_text(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    text.strip_prefix('\u{feff}').unwrap_or(&text).to_string()
}

/// True if the file on disk is what the page last read (`expected`), or already holds `text`.
/// A file that is gone counts as unchanged: saving recreates it.
pub fn unchanged_on_disk(path: &Path, expected: &str, text: &str) -> io::Result<bool> {
    match fs::read(path) {
        Ok(bytes) => {
            let disk = page_text(&bytes);
            Ok(disk == expected || disk == text)
        }
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(true),
        Err(e) => Err(e),
    }
}

/// Writes `bytes` to `path` so that the file is always either the old or the new version:
/// the new text goes to a temporary file beside it, is flushed to disk, then renamed over the
/// original in one step. A file's permissions (Unix) are kept. A read-only file is refused.
pub fn atomic_write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let dir = path.parent().ok_or_else(|| io::Error::other("The file has no folder"))?;
    let name = path.file_name().ok_or_else(|| io::Error::other("The path has no file name"))?;
    let old = fs::metadata(path).ok();
    if old.as_ref().is_some_and(|m| m.permissions().readonly()) {
        return Err(io::Error::new(io::ErrorKind::PermissionDenied, "The file is read-only"));
    }

    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let tmp = dir.join(format!(".{}.{}-{}.mf-tmp", name.to_string_lossy(), std::process::id(), nanos));

    let result = (|| {
        let mut f = fs::OpenOptions::new().write(true).create_new(true).open(&tmp)?;
        f.write_all(bytes)?;
        #[cfg(unix)]
        if let Some(m) = &old {
            f.set_permissions(m.permissions())?;
        }
        f.sync_all()?;
        drop(f);
        rename_with_retry(&tmp, path)?;
        // Make the rename itself durable (Unix; Windows has no handle for a folder here).
        #[cfg(unix)]
        if let Ok(d) = fs::File::open(dir) {
            let _ = d.sync_all();
        }
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

/// On Windows a rename fails while another program briefly has the file open (cloud sync,
/// antivirus, search indexing). A few short retries ride that out.
fn rename_with_retry(from: &Path, to: &Path) -> io::Result<()> {
    let mut last = None;
    for attempt in 0..6 {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            // Access denied (5) or sharing violation (32): someone else has the file open.
            Err(e) if cfg!(windows) && (e.kind() == io::ErrorKind::PermissionDenied || e.raw_os_error() == Some(32)) => {
                last = Some(e);
                std::thread::sleep(std::time::Duration::from_millis(40 * (attempt + 1)));
            }
            Err(e) => return Err(e),
        }
    }
    Err(last.unwrap_or_else(|| io::Error::other("Could not replace the file")))
}

/// Where a save really lands, with every symlink followed: the file itself if it exists,
/// otherwise its (existing) folder plus the new file's name.
pub fn real_path(path: &Path) -> Result<PathBuf, SaveError> {
    match fs::canonicalize(path) {
        Ok(p) => Ok(p),
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            let dir = path.parent().ok_or_else(|| SaveError::refused("The file has no folder"))?;
            let name = path.file_name().ok_or_else(|| SaveError::refused("The path has no file name"))?;
            Ok(fs::canonicalize(dir).map_err(SaveError::io)?.join(name))
        }
        Err(e) => Err(SaveError::io(e)),
    }
}

/// Saves a document or export.
///
/// `expected` is the text the page last read from this file. If the file now holds something
/// else (another program changed it), nothing is written and the answer is a "conflict", so
/// the page can ask which version to keep. Leave it out for "Save as" and exports, where the
/// user has just chosen the file in a dialog.
#[tauri::command]
pub async fn save_document(app: AppHandle, path: String, text: String, expected: Option<String>) -> Result<(), SaveError> {
    let path = PathBuf::from(path);
    check_save_path(&path)?;
    // Only files and folders the user opened or picked in a dialog. This follows symlinks.
    if !app.fs_scope().is_allowed(&path) {
        return Err(SaveError::refused("markdown-flow can only save inside files and folders you have opened"));
    }
    tauri::async_runtime::spawn_blocking(move || {
        // Checked again on the real path, so a symlinked file or folder cannot lead into a
        // protected folder; a symlinked file gets its target updated, not replaced.
        let target = real_path(&path)?;
        check_save_path(&target)?;
        if let Some(expected) = expected {
            if !unchanged_on_disk(&target, &expected, &text).map_err(SaveError::io)? {
                return Err(SaveError { kind: "conflict", message: "The file was changed outside the app".into() });
            }
        }
        atomic_write(&target, text.as_bytes()).map_err(SaveError::io)
    })
    .await
    .map_err(|e| SaveError { kind: "io", message: e.to_string() })?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn abs(p: &str) -> PathBuf {
        if cfg!(windows) { PathBuf::from(format!("C:\\notes\\{p}")) } else { PathBuf::from(format!("/notes/{p}")) }
    }

    fn scratch(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("mf-files-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn notes_and_exports_may_be_saved() {
        for p in ["a.md", "b.MARKDOWN", "c.mdx", "d.txt", "e.html", "f.htm", "g.svg", "sub/dir/h.md", ".github/README.md"] {
            assert_eq!(check_save_path(&abs(p)), Ok(()), "{p}");
        }
    }

    #[test]
    fn other_files_are_refused() {
        for p in ["pre-commit", "tasks.json", "package.json", "run.ps1", "x.sh", "x.md.exe", "x.bat", "noext"] {
            assert_eq!(check_save_path(&abs(p)).unwrap_err().kind, "refused", "{p}");
        }
    }

    #[test]
    fn build_and_dependency_lists_are_refused() {
        for p in ["CMakeLists.txt", "sub/cmakelists.TXT", "requirements.txt", "requirements-dev.txt", "constraints.txt"] {
            assert_eq!(check_save_path(&abs(p)).unwrap_err().kind, "refused", "{p}");
        }
        assert_eq!(check_save_path(&abs("my-requirements-notes.md")), Ok(()));
    }

    #[test]
    fn protected_folders_are_refused_at_any_depth_and_case() {
        for p in [".git/hooks/x.md", "a/.GIT/x.md", ".vscode/notes.md", ".ssh/x.txt", "p/.idea/x.md", ".hg/x.md"] {
            assert_eq!(check_save_path(&abs(p)).unwrap_err().kind, "refused", "{p}");
        }
    }

    #[test]
    fn relative_and_dotdot_paths_are_refused() {
        assert_eq!(check_save_path(Path::new("a.md")).unwrap_err().kind, "refused");
        assert_eq!(check_save_path(&abs("x/../../etc/a.md")).unwrap_err().kind, "refused");
    }

    #[test]
    fn only_notes_outside_protected_folders_are_read() {
        for p in ["a.md", "b.MARKDOWN", "c.mdx", "d.txt", "requirements.txt"] {
            assert_eq!(check_read_path(&abs(p)), Ok(()), "{p}");
        }
        for p in [".env", "id_rsa", "config.json", "a.html", "x.svg", ".git/x.md", ".ssh/notes.txt", "a/../b.md"] {
            assert_eq!(check_read_path(&abs(p)).unwrap_err().kind, "refused", "{p}");
        }
        assert_eq!(check_read_path(Path::new("a.md")).unwrap_err().kind, "refused");
    }

    #[test]
    fn reads_are_capped() {
        let d = scratch("cap");
        let f = d.join("big.md");
        fs::write(&f, vec![b'x'; 100]).unwrap();
        assert_eq!(read_capped(&f, 100).unwrap().len(), 100);
        assert_eq!(read_capped(&f, 99).unwrap_err().kind, "too_large");
        assert_eq!(read_capped(&d, 100).unwrap_err().kind, "refused");
        assert_eq!(read_capped(&d.join("gone.md"), 100).unwrap_err().kind, "io");
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn page_text_drops_bom_and_replaces_bad_bytes() {
        assert_eq!(page_text(b"\xef\xbb\xbfhi"), "hi");
        assert_eq!(page_text(b"a\xffb"), "a\u{fffd}b");
    }

    #[test]
    fn atomic_write_creates_replaces_and_leaves_no_temp_files() {
        let d = scratch("atomic");
        let f = d.join("n.md");
        atomic_write(&f, b"one").unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "one");
        atomic_write(&f, b"two, longer").unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "two, longer");
        atomic_write(&f, b"3").unwrap();
        assert_eq!(fs::read_to_string(&f).unwrap(), "3");
        let left: Vec<_> = fs::read_dir(&d).unwrap().map(|e| e.unwrap().file_name()).collect();
        assert_eq!(left, vec![std::ffi::OsString::from("n.md")]);
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn atomic_write_refuses_read_only_files_and_keeps_them() {
        let d = scratch("readonly");
        let f = d.join("r.md");
        fs::write(&f, "keep").unwrap();
        let mut p = fs::metadata(&f).unwrap().permissions();
        p.set_readonly(true);
        fs::set_permissions(&f, p.clone()).unwrap();
        assert!(atomic_write(&f, b"new").is_err());
        assert_eq!(fs::read_to_string(&f).unwrap(), "keep");
        #[allow(clippy::permissions_set_readonly_false)]
        p.set_readonly(false);
        fs::set_permissions(&f, p).unwrap();
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn real_path_resolves_new_and_existing_files() {
        let d = scratch("real");
        let canon = fs::canonicalize(&d).unwrap();
        assert_eq!(real_path(&d.join("new.md")).unwrap(), canon.join("new.md"));
        fs::write(d.join("old.md"), "x").unwrap();
        assert_eq!(real_path(&d.join("old.md")).unwrap(), canon.join("old.md"));
        assert_eq!(check_save_path(&canon.join("old.md")), Ok(()));
        // Saving to the resolved form (\\?\C:\... on Windows) works too.
        atomic_write(&real_path(&d.join("new.md")).unwrap(), b"saved").unwrap();
        assert_eq!(fs::read_to_string(d.join("new.md")).unwrap(), "saved");
        assert!(real_path(&d.join("missing-folder").join("x.md")).is_err());
        fs::remove_dir_all(&d).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_symlinked_folder_cannot_lead_into_git() {
        let d = scratch("symlink");
        fs::create_dir_all(d.join(".git/hooks")).unwrap();
        std::os::unix::fs::symlink(d.join(".git/hooks"), d.join("notes")).unwrap();
        let target = real_path(&d.join("notes").join("x.md")).unwrap();
        assert_eq!(check_save_path(&target).unwrap_err().kind, "refused");
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn changes_on_disk_are_detected() {
        let d = scratch("conflict");
        let f = d.join("c.md");
        fs::write(&f, "\u{feff}as read").unwrap();
        assert!(unchanged_on_disk(&f, "as read", "mine").unwrap());
        assert!(unchanged_on_disk(&f, "older", "as read").unwrap()); // disk already holds my text
        fs::write(&f, "someone else's").unwrap();
        assert!(!unchanged_on_disk(&f, "as read", "mine").unwrap());
        assert!(unchanged_on_disk(&d.join("gone.md"), "as read", "mine").unwrap());
        fs::remove_dir_all(&d).unwrap();
    }
}
