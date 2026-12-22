mod access;
mod drafts;
mod files;
mod github;
mod images;
mod links;
mod spelling;

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{Emitter, Manager};
use tauri_plugin_fs::FsExt;

/// Notes waiting for the page to open them: those the app was started with, then any sent by
/// a later launch (see the single-instance plugin in `run`).
#[derive(Default)]
struct PendingFiles(Mutex<Vec<String>>);

/// The notes among `args` (a command line without the program itself). A relative path is
/// taken from `cwd`, the folder the launch came from.
fn note_args<I: IntoIterator<Item = String>>(args: I, cwd: &Path) -> Vec<PathBuf> {
    args.into_iter()
        .map(|arg| {
            let path = PathBuf::from(arg);
            if path.is_relative() { cwd.join(path) } else { path }
        })
        .filter(|path| {
            let is_md = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| matches!(e.to_lowercase().as_str(), "md" | "markdown" | "mdx" | "txt"))
                .unwrap_or(false);
            is_md && path.is_file()
        })
        .collect()
}

/// Queues notes for the page, each added to the file-system scope so the UI may read it.
fn queue_files(app: &tauri::AppHandle, paths: Vec<PathBuf>) {
    let state = app.state::<PendingFiles>();
    let mut pending = state.0.lock().unwrap_or_else(|e| e.into_inner());
    for path in paths {
        let _ = app.fs_scope().allow_file(&path);
        pending.push(path.to_string_lossy().into_owned());
    }
}

/// Markdown files to open: those passed on the command line (double-clicked in Explorer, or
/// "Open with"), then any sent since by another launch. Each is handed over once.
#[tauri::command]
fn launch_files(state: tauri::State<'_, PendingFiles>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap_or_else(|e| e.into_inner()))
}

/// The window starts hidden so no blank frame shows while the page loads; the UI calls this
/// once it has painted.
#[tauri::command]
fn show_main_window(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
    }
}

/// Whether the main window may load `url`. Only the app's own pages may load there: a link in
/// a note or a diagram must never replace the editor with a web page, which would look like
/// part of the app. Web links are opened in the user's browser by the page instead.
fn allowed_navigation(url: &tauri::Url) -> bool {
    match url.scheme() {
        // The built app: tauri://localhost (macOS, Linux) or http(s)://tauri.localhost (Windows).
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => match url.host_str() {
            Some("tauri.localhost") => true,
            // The Vite dev server, while developing only.
            Some("localhost") | Some("127.0.0.1") => cfg!(dev),
            _ => false,
        },
        // about:blank and about:srcdoc (the print frame) load nothing from anywhere.
        "about" => true,
        _ => false,
    }
}

/// The main window, from its entry in tauri.conf.json, with navigation locked to the app and
/// no new windows (window.open, target="_blank", middle-click) at all.
fn create_main_window(app: &tauri::App) -> tauri::Result<()> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "main")
        .cloned()
        .expect("tauri.conf.json defines the main window");
    tauri::WebviewWindowBuilder::from_config(app.handle(), &config)?
        .on_navigation(allowed_navigation)
        .on_new_window(|_url, _features| tauri::webview::NewWindowResponse::Deny)
        .build()?;
    Ok(())
}

