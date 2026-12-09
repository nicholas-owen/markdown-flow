//! Pictures in notes.
//!
//! The page may not load anything from the web (the Content Security Policy has no remote
//! `img-src`), so a note cannot ping a tracking server just by being opened. When the user
//! asks to see a web image, Rust fetches it here, with a time limit, a size cap and an image
//! type check, and the page shows it as a `data:` URL. Pictures next to a note are read here
//! too, from inside the folders the user opened.

use crate::files::{check_location, read_capped, real_path};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::Duration;
use tauri::{AppHandle, Url};
use tauri_plugin_fs::FsExt;

/// The largest picture shown.
pub const MAX_IMAGE: u64 = 10 * 1024 * 1024;

/// The picture types shown, by file extension.
pub fn mime_for_extension(ext: &str) -> Option<&'static str> {
    Some(match ext.to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        // Safe as a picture: an SVG shown through <img> runs no script and loads nothing.
        "svg" => "image/svg+xml",
        _ => return None,
    })
}

/// The picture types accepted from the web, by the `Content-Type` the server sends.
pub fn allowed_content_type(header: &str) -> Option<&'static str> {
    let t = header.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    Some(match t.as_str() {
        "image/png" => "image/png",
        "image/jpeg" | "image/jpg" | "image/pjpeg" => "image/jpeg",
        "image/gif" => "image/gif",
        "image/webp" => "image/webp",
        "image/avif" => "image/avif",
        "image/bmp" => "image/bmp",
        "image/x-icon" | "image/vnd.microsoft.icon" => "image/x-icon",
        "image/svg+xml" => "image/svg+xml",
        _ => return None,
    })
}

fn private_v4(ip: Ipv4Addr) -> bool {
    let [a, b, ..] = ip.octets();
    ip.is_loopback() || ip.is_private() || ip.is_link_local() || ip.is_unspecified() || ip.is_broadcast()
        // 100.64.0.0/10, shared address space (carrier-grade NAT)
        || (a == 100 && (64..128).contains(&b))
}

fn private_v6(ip: Ipv6Addr) -> bool {
    let s = ip.segments();
    ip.is_loopback() || ip.is_unspecified()
        || (s[0] & 0xfe00) == 0xfc00 // unique local
        || (s[0] & 0xffc0) == 0xfe80 // link local
        || ip.to_ipv4_mapped().is_some_and(private_v4)
}

/// A web address a picture may be fetched from: `http(s)`, no user name or password, and not
/// this computer or the local network by name or number, so a note cannot use the app to
/// reach a router's or printer's web page.
pub fn check_image_url(url: &Url) -> Result<(), String> {
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Only web pictures (http and https) are fetched".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("Picture addresses with a user name or password are not fetched".into());
    }
    // The URL parser has already turned every spelling of a number (0x7f.1, 2130706433, …)
    // into its plain form, so parsing the host text finds all of them.
    let host = url.host_str().unwrap_or("").trim_start_matches('[').trim_end_matches(']');
    let d = host.trim_end_matches('.').to_ascii_lowercase();
    let local = d.is_empty()
        || d == "localhost"
        || d.ends_with(".localhost")
        || d.ends_with(".local")
        || d.ends_with(".internal")
        || d.parse::<IpAddr>().is_ok_and(|ip| match ip {
            IpAddr::V4(v) => private_v4(v),
            IpAddr::V6(v) => private_v6(v),
        });
    if local {
        return Err("Pictures on this computer or the local network are not fetched".into());
    }
    Ok(())
}

fn client() -> Result<reqwest::Client, String> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(c) = CLIENT.get() {
        return Ok(c.clone());
    }
    let c = reqwest::Client::builder()
        .user_agent(concat!("markdown-flow/", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() < 3 && check_image_url(attempt.url()).is_ok() { attempt.follow() } else { attempt.stop() }
        }))
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;
    Ok(CLIENT.get_or_init(|| c).clone())
}

