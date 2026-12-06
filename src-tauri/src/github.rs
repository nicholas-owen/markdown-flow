//! GitHub sign-in and API access.
//!
//! Sign-in is GitHub's *device flow*: the app shows a short code, the user approves it on
//! github.com in their own browser, and the app polls until GitHub hands back a token. No
//! password and no client secret are involved. The token is kept in the operating system's
//! credential store, and only this file ever sees it: the web view asks for API calls by
//! path and gets the answer back, so a note (or anything else in the page) cannot read it.

use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};

/// The public client ID of the markdown-flow GitHub App (Settings > Developer settings >
/// GitHub Apps, with "Enable Device Flow" ticked). A client ID is not a secret.
const CLIENT_ID: &str = "Iv23liqugKaBUPocAKdg";

const SERVICE: &str = "markdown-flow";
const ACCOUNT: &str = "github";
const API: &str = "https://api.github.com";
const API_VERSION: &str = "2022-11-28";

#[derive(Serialize, Deserialize, Clone)]
struct Tokens {
    access: String,
    refresh: Option<String>,
    /// Seconds since 1970 when `access` stops working, if it expires.
    expires_at: Option<u64>,
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, ACCOUNT).map_err(|e| e.to_string())
}

fn load() -> Option<Tokens> {
    let text = entry().ok()?.get_password().ok()?;
    serde_json::from_str(&text).ok()
}

fn save(tokens: &Tokens) -> Result<(), String> {
    let text = serde_json::to_string(tokens).map_err(|e| e.to_string())?;
    entry()?.set_password(&text).map_err(|e| e.to_string())
}

fn clear() {
    if let Ok(e) = entry() {
        let _ = e.delete_credential();
    }
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("markdown-flow")
        .build()
        .map_err(|e| e.to_string())
}

fn need_client_id() -> Result<(), String> {
    if CLIENT_ID.is_empty() {
        Err("GitHub sign-in is not set up in this build (no client ID).".into())
    } else {
        Ok(())
    }
}

/// What GitHub's token endpoint answers: either tokens or an `error` name.
#[derive(Deserialize)]
struct TokenReply {
    access_token: Option<String>,
    refresh_token: Option<String>,
    expires_in: Option<u64>,
    error: Option<String>,
    interval: Option<u64>,
}

fn tokens_from(reply: &TokenReply) -> Option<Tokens> {
    Some(Tokens {
        access: reply.access_token.clone()?,
        refresh: reply.refresh_token.clone(),
        expires_at: reply.expires_in.map(|s| now() + s),
    })
}

async fn token_request(form: &[(&str, &str)]) -> Result<TokenReply, String> {
    client()?
        .post("https://github.com/login/oauth/access_token")
        .header("Accept", "application/json")
        .form(form)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json::<TokenReply>()
        .await
        .map_err(|e| e.to_string())
}

/// Trades the single-use refresh token for a new pair and stores it.
async fn refresh(old: &Tokens) -> Result<Tokens, String> {
    let refresh_token = old.refresh.as_deref().ok_or("Signed out")?;
    let reply = token_request(&[
        ("client_id", CLIENT_ID),
        ("grant_type", "refresh_token"),
        ("refresh_token", refresh_token),
    ])
    .await?;
    match tokens_from(&reply) {
        Some(t) => {
            save(&t)?;
            Ok(t)
        }
        None => {
            // The refresh token is spent or revoked: the user has to sign in again.
            clear();
            Err("Signed out".into())
        }
    }
}

/// A working access token, refreshed first if it is about to expire.
async fn access_token() -> Result<String, String> {
    let tokens = load().ok_or("Not signed in to GitHub")?;
    match tokens.expires_at {
        Some(at) if now() + 60 >= at => Ok(refresh(&tokens).await?.access),
        _ => Ok(tokens.access),
    }
}

// ---- Commands the page can call -------------------------------------------------------------

#[derive(Serialize, Deserialize)]
pub struct DeviceStart {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

/// Step 1 of sign-in: asks GitHub for a code the user types in at github.com/login/device.
#[tauri::command]
pub async fn github_device_start() -> Result<DeviceStart, String> {
    need_client_id()?;
    client()?
        .post("https://github.com/login/device/code")
        .header("Accept", "application/json")
        .form(&[("client_id", CLIENT_ID)])
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json::<DeviceStart>()
        .await
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct PollResult {
    /// "pending", "slow_down", "done", "denied" or "expired".
    pub status: &'static str,
    /// The wait between checks GitHub now asks for, when it changed.
    pub interval: Option<u64>,
}

/// Step 2: checks once whether the user has approved. The page repeats this at the interval.
#[tauri::command]
pub async fn github_device_poll(device_code: String) -> Result<PollResult, String> {
    need_client_id()?;
    let reply = token_request(&[
        ("client_id", CLIENT_ID),
        ("device_code", device_code.as_str()),
        ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
    ])
    .await?;
    if let Some(t) = tokens_from(&reply) {
        save(&t)?;
        return Ok(PollResult { status: "done", interval: None });
    }
    let status = match reply.error.as_deref() {
        Some("authorization_pending") => "pending",
        Some("slow_down") => "slow_down",
        Some("expired_token") | Some("token_expired") => "expired",
        Some("access_denied") => "denied",
        Some(other) => return Err(format!("GitHub sign-in failed: {other}")),
        None => return Err("GitHub sign-in failed".into()),
    };
    Ok(PollResult { status, interval: reply.interval })
}

#[derive(Serialize)]
pub struct GithubStatus {
    pub configured: bool,
    pub signed_in: bool,
    pub login: Option<String>,
}

/// Whether a sign-in is stored and still accepted, and whose it is.
#[tauri::command]
pub async fn github_status() -> GithubStatus {
    if CLIENT_ID.is_empty() {
        return GithubStatus { configured: false, signed_in: false, login: None };
    }
    let answer = api_get("/user").await;
    match answer {
        Ok(r) if r.status == 200 => {
            let login = serde_json::from_str::<serde_json::Value>(&r.body)
                .ok()
                .and_then(|v| v.get("login").and_then(|l| l.as_str().map(String::from)));
            GithubStatus { configured: true, signed_in: true, login }
        }
        _ => GithubStatus { configured: true, signed_in: false, login: None },
    }
}

/// Forgets the stored sign-in. (Revoking the app entirely is done on github.com.)
#[tauri::command]
pub fn github_sign_out() {
    clear();
}

#[derive(Serialize)]
pub struct ApiReply {
    pub status: u16,
    pub body: String,
}

async fn get_once(path: &str, token: &str) -> Result<ApiReply, String> {
    let res = client()?
        .get(format!("{API}{path}"))
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = res.status().as_u16();
    let body = res.text().await.map_err(|e| e.to_string())?;
    Ok(ApiReply { status, body })
}

async fn api_get(path: &str) -> Result<ApiReply, String> {
    // Only api.github.com paths: the page can name a path, never a host.
    if !path.starts_with('/') || path.starts_with("//") || path.contains("..") || path.contains('\\') {
        return Err("Not a GitHub API path".into());
    }
    let token = access_token().await?;
    let first = get_once(path, &token).await?;
    if first.status != 401 {
        return Ok(first);
    }
    // The token was rejected early (for example revoked or already rotated): try one refresh.
    let tokens = load().ok_or("Not signed in to GitHub")?;
    let fresh = refresh(&tokens).await?;
    get_once(path, &fresh.access).await
}

/// A read-only GET against api.github.com with the stored token attached.
#[tauri::command]
pub async fn github_api_get(path: String) -> Result<ApiReply, String> {
    api_get(&path).await
}
