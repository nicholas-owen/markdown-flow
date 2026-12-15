//! GitHub sign-in and API access.
//!
//! Sign-in is GitHub's *device flow*: the app shows a short code, the user approves it on
//! github.com in their own browser, and the app polls until GitHub hands back a token. No
//! password and no client secret are involved. The token is kept in the operating system's
//! credential store, and only this file ever sees it: the web view asks for API calls by
//! path and gets the answer back, so a note (or anything else in the page) cannot read it.

use serde::{Deserialize, Serialize};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::async_runtime::Mutex;

pub mod rules;
pub mod write;

/// The public client ID of the markdown-flow GitHub App (Settings > Developer settings >
/// GitHub Apps, with "Enable Device Flow" ticked). A client ID is not a secret.
const CLIENT_ID: &str = "Iv23liqugKaBUPocAKdg";

const SERVICE: &str = "markdown-flow";
const ACCOUNT: &str = "github";
const API: &str = "https://api.github.com";
const API_VERSION: &str = "2022-11-28";
/// The most the app reads from one answer. A whole-repository tree or a large file stays far
/// below this; anything bigger is refused rather than held in memory.
const MAX_BODY: usize = 32 * 1024 * 1024;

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
    remember_login(None);
}

/// The signed-in user's GitHub name, learnt from `/user`. Write commands need it to name and
/// check the user's own branches, and must not take it from the page.
static LOGIN: OnceLock<std::sync::Mutex<Option<String>>> = OnceLock::new();

fn remember_login(login: Option<String>) {
    let cell = LOGIN.get_or_init(|| std::sync::Mutex::new(None));
    *cell.lock().unwrap_or_else(|e| e.into_inner()) = login;
}

/// The signed-in user's name: remembered, or asked of GitHub.
pub(crate) async fn login() -> Result<String, String> {
    if let Some(l) = LOGIN.get().and_then(|c| c.lock().ok().and_then(|g| g.clone())) {
        return Ok(l);
    }
    let r = send(reqwest::Method::GET, "/user", None).await?;
    let login = (r.status == 200)
        .then(|| serde_json::from_str::<serde_json::Value>(&r.body).ok())
        .flatten()
        .and_then(|v| v.get("login").and_then(|l| l.as_str().map(String::from)))
        .filter(|l| rules::valid_owner(l))
        .ok_or("Not signed in to GitHub")?;
    remember_login(Some(login.clone()));
    Ok(login)
}

/// One HTTPS client for every GitHub call: connections are reused, every request has a time
/// limit (so a stalled network never hangs the app), plain HTTP is refused, and a redirect is
/// only followed to GitHub itself.
fn client() -> Result<reqwest::Client, String> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(c) = CLIENT.get() {
        return Ok(c.clone());
    }
    let c = reqwest::Client::builder()
        .user_agent(concat!("markdown-flow/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            let to_github = attempt.url().scheme() == "https"
                && matches!(attempt.url().host_str(), Some("api.github.com") | Some("github.com"));
            if to_github && attempt.previous().len() < 5 { attempt.follow() } else { attempt.stop() }
        }))
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())?;
    Ok(CLIENT.get_or_init(|| c).clone())
}

/// Only one token refresh at a time. GitHub's refresh tokens work once: two refreshes at the
/// same moment would make the second fail and, before this lock, sign the user out.
static REFRESH: OnceLock<Mutex<()>> = OnceLock::new();
fn refresh_lock() -> &'static Mutex<()> {
    REFRESH.get_or_init(|| Mutex::new(()))
}