/// The macOS menu bar: Tauri's usual one, except that Close Window is Cmd+Shift+W. Its own
/// puts it on Cmd+W, which the app uses to close a tab. Built (but not shown) on other systems
/// too, so a mistake here shows up on any of them.
#[cfg(desktop)]
fn mac_menu(app: &tauri::AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{AboutMetadata, MenuBuilder, MenuItem, SubmenuBuilder};

    let info = app.package_info();
    let about = AboutMetadata {
        name: Some(info.name.clone()),
        version: Some(info.version.to_string()),
        ..Default::default()
    };
    let main = SubmenuBuilder::new(app, &info.name)
        .about(Some(about))
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .separator()
        .quit()
        .build()?;
    let close = MenuItem::with_id(app, "close-window", "Close Window", true, Some("CmdOrCtrl+Shift+W"))?;
    let file = SubmenuBuilder::new(app, "File").item(&close).build()?;
    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let view = SubmenuBuilder::new(app, "View").fullscreen().build()?;
    let window = SubmenuBuilder::new(app, "Window").minimize().maximize().build()?;
    MenuBuilder::new(app).items(&[&main, &file, &edit, &view, &window]).build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // First, so a second launch hands over its notes and quits before anything else starts.
    // The running app queues them, tells the page and comes to the front.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
        queue_files(app, note_args(argv.into_iter().skip(1), Path::new(&cwd)));
        let _ = app.emit("open-files", ());
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }
    }));
    builder
        .manage(PendingFiles::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        // Opens web links in the default browser, from Rust only (links::open_link asks first).
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            launch_files,
            show_main_window,
            files::read_document,
            files::save_document,
            access::remember_access,
            access::remembered_access,
            access::forget_access,
            drafts::draft_save,
            drafts::draft_load,
            drafts::drafts_keep,
            drafts::drafts_clear,
            images::fetch_image,
            images::read_image,
            links::open_link,
            spelling::spell_check,
            spelling::spell_suggest,
            spelling::spell_words,
            spelling::spell_add_word,
            spelling::spell_remove_word,
            github::github_device_start,
            github::github_device_poll,
            github::github_status,
            github::github_sign_out,
            github::github_api_get,
            // Writing: proposals on the user's own branches only (src/github/write.rs).
            github::write::github_repo_access,
            github::write::github_start_proposal,
            github::write::github_save_proposal,
            github::write::github_open_pull,
            github::write::github_send_for_review,
            github::write::github_proposal_status,
            github::write::github_find_pull,
            github::write::github_bring_in_latest
        ])
        .setup(|app| {
            // Before the page loads: reopen access to recently used folders (a limited list,
            // see access.rs) and delete recovery drafts nobody came back for.
            access::restore(app.handle());
            drafts::expire_old(app.handle());
            if let Ok(cwd) = std::env::current_dir() {
                queue_files(app.handle(), note_args(std::env::args().skip(1), &cwd));
            }
            create_main_window(app)?;
            // In-app updates: the updater checks GitHub releases (see tauri.conf.json); the process
            // plugin restarts the app once an update is installed.
            #[cfg(desktop)]
            {
                app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
                app.handle().plugin(tauri_plugin_process::init())?;

                if cfg!(target_os = "macos") {
                    app.set_menu(mac_menu(app.handle())?)?;
                    app.on_menu_event(|app, event| {
                        if event.id() == "close-window" {
                            if let Some(w) = app.get_webview_window("main") {
                                let _ = w.close();
                            }
                        }
                    });
                }
            }
            // Safety net: if the page never asks, show the window anyway.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(4));
                if let Some(w) = handle.get_webview_window("main") {
                    let _ = w.show();
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running markdown-flow");
}

#[cfg(test)]
mod tests {
    use super::{allowed_navigation, note_args};

    fn ok(u: &str) -> bool {
        allowed_navigation(&tauri::Url::parse(u).unwrap())
    }

    #[test]
    fn the_app_itself_may_load() {
        assert!(ok("tauri://localhost/index.html"));
        assert!(ok("http://tauri.localhost/"));
        assert!(ok("https://tauri.localhost/assets/x.js"));
        assert!(ok("about:blank"));
        assert!(ok("about:srcdoc"));
    }

    #[test]
    fn nothing_else_may_load() {
        assert!(!ok("https://github.com/login"));
        assert!(!ok("http://evil.example/"));
        assert!(!ok("https://tauri.localhost.evil.example/"));
        assert!(!ok("tauri://evil.example/"));
        assert!(!ok("file:///C:/Windows/win.ini"));
        assert!(!ok("javascript:alert(1)"));
        assert!(!ok("data:text/html,<script>alert(1)</script>"));
    }

    #[test]
    fn only_existing_notes_are_opened() {
        let dir = std::env::temp_dir().join(format!("mf-note-args-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.md"), "# a").unwrap();
        std::fs::write(dir.join("b.exe"), "").unwrap();
        let args = ["a.md", "b.exe", "missing.md", "--flag"].map(String::from);
        let found = note_args(args, &dir);
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(found, vec![dir.join("a.md")]);
    }

    #[test]
    fn localhost_only_in_development() {
        assert_eq!(ok("http://localhost:1420/"), cfg!(dev));
    }
}
