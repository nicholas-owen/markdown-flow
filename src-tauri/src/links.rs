//! Opening web links in the user's browser.
//!
//! The page used to hold the opener plugin's permission, so any script in it could open any
//! web address with no one asking. Script that had read a note or a private repository could
//! carry it out of the app in the address itself (`https://attacker.example/?d=...`). Now the
//! page can only ask, and the user sees where a link goes, and agrees, before it opens.

use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Url};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

/// Longer addresses are refused: no real link needs more, and a long one can carry data out.
pub const MAX_LINK: usize = 2048;
/// The page GitHub sends the user to during sign-in. It opens without asking: the app itself
/// starts that step, and the address carries nothing of the user's.
const GITHUB_DEVICE_PAGE: &str = "https://github.com/login/device";
/// At most one link a second, so a page cannot pile up dialogs or tabs.
const MIN_GAP: Duration = Duration::from_secs(1);

/// A web address that may be offered to the user, or why not.
pub fn validate_link(url: &str) -> Result<Url, String> {
    if url.len() > MAX_LINK {
        return Err("That link is too long to open".into());
    }
    let u = Url::parse(url.trim()).map_err(|_| "That is not a web address".to_string())?;
    if !matches!(u.scheme(), "http" | "https") {
        return Err("Only web (http and https) links are opened".into());
    }
    if u.host_str().is_none_or(str::is_empty) {
        return Err("That link has no website in it".into());
    }
    if !u.username().is_empty() || u.password().is_some() {
        // "https://github.com@evil.example/" reads like GitHub but goes to evil.example.
        return Err("Links with a user name or password in them are not opened".into());
    }
    Ok(u)
}

/// True only for GitHub's sign-in page itself, with nothing added.
pub fn is_github_device_page(u: &Url) -> bool {
    u.as_str() == GITHUB_DEVICE_PAGE || u.as_str() == format!("{GITHUB_DEVICE_PAGE}/")
}

/// What the confirmation shows. The host is in its plain (punycode) form, so a look-alike
/// name in another alphabet cannot pass for the real one.
pub fn confirmation_text(u: &Url) -> String {
    let full = u.as_str();
    let shown = if full.chars().count() > 300 { format!("{}…", full.chars().take(300).collect::<String>()) } else { full.to_string() };
    format!("Open this link in your browser?\n\nWebsite: {}\n\n{}", u.host_str().unwrap_or(""), shown)
}

static LAST_OPEN: Mutex<Option<Instant>> = Mutex::new(None);

fn too_soon() -> bool {
    let mut last = LAST_OPEN.lock().unwrap_or_else(|e| e.into_inner());
    let now = Instant::now();
    if last.is_some_and(|t| now.duration_since(t) < MIN_GAP) {
        return true;
    }
    *last = Some(now);
    false
}

/// Opens a web link in the user's default browser after they agree. Resolves to whether it
/// was opened (false: the user said no).
#[tauri::command]
pub async fn open_link(app: AppHandle, url: String) -> Result<bool, String> {
    let u = validate_link(&url)?;
    if too_soon() {
        return Err("Links are opened one at a time. Try again in a moment.".into());
    }
    if !is_github_device_page(&u) {
        let (tx, mut rx) = tauri::async_runtime::channel::<bool>(1);
        let mut dialog = app
            .dialog()
            .message(confirmation_text(&u))
            .title("Open link")
            .kind(MessageDialogKind::Info)
            .buttons(MessageDialogButtons::OkCancelCustom("Open".into(), "Cancel".into()));
        if let Some(w) = app.get_webview_window("main") {
            dialog = dialog.parent(&w);
        }
        dialog.show(move |ok| {
            let _ = tx.try_send(ok);
        });
        if !rx.recv().await.unwrap_or(false) {
            return Ok(false);
        }
    }
    app.opener().open_url(u.as_str(), None::<&str>).map_err(|e| e.to_string())?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn web_links_are_accepted() {
        assert_eq!(validate_link("https://example.com/a?b=c#d").unwrap().host_str(), Some("example.com"));
        assert!(validate_link(" http://example.com ").is_ok());
    }

    #[test]
    fn other_links_are_refused() {
        for u in [
            "javascript:alert(1)",
            "file:///C:/Windows/win.ini",
            "data:text/html,x",
            "ms-settings:privacy",
            "mailto:a@b.c",
            "ftp://example.com/",
            "//example.com",
            "https://github.com@evil.example/",
            "https://user:pass@example.com/",
            "not a link",
        ] {
            assert!(validate_link(u).is_err(), "{u}");
        }
    }

    #[test]
    fn long_links_are_refused() {
        let long = format!("https://example.com/?d={}", "x".repeat(MAX_LINK));
        assert!(validate_link(&long).is_err());
    }

    #[test]
    fn only_the_bare_github_sign_in_page_skips_the_question() {
        let ok = |s: &str| is_github_device_page(&validate_link(s).unwrap());
        assert!(ok("https://github.com/login/device"));
        assert!(!ok("https://github.com/login/device?d=secret"));
        assert!(!ok("https://github.com/login/device#x"));
        assert!(!ok("https://github.com/login/device/../../evil"));
        assert!(!ok("http://github.com/login/device"));
        assert!(!ok("https://github.com.evil.example/login/device"));
    }

    #[test]
    fn the_question_names_the_real_website() {
        let text = confirmation_text(&validate_link("https://xn--80ak6aa92e.com/path").unwrap());
        assert!(text.contains("Website: xn--80ak6aa92e.com"));
        let unicode = confirmation_text(&validate_link("https://аррӏе.com/").unwrap());
        assert!(unicode.contains("Website: xn--"), "{unicode}");
    }
}