/// The GitHub API requests the app makes, and no others. The page names a path, so without
/// this list any script in the page could read anything the sign-in can reach.
pub fn allowed_api_path(path: &str) -> bool {
    if !path.starts_with('/') || path.starts_with("//") || path.contains("..") || path.contains('\\') || path.contains('#') {
        return false;
    }
    let (p, query) = path.split_once('?').unwrap_or((path, ""));
    // Query: only paging and the recursive-tree switch, with numbers.
    let query_ok = query.is_empty()
        || query.split('&').all(|pair| {
            let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
            matches!(k, "per_page" | "page" | "recursive") && !v.is_empty() && v.len() <= 4 && v.bytes().all(|b| b.is_ascii_digit())
        });
    if !query_ok {
        return false;
    }
    let owner = |x: &str| !x.is_empty() && x.len() <= 39 && x.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    let repo = |x: &str| !x.is_empty() && x != "." && x.len() <= 100 && x.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b));
    let number = |x: &str| !x.is_empty() && x.len() <= 20 && x.bytes().all(|b| b.is_ascii_digit());
    let sha = |x: &str| (x.len() == 40 || x.len() == 64) && x.bytes().all(|b| b.is_ascii_hexdigit());
    // A branch, tag or commit, URL-encoded by the page (so "/" arrives as %2F).
    // URLs treat "%2e" as a dot, so "%2e%2e" would climb a level like "..": refused.
    let git_ref = |x: &str| {
        let dots = x.to_ascii_lowercase().replace("%2e", ".");
        !x.is_empty() && dots != "." && dots != ".." && x.len() <= 400 && x.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.~%".contains(&b))
    };
    let parts: Vec<&str> = p[1..].split('/').collect();
    match parts.as_slice() {
        ["user"] | ["user", "installations"] => true,
        ["user", "installations", id, "repositories"] => number(id),
        ["repos", o, r] | ["repos", o, r, "branches"] => owner(o) && repo(r),
        // One branch, for the commit it points at: which version of the files was opened.
        ["repos", o, r, "branches", b] => owner(o) && repo(r) && git_ref(b),
        ["repos", o, r, "git", "trees", t] => owner(o) && repo(r) && git_ref(t),
        ["repos", o, r, "git", "blobs", s] => owner(o) && repo(r) && sha(s),
        _ => false,
    }
}

/// Reads an answer's body, refusing anything larger than `MAX_BODY`.
async fn read_body(mut res: reqwest::Response) -> Result<String, String> {
    if res.content_length().is_some_and(|n| n > MAX_BODY as u64) {
        return Err("GitHub's answer is too large to open".into());
    }
    let mut body = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|e| e.to_string())? {
        if body.len() + chunk.len() > MAX_BODY {
            return Err("GitHub's answer is too large to open".into());
        }
        body.extend_from_slice(&chunk);
    }
    Ok(String::from_utf8_lossy(&body).into_owned())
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

/// The answers to a refresh that mean the stored sign-in is no longer any good.
pub fn refresh_rejected(error: Option<&str>) -> bool {
    matches!(error, Some("bad_refresh_token") | Some("invalid_grant") | Some("unauthorized_client") | Some("incorrect_client_credentials"))
}

/// Trades the single-use refresh token for a new pair and stores it. Call only while holding
/// `refresh_lock()`.
async fn refresh(old: &Tokens) -> Result<Tokens, String> {
    let refresh_token = old.refresh.as_deref().ok_or("Signed out")?;
    let reply = token_request(&[
        ("client_id", CLIENT_ID),
        ("grant_type", "refresh_token"),
        ("refresh_token", refresh_token),
    ])
    .await?;
    if let Some(t) = tokens_from(&reply) {
        save(&t)?;
        return Ok(t);
    }
    if refresh_rejected(reply.error.as_deref()) {
        // The refresh token is spent or revoked: the user has to sign in again.
        clear();
        return Err("Signed out".into());
    }
    // Anything else (GitHub having a bad moment, say) keeps the sign-in for next time.
    Err(format!("Could not renew the GitHub sign-in ({})", reply.error.as_deref().unwrap_or("no answer")))
}

fn expiring(t: &Tokens) -> bool {
    t.expires_at.is_some_and(|at| now() + 60 >= at)
}

