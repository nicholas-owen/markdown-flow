mod access;
mod drafts;
mod files;
mod github;
mod images;
mod links;

use tauri::Manager;
use tauri_plugin_fs::FsExt;

/// Markdown files passed on the command line (e.g. double-clicked in Explorer, or
/// "Open with"). Each is added to the file-system scope so the UI may read it.
#[tauri::command]
fn launch_files(app: tauri::AppHandle) -> Vec<String> {
    let mut out = Vec::new();
    for arg in std::env::args().skip(1) {
        let path = std::path::PathBuf::from(&arg);
        let is_md = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| matches!(e.to_lowercase().as_str(), "md" | "markdown" | "mdx" | "txt"))
            .unwrap_or(false);
        if path.is_file() && is_md {
            let _ = app.fs_scope().allow_file(&path);
            out.push(arg);
        }
    }
    out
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
    tauri::Builder::default()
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
            github::github_device_start,
            github::github_device_poll,
            github::github_status,
            github::github_sign_out,
            github::github_api_get
        ])
        .setup(|app| {
            // Before the page loads: reopen access to recently used folders (a limited list,
            // see access.rs) and delete recovery drafts nobody came back for.
            access::restore(app.handle());
            drafts::expire_old(app.handle());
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
    use super::allowed_navigation;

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
    fn localhost_only_in_development() {
        assert_eq!(ok("http://localhost:1420/"), cfg!(dev));
    }
}
