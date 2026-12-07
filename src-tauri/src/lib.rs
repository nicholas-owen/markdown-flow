mod github;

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
        // Remembers folders and files the user picked, so they can be reopened next launch.
        .plugin(tauri_plugin_persisted_scope::init())
        // Opens web links in the default browser.
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            launch_files,
            show_main_window,
            github::github_device_start,
            github::github_device_poll,
            github::github_status,
            github::github_sign_out,
            github::github_api_get
        ])
        .setup(|app| {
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