/// A working access token, refreshed first if it is about to expire.
async fn access_token() -> Result<String, String> {
    let tokens = load().ok_or("Not signed in to GitHub")?;
    if !expiring(&tokens) {
        return Ok(tokens.access);
    }
    let _one_at_a_time = refresh_lock().lock().await;
    // Another call may have refreshed while this one waited: use its token.
    let tokens = load().ok_or("Not signed in to GitHub")?;
    if !expiring(&tokens) {
        return Ok(tokens.access);
    }
    Ok(refresh(&tokens).await?.access)
}

/// After GitHub refused `rejected`: a token someone else already refreshed, or a fresh one.
async fn token_after_401(rejected: &str) -> Result<String, String> {
    let _one_at_a_time = refresh_lock().lock().await;
    let tokens = load().ok_or("Not signed in to GitHub")?;
    if tokens.access != rejected {
        return Ok(tokens.access);
    }
    Ok(refresh(&tokens).await?.access)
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
        remember_login(None); // perhaps another account: learn it afresh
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
                .and_then(|v| v.get("login").and_then(|l| l.as_str().map(String::from)))
                .filter(|l| rules::valid_owner(l));
            remember_login(login.clone());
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
    /// What kind of refusal this is, for the page to explain in plain words; None when it worked.
    pub kind: Option<&'static str>,
    /// Where to sign on to the organisation, from GitHub's `X-GitHub-SSO` header. Only ever a
    /// github.com address: anything else is dropped here.
    pub sso_url: Option<String>,
    /// Organisations (by number) whose results GitHub left out until the user signs on to them.
    pub sso_orgs: Vec<String>,
}

/// The start of every "couldn't reach GitHub" error, so the page can tell it apart.
pub const OFFLINE: &str = "Could not reach GitHub";

/// Reads GitHub's `X-GitHub-SSO` header: "required; url=https://github.com/orgs/acme/sso?…"
/// when single sign-on is needed, or "partial-results; organizations=21955855,20582480" when a
/// list left some organisations out.
pub fn parse_sso(header: &str) -> (Option<String>, Vec<String>) {
    let mut parts = header.split(';').map(str::trim);
    match parts.next() {
        Some("required") => {
            let url = parts.find_map(|p| p.strip_prefix("url=")).map(str::trim).filter(|u| is_github_page(u)).map(String::from);
            (url, Vec::new())
        }
        Some("partial-results") => {
            let orgs = parts
                .find_map(|p| p.strip_prefix("organizations="))
                .map(|list| {
                    list.split(',')
                        .map(str::trim)
                        .filter(|id| !id.is_empty() && id.len() <= 20 && id.bytes().all(|b| b.is_ascii_digit()))
                        .map(String::from)
                        .collect()
                })
                .unwrap_or_default();
            (None, orgs)
        }
        _ => (None, Vec::new()),
    }
}

/// An https page on github.com itself, with no user name or password tucked into it.
pub fn is_github_page(u: &str) -> bool {
    match reqwest::Url::parse(u) {
        Ok(url) => url.scheme() == "https" && url.host_str() == Some("github.com") && url.username().is_empty() && url.password().is_none() && url.port().is_none(),
        Err(_) => false,
    }
}

/// Sorts a refusal into a kind the page can explain: single sign-on needed, an IP allow list,
/// rate limits, not found (or the app not installed there), forbidden, signed out, or GitHub
/// having trouble. None for an answer that worked.
pub fn error_kind(status: u16, body: &str, sso_required: bool, out_of_requests: bool) -> Option<&'static str> {
    if status < 400 {
        return None;
    }
    let message = body.to_ascii_lowercase();
    Some(if sso_required || message.contains("saml") || message.contains("single sign-on") {
        "sso"
    } else if message.contains("ip allow list") {
        "ip_blocked"
    } else if status == 429 || (status == 403 && (out_of_requests || message.contains("rate limit"))) {
        "rate_limited"
    } else if status == 401 {
        "signed_out"
    } else if status == 409 {
        "conflict"
    } else if status == 404 {
        "not_found"
    } else if status == 403 {
        "forbidden"
    } else if status >= 500 {
        "server"
    } else {
        "other"
    })
}