/// Standard base64, for `data:` URLs.
pub fn base64(bytes: &[u8]) -> String {
    const A: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (chunk[0] as u32) << 16 | (*chunk.get(1).unwrap_or(&0) as u32) << 8 | *chunk.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(A[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

fn data_url(mime: &str, bytes: &[u8]) -> String {
    format!("data:{mime};base64,{}", base64(bytes))
}

/// Fetches a web picture the user asked to see, as a `data:` URL.
#[tauri::command]
pub async fn fetch_image(url: String) -> Result<String, String> {
    if url.len() > crate::links::MAX_LINK {
        return Err("That picture address is too long".into());
    }
    let u = Url::parse(url.trim()).map_err(|_| "That is not a web address".to_string())?;
    check_image_url(&u)?;
    let mut res = client()?.get(u).send().await.map_err(|e| e.without_url().to_string())?;
    if !res.status().is_success() {
        return Err(format!("The website answered {}", res.status()));
    }
    let mime = res
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .and_then(allowed_content_type)
        .ok_or("That address is not a picture")?;
    if res.content_length().is_some_and(|n| n > MAX_IMAGE) {
        return Err("That picture is too large".into());
    }
    let mut body = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|e| e.without_url().to_string())? {
        if (body.len() + chunk.len()) as u64 > MAX_IMAGE {
            return Err("That picture is too large".into());
        }
        body.extend_from_slice(&chunk);
    }
    Ok(data_url(mime, &body))
}

/// Reads a picture from inside the files and folders the user opened, as a `data:` URL.
#[tauri::command]
pub async fn read_image(app: AppHandle, path: String) -> Result<String, String> {
    let path = PathBuf::from(path);
    let mime_of = |p: &std::path::Path| p.extension().and_then(|e| e.to_str()).and_then(mime_for_extension);
    mime_of(&path).ok_or("That is not a picture")?;
    check_location(&path, "open").map_err(|e| e.message)?;
    if !app.fs_scope().is_allowed(&path) {
        return Err("Pictures are shown from inside the folders you have opened".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let target = real_path(&path).map_err(|e| e.message)?;
        let mime = mime_of(&target).ok_or("That is not a picture")?;
        check_location(&target, "open").map_err(|e| e.message)?;
        let bytes = read_capped(&target, MAX_IMAGE).map_err(|e| e.message)?;
        Ok(data_url(mime, &bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_matches_the_standard() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
        assert_eq!(base64(&[0xff, 0xfe, 0x00]), "//4A");
    }

    #[test]
    fn only_pictures_are_accepted() {
        assert_eq!(allowed_content_type("image/PNG; charset=binary"), Some("image/png"));
        assert_eq!(allowed_content_type("image/svg+xml"), Some("image/svg+xml"));
        for t in ["text/html", "application/javascript", "image/x-unknown", "", "application/octet-stream"] {
            assert_eq!(allowed_content_type(t), None, "{t}");
        }
        assert_eq!(mime_for_extension("JPG"), Some("image/jpeg"));
        assert_eq!(mime_for_extension("exe"), None);
    }

    #[test]
    fn web_pictures_only() {
        let ok = |s: &str| check_image_url(&Url::parse(s).unwrap()).is_ok();
        assert!(ok("https://example.com/a.png"));
        assert!(ok("http://8.8.8.8/a.png"));
        for bad in [
            "file:///C:/x.png",
            "data:image/png;base64,AA==",
            "ftp://example.com/a.png",
            "http://localhost/a.png",
            "http://app.localhost/a.png",
            "http://printer.local/a.png",
            "http://127.0.0.1/a.png",
            "http://10.0.0.1/a.png",
            "http://192.168.1.1/a.png",
            "http://172.16.0.1/a.png",
            "http://169.254.169.254/latest/meta-data",
            "http://100.64.0.1/a.png",
            "http://0.0.0.0/a.png",
            "http://[::1]/a.png",
            "http://[fd00::1]/a.png",
            "http://[fe80::1]/a.png",
            "http://[::ffff:127.0.0.1]/a.png",
            "http://0x7f.1/a.png",
            "http://2130706433/a.png",
            "https://user:pw@example.com/a.png",
        ] {
            assert!(!ok(bad), "{bad}");
        }
    }
}