async fn request_once(method: &reqwest::Method, path: &str, body: Option<&serde_json::Value>, token: &str) -> Result<ApiReply, String> {
    let mut req = client()?
        .request(method.clone(), format!("{API}{path}"))
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .bearer_auth(token);
    if let Some(b) = body {
        req = req.json(b);
    }
    let res = req.send().await.map_err(|e| format!("{OFFLINE} ({e})"))?;
    let status = res.status().as_u16();
    let header = |name: &str| res.headers().get(name).and_then(|v| v.to_str().ok()).map(String::from);
    let sso_header = header("x-github-sso");
    let out_of_requests = header("x-ratelimit-remaining").as_deref() == Some("0");
    let (sso_url, sso_orgs) = sso_header.as_deref().map(parse_sso).unwrap_or_default();
    let sso_required = sso_header.as_deref().is_some_and(|h| h.trim_start().starts_with("required"));
    let body = read_body(res).await?;
    let kind = error_kind(status, &body, sso_required, out_of_requests);
    Ok(ApiReply { status, body, kind, sso_url, sso_orgs })
}

/// One request to api.github.com with the stored token, tried once more with a fresh token if
/// GitHub says the first has run out. Only Rust calls this, with paths it built itself from
/// checked parts (write.rs); the page's own requests go through `api_get` and its allow-list.
pub(crate) async fn send(method: reqwest::Method, path: &str, body: Option<serde_json::Value>) -> Result<ApiReply, String> {
    let token = access_token().await?;
    let first = request_once(&method, path, body.as_ref(), &token).await?;
    if first.status != 401 {
        return Ok(first);
    }
    // The token was rejected early (for example revoked or already rotated): try once more.
    let fresh = token_after_401(&token).await?;
    request_once(&method, path, body.as_ref(), &fresh).await
}

async fn api_get(path: &str) -> Result<ApiReply, String> {
    // Only the requests the app makes, on api.github.com: the page names a path, never a host.
    if !allowed_api_path(path) {
        return Err("Not a GitHub request markdown-flow makes".into());
    }
    send(reqwest::Method::GET, path, None).await
}

/// A read-only GET against api.github.com with the stored token attached.
#[tauri::command]
pub async fn github_api_get(path: String) -> Result<ApiReply, String> {
    api_get(&path).await
}

#[cfg(test)]
mod tests {
    use super::{allowed_api_path, error_kind, is_github_page, parse_sso, refresh_rejected};

    #[test]
    fn the_sign_on_header_is_read_and_only_github_links_kept() {
        let (url, orgs) = parse_sso("required; url=https://github.com/orgs/acme/sso?authorization_request=abc");
        assert_eq!(url.as_deref(), Some("https://github.com/orgs/acme/sso?authorization_request=abc"));
        assert!(orgs.is_empty());
        for bad in [
            "required; url=https://evil.example/orgs/acme/sso",
            "required; url=http://github.com/orgs/acme/sso",
            "required; url=https://github.com@evil.example/x",
            "required; url=https://user:pw@github.com/orgs/acme/sso",
            "required; url=https://github.com:8443/orgs/acme/sso",
            "required; url=javascript:alert(1)",
            "required",
        ] {
            assert_eq!(parse_sso(bad).0, None, "{bad}");
        }
        assert_eq!(parse_sso("partial-results; organizations=21955855,20582480").1, vec!["21955855", "20582480"]);
        assert_eq!(parse_sso("partial-results; organizations=12,abc,,9999999999999999999999").1, vec!["12"]);
        assert_eq!(parse_sso("something-else"), (None, vec![]));
        assert!(is_github_page("https://github.com/orgs/acme/sso"));
        assert!(!is_github_page("https://api.github.com/orgs/acme/sso"));
    }

    #[test]
    fn refusals_are_sorted_into_kinds() {
        assert_eq!(error_kind(200, "{}", false, false), None);
        assert_eq!(error_kind(403, "{}", true, false), Some("sso"));
        assert_eq!(error_kind(403, r#"{"message":"Resource protected by organization SAML enforcement."}"#, false, false), Some("sso"));
        assert_eq!(error_kind(403, r#"{"message":"Although you appear to have the correct authorization credentials, the `acme` organization has an IP allow list enabled"}"#, false, false), Some("ip_blocked"));
        assert_eq!(error_kind(403, "{}", false, true), Some("rate_limited"));
        assert_eq!(error_kind(403, r#"{"message":"API rate limit exceeded"}"#, false, false), Some("rate_limited"));
        assert_eq!(error_kind(429, "{}", false, false), Some("rate_limited"));
        assert_eq!(error_kind(401, "{}", false, false), Some("signed_out"));
        assert_eq!(error_kind(404, "{}", false, false), Some("not_found"));
        assert_eq!(error_kind(409, r#"{"message":"Merge conflict"}"#, false, false), Some("conflict"));
        assert_eq!(error_kind(403, r#"{"message":"Resource not accessible by integration"}"#, false, false), Some("forbidden"));
        assert_eq!(error_kind(502, "", false, false), Some("server"));
        assert_eq!(error_kind(422, "{}", false, false), Some("other"));
    }

    #[test]
    fn the_requests_the_app_makes_are_allowed() {
        for p in [
            "/user",
            "/user/installations?per_page=100",
            "/user/installations/12345/repositories?per_page=100&page=3",
            "/repos/nicholas-owen/markdown-flow",
            "/repos/a-b/c.d_e/branches?per_page=100&page=1",
            "/repos/o/r/branches/main",
            "/repos/o/r/branches/mf%2Falice%2Ftrip-7f3a",
            "/repos/o/r/git/trees/main?recursive=1",
            "/repos/o/r/git/trees/feature%2Fx.y?recursive=1",
            "/repos/o/r/git/blobs/0123456789abcdef0123456789abcdef01234567",
        ] {
            assert!(allowed_api_path(p), "{p}");
        }
    }

    #[test]
    fn everything_else_is_refused() {
        for p in [
            "",
            "user",
            "//evil.example/x",
            "/user/emails",
            "/user/keys",
            "/user/repos",
            "/orgs/acme/members",
            "/repos/o/r/contents/secret.md",
            "/repos/o/r/actions/secrets",
            "/repos/o/r/git/blobs/xyz",
            "/repos/o/r/../../user/emails",
            "/repos/o/r/git/trees/main?recursive=1&per_page=1x",
            "/repos/o/r?per_page=100&token=x",
            "/repos/o/r#frag",
            "/repos/o\\r",
            "/repos/o/r/git/trees/ma in",
            "/repos/o/r/git/trees/@evil.example",
            "/repos/o/r/branches/extra/more",
            "/repos/o/r/branches/%2e%2e",
            "/repos/o/r/branches/main/protection",
            "/repos/o/r/git/trees/%2e%2e",
            "/repos/o/r/git/trees/%2E.",
            "/repos/o/r/git/trees/.",
            "/repos/o/./branches",
        ] {
            assert!(!allowed_api_path(p), "{p}");
        }
    }

    #[test]
    fn only_a_rejected_refresh_signs_out() {
        assert!(refresh_rejected(Some("bad_refresh_token")));
        assert!(refresh_rejected(Some("invalid_grant")));
        assert!(!refresh_rejected(None));
        assert!(!refresh_rejected(Some("slow_down")));
        assert!(!refresh_rejected(Some("server_error")));
    }
}
