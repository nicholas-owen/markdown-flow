//! Writing to GitHub: proposals (a branch of the user's own and a pull request), never the
//! default branch, never anyone else's branch, never by force. See
//! GITHUB-COLLABORATION-DESIGN.md and GITHUB-IMPLEMENTATION-PLAN.md, stage 1a.
//!
//! The page asks by name for each step, and every command checks its own inputs here (with the
//! rules in rules.rs) before anything is sent. The GitHub user is learnt from GitHub, never
//! taken from the page. Starting a proposal and sending it for review are confirmed in a native
//! dialog, which nothing in the page can click.

use super::rules::{self, FileChange};
use super::{login, send, ApiReply, OFFLINE};
use reqwest::Method;
use serde::Serialize;
use serde_json::{json, Value};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// Why a write did not happen. `kind` is one of the read kinds (see `error_kind` in mod.rs) or
/// "moved", "conflict", "rules", "secret", "too_large", "invalid", "cancelled", "offline".
#[derive(Serialize, Debug, PartialEq)]
pub struct WriteError {
    pub kind: &'static str,
    pub message: String,
    /// For single sign-on: where to sign on. Only ever a github.com page.
    pub sso_url: Option<String>,
}

impl WriteError {
    fn new(kind: &'static str, message: impl Into<String>) -> Self {
        WriteError { kind, message: message.into(), sso_url: None }
    }
    fn invalid(message: impl Into<String>) -> Self {
        Self::new("invalid", message)
    }
}

/// Errors from the shared request code: offline, signed out, or something else.
impl From<String> for WriteError {
    fn from(e: String) -> Self {
        let kind = if e.starts_with(OFFLINE) {
            "offline"
        } else if e == "Not signed in to GitHub" || e == "Signed out" {
            "signed_out"
        } else {
            "other"
        };
        WriteError::new(kind, e)
    }
}

type Result<T> = std::result::Result<T, WriteError>;

/// GitHub's refusal, with its own message where it gave one.
fn refused(r: &ApiReply) -> WriteError {
    let message = serde_json::from_str::<Value>(&r.body)
        .ok()
        .and_then(|v| v.get("message").and_then(|m| m.as_str().map(String::from)))
        .unwrap_or_else(|| format!("GitHub answered {}", r.status));
    WriteError { kind: r.kind.unwrap_or("other"), message, sso_url: r.sso_url.clone() }
}

fn parse(r: &ApiReply) -> Result<Value> {
    if r.body.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&r.body).map_err(|_| WriteError::new("other", "GitHub's answer could not be read"))
}

/// A REST call that must succeed: its answer, or the refusal.
async fn rest(method: Method, path: &str, body: Option<Value>) -> Result<Value> {
    let r = send(method, path, body).await?;
    if r.status >= 400 {
        return Err(refused(&r));
    }
    parse(&r)
}

/// A GraphQL call. Only the queries written in this file are ever sent: the page gives values,
/// never query text.
async fn graphql(query: &'static str, variables: Value) -> Result<Value> {
    let r = send(Method::POST, "/graphql", Some(json!({ "query": query, "variables": variables }))).await?;
    if r.status >= 400 {
        return Err(refused(&r));
    }
    let v = parse(&r)?;
    if let Some(first) = v.get("errors").and_then(|e| e.as_array()).and_then(|a| a.first()) {
        let message = first.get("message").and_then(|m| m.as_str()).unwrap_or("GitHub refused the change").to_string();
        let kind = rules::graphql_error_kind(first.get("type").and_then(|t| t.as_str()), &message);
        return Err(WriteError { kind, message, sso_url: r.sso_url.clone() });
    }
    Ok(v.get("data").cloned().unwrap_or(Value::Null))
}

fn check_repo(owner: &str, repo: &str) -> Result<()> {
    if rules::valid_owner(owner) && rules::valid_repo(repo) {
        Ok(())
    } else {
        Err(WriteError::invalid("Not a GitHub repository name"))
    }
}

/// A checked branch name as one part of an API path ("/" becomes %2F). Branches only ever hold
/// letters, digits, "-", "_", "." and "/" (rules::valid_branch), so nothing else needs encoding.
pub fn path_branch(branch: &str) -> String {
    branch.replace('/', "%2F")
}

/// The user's own proposal branch, or a refusal.
fn own(branch: &str, login: &str) -> Result<()> {
    if rules::own_branch(branch, login) {
        Ok(())
    } else {
        Err(WriteError::invalid("markdown-flow only saves to your own proposal branches"))
    }
}

/// A short random suffix for branch names, so a user's proposals with the same title don't clash.
fn suffix() -> u16 {
    static N: AtomicU32 = AtomicU32::new(0);
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.subsec_nanos()).unwrap_or(0);
    let mixed = nanos ^ N.fetch_add(1, Ordering::Relaxed).wrapping_mul(0x9E37_79B9);
    (mixed ^ (mixed >> 16)) as u16
}

/// Asks the user in a native dialog. Resolves to whether they agreed.
async fn confirm(app: &AppHandle, title: &str, text: String, ok: &str) -> bool {
    let (tx, mut rx) = tauri::async_runtime::channel::<bool>(1);
    let mut dialog = app
        .dialog()
        .message(text)
        .title(title)
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom(ok.into(), "Cancel".into()));
    if let Some(w) = app.get_webview_window("main") {
        dialog = dialog.parent(&w);
    }
    dialog.show(move |agreed| {
        let _ = tx.try_send(agreed);
    });
    rx.recv().await.unwrap_or(false)
}

// ---- Can this user write here? -------------------------------------------------------------

#[derive(Serialize, Debug, PartialEq)]
pub struct RepoAccess {
    pub default_branch: String,
    /// "branch": proposals live in the repository; "fork": in the user's fork (stage 2);
    /// "read_only": neither.
    pub route: &'static str,
    /// Why it is read-only: "archived", "app_permissions" (the app's write permissions are not
    /// approved for this account) or "no_access".
    pub reason: Option<&'static str>,
}

/// The fallback ladder's first steps (GITHUB-COLLABORATION-DESIGN.md, "When a branch can't be made").
pub fn route(archived: bool, app_can_write: bool, can_push: bool, allow_forking: bool) -> (&'static str, Option<&'static str>) {
    if archived {
        ("read_only", Some("archived"))
    } else if !app_can_write {
        ("read_only", Some("app_permissions"))
    } else if can_push {
        ("branch", None)
    } else if allow_forking {
        ("fork", None)
    } else {
        ("read_only", Some("no_access"))
    }
}

/// Whether the app's installation on `owner` may write contents and pull requests. GitHub gives
/// the app the lesser of the user's rights and the installation's, so both must allow it.
pub fn installation_can_write(installations: &Value, owner: &str) -> bool {
    installations
        .get("installations")
        .and_then(|i| i.as_array())
        .into_iter()
        .flatten()
        .find(|i| i.pointer("/account/login").and_then(|l| l.as_str()).is_some_and(|l| l.eq_ignore_ascii_case(owner)))
        .and_then(|i| i.get("permissions"))
        .is_some_and(|p| p.get("contents").and_then(|v| v.as_str()) == Some("write") && p.get("pull_requests").and_then(|v| v.as_str()) == Some("write"))
}

/// What the user can do in a repository, checked before they start typing.
#[tauri::command]
pub async fn github_repo_access(owner: String, repo: String) -> Result<RepoAccess> {
    check_repo(&owner, &repo)?;
    let info = rest(Method::GET, &format!("/repos/{owner}/{repo}"), None).await?;
    let flag = |p: &str| info.pointer(p).and_then(|v| v.as_bool()).unwrap_or(false);
    let installations = rest(Method::GET, "/user/installations?per_page=100", None).await?;
    let (route, reason) = route(flag("/archived"), installation_can_write(&installations, &owner), flag("/permissions/push"), flag("/allow_forking"));
    let default_branch = info.get("default_branch").and_then(|b| b.as_str()).filter(|b| rules::valid_branch(b)).unwrap_or("main").to_string();
    Ok(RepoAccess { default_branch, route, reason })
}

// ---- Proposals --------------------------------------------------------------------------------

#[derive(Serialize, Debug)]
pub struct Proposal {
    pub branch: String,
    pub head_oid: String,
}

/// The kinds of repository rule that apply to a branch name, from GitHub's rules answer.
pub fn rule_types(rules_answer: &Value) -> Vec<String> {
    rules_answer.as_array().into_iter().flatten().filter_map(|r| r.get("type").and_then(|t| t.as_str()).map(String::from)).collect()
}

/// Starts a proposal: after the user agrees, makes the branch "mf/<login>/<title>-<hex>" at the
/// exact commit the files were opened at. Nothing else changes.
#[tauri::command]
pub async fn github_start_proposal(app: AppHandle, owner: String, repo: String, base_oid: String, title: String) -> Result<Proposal> {
    check_repo(&owner, &repo)?;
    if !rules::valid_oid(&base_oid) {
        return Err(WriteError::invalid("Not a commit"));
    }
    if title.trim().is_empty() || title.len() > rules::MAX_TITLE {
        return Err(WriteError::invalid("A proposal needs a short title"));
    }
    let login = login().await?;
    let mut branch = rules::proposal_branch(&login, &title, suffix());

    // A repository can forbid making (or adding to) branches by name. Better to know now.
    let rules_answer = send(Method::GET, &format!("/repos/{owner}/{repo}/rules/branches/{}", path_branch(&branch)), None).await?;
    if rules_answer.status == 200 && rules::rules_block_branch(&rule_types(&parse(&rules_answer)?)) {
        return Err(WriteError::new("rules", format!("{owner}/{repo} has rules that stop markdown-flow making its own branches.")));
    }

    let text = format!(
        "Start a proposal in {owner}/{repo}?\n\nmarkdown-flow will make a branch of your own, {branch}, and save your changes there. \
         The main version doesn't change unless someone merges your proposal on GitHub."
    );
    if !confirm(&app, "Start a proposal", text, "Start proposal").await {
        return Err(WriteError::new("cancelled", "Not started"));
    }

    for _ in 0..3 {
        let body = json!({ "ref": format!("refs/heads/{branch}"), "sha": base_oid });
        let r = send(Method::POST, &format!("/repos/{owner}/{repo}/git/refs"), Some(body)).await?;
        if r.status == 201 {
            return Ok(Proposal { branch, head_oid: base_oid });
        }
        // The name is taken (an older proposal with the same title): try another suffix.
        if r.status == 422 && r.body.contains("already exists") {
            branch = rules::proposal_branch(&login, &title, suffix());
            continue;
        }
        return Err(refused(&r));
    }
    Err(WriteError::new("other", "Could not find a free name for the proposal's branch"))
}

#[derive(Serialize, Debug)]
pub struct Saved {
    pub oid: String,
}

/// The input to GitHub's `createCommitOnBranch`: one commit with every change, which GitHub
/// makes only if the branch still points at `expected_head`.
pub fn commit_input(owner: &str, repo: &str, branch: &str, expected_head: &str, files: &[FileChange], deletions: &[String], message: &str) -> Value {
    let (headline, body) = rules::split_message(message);
    json!({
        "branch": { "repositoryNameWithOwner": format!("{owner}/{repo}"), "branchName": branch },
        "message": { "headline": headline, "body": body },
        "expectedHeadOid": expected_head,
        "fileChanges": {
            "additions": files.iter().map(|f| json!({ "path": f.path, "contents": f.base64 })).collect::<Vec<_>>(),
            "deletions": deletions.iter().map(|d| json!({ "path": d })).collect::<Vec<_>>(),
        },
    })
}

const CREATE_COMMIT: &str = "mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }";

/// Saves changed files to the user's own proposal branch as one commit. If the branch has moved
/// since `expected_head` (another computer, a co-author), GitHub refuses and nothing is
/// replaced: the error's kind is "moved", and the app brings the newer work in first.
#[tauri::command]
pub async fn github_save_proposal(
    owner: String,
    repo: String,
    branch: String,
    expected_head: String,
    files: Vec<FileChange>,
    deletions: Vec<String>,
    message: String,
) -> Result<Saved> {
    check_repo(&owner, &repo)?;
    own(&branch, &login().await?)?;
    if !rules::valid_oid(&expected_head) {
        return Err(WriteError::invalid("Not a commit"));
    }
    rules::check_save(&files, &deletions, &message).map_err(WriteError::invalid)?;
    let data = graphql(CREATE_COMMIT, json!({ "input": commit_input(&owner, &repo, &branch, &expected_head, &files, &deletions, &message) })).await?;
    let oid = data.pointer("/createCommitOnBranch/commit/oid").and_then(|o| o.as_str()).filter(|o| rules::valid_oid(o));
    oid.map(|o| Saved { oid: o.to_string() }).ok_or_else(|| WriteError::new("other", "GitHub did not say which commit it made"))
}

#[derive(Serialize, Debug)]
pub struct Opened {
    pub number: u64,
    pub url: String,
    pub draft: bool,
}

/// Opens the pull request for a proposal, as a draft where GitHub allows drafts, labelled
/// "markdown-flow" so maintainers can find these.
#[tauri::command]
pub async fn github_open_pull(owner: String, repo: String, branch: String, base: String, title: String, body: String) -> Result<Opened> {
    check_repo(&owner, &repo)?;
    own(&branch, &login().await?)?;
    if !rules::valid_branch(&base) || base == branch {
        return Err(WriteError::invalid("Not a branch to propose to"));
    }
    if title.trim().is_empty() || title.len() > rules::MAX_TITLE || body.len() > rules::MAX_BODY {
        return Err(WriteError::invalid("The title or description is too long"));
    }
    let path = format!("/repos/{owner}/{repo}/pulls");
    let ask = |draft: bool| json!({ "title": title.trim(), "head": branch, "base": base, "body": body, "draft": draft });
    let mut r = send(Method::POST, &path, Some(ask(true))).await?;
    // Draft pull requests are not offered on every plan: open an ordinary one instead.
    if r.status == 422 && r.body.to_ascii_lowercase().contains("draft") {
        r = send(Method::POST, &path, Some(ask(false))).await?;
    }
    if r.status >= 400 {
        return Err(refused(&r));
    }
    let pr = parse(&r)?;
    let number = pr.get("number").and_then(|n| n.as_u64()).ok_or_else(|| WriteError::new("other", "GitHub did not number the pull request"))?;
    let url = pr.get("html_url").and_then(|u| u.as_str()).filter(|u| super::is_github_page(u)).unwrap_or_default().to_string();
    let draft = pr.get("draft").and_then(|d| d.as_bool()).unwrap_or(false);
    // Best effort: a missing label must not fail the proposal.
    let _ = send(Method::POST, &format!("/repos/{owner}/{repo}/issues/{number}/labels"), Some(json!({ "labels": ["markdown-flow"] }))).await;
    Ok(Opened { number, url, draft })
}

/// Whether a pull request is one of this user's own open proposals in this repository (not a
/// fork's, not someone else's).
pub fn own_open_pull(pr: &Value, owner: &str, repo: &str, login: &str) -> bool {
    let head_ref = pr.pointer("/head/ref").and_then(|r| r.as_str()).unwrap_or("");
    let head_repo = pr.pointer("/head/repo/full_name").and_then(|r| r.as_str()).unwrap_or("");
    pr.get("state").and_then(|s| s.as_str()) == Some("open")
        && head_repo.eq_ignore_ascii_case(&format!("{owner}/{repo}"))
        && rules::own_branch(head_ref, login)
}

const READY_FOR_REVIEW: &str = "mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }";

/// Sends a proposal for review, after the user agrees: gives its pull request the title and
/// description the user wrote, marks a draft ready, and asks reviewers.
#[tauri::command]
pub async fn github_send_for_review(app: AppHandle, owner: String, repo: String, number: u64, title: String, body: String, reviewers: Vec<String>) -> Result<()> {
    check_repo(&owner, &repo)?;
    if reviewers.len() > rules::MAX_REVIEWERS || !reviewers.iter().all(|r| rules::valid_owner(r)) {
        return Err(WriteError::invalid("Not a list of GitHub users"));
    }
    let new_title = title.trim();
    if new_title.is_empty() || new_title.len() > rules::MAX_TITLE || body.len() > rules::MAX_BODY {
        return Err(WriteError::invalid("The title or description is too long"));
    }
    let login = login().await?;
    // GitHub refuses a request for the author's own review.
    let reviewers = asked_reviewers(&reviewers, &login);
    let pr = rest(Method::GET, &format!("/repos/{owner}/{repo}/pulls/{number}"), None).await?;
    if !own_open_pull(&pr, &owner, &repo, &login) {
        return Err(WriteError::invalid("This isn't one of your open proposals"));
    }
    // Every reviewer must be able to see the repository, or GitHub refuses them after the rest
    // is done: check first, so a wrong name changes nothing.
    let mut cannot = Vec::new();
    for r in &reviewers {
        let answer = send(Method::GET, &format!("/repos/{owner}/{repo}/collaborators/{r}"), None).await?;
        match answer.status {
            204 => {}
            404 => cannot.push(r.clone()),
            _ => return Err(refused(&answer)),
        }
    }
    if !cannot.is_empty() {
        return Err(WriteError::invalid(not_collaborators(&cannot, &owner, &repo)));
    }
    let who = if reviewers.is_empty() { String::new() } else { format!(" Reviewers asked: {}.", reviewers.join(", ")) };
    let text = format!("Send “{new_title}” for review?\n\nPeople who can see {owner}/{repo} can read and comment on it.{who}");
    if !confirm(&app, "Send for review", text, "Send for review").await {
        return Err(WriteError::new("cancelled", "Not sent"));
    }
    rest(Method::PATCH, &format!("/repos/{owner}/{repo}/pulls/{number}"), Some(json!({ "title": new_title, "body": body }))).await?;
    if pr.get("draft").and_then(|d| d.as_bool()).unwrap_or(false) {
        let id = pr.get("node_id").and_then(|i| i.as_str()).ok_or_else(|| WriteError::new("other", "GitHub did not identify the pull request"))?;
        graphql(READY_FOR_REVIEW, json!({ "id": id })).await?;
    }
    if !reviewers.is_empty() {
        rest(Method::POST, &format!("/repos/{owner}/{repo}/pulls/{number}/requested_reviewers"), Some(json!({ "reviewers": reviewers }))).await?;
    }
    Ok(())
}

/// Why some reviewers can't be asked, in plain words.
pub fn not_collaborators(names: &[String], owner: &str, repo: &str) -> String {
    let who = match names {
        [one] => one.clone(),
        [rest @ .., last] => format!("{} and {last}", rest.join(", ")),
        [] => String::new(),
    };
    format!("Nothing was sent. {who} can't review this: they don't have access to {owner}/{repo}, or the name is misspelt. Leave them out, or ask an owner of the repository to add them.")
}

/// The reviewers to ask: each once, never the author.
pub fn asked_reviewers(reviewers: &[String], login: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for r in reviewers {
        if !r.eq_ignore_ascii_case(login) && !out.iter().any(|o| o.eq_ignore_ascii_case(r)) {
            out.push(r.clone());
        }
    }
    out
}

#[derive(Serialize, Debug)]
pub struct ProposalStatus {
    /// "open", "closed" or "merged" (published).
    pub state: &'static str,
    pub draft: bool,
    pub head_oid: String,
    pub base: String,
    /// Commits on the main version the proposal doesn't have yet.
    pub behind_by: u64,
    pub ahead_by: u64,
    pub url: String,
}

/// The newest pull request from one of the user's own proposal branches, in this repository,
/// open or not: for a proposal this computer has no record of (another computer, a cleared
/// store). None if there isn't one.
#[tauri::command]
pub async fn github_find_pull(owner: String, repo: String, branch: String) -> Result<Option<u64>> {
    check_repo(&owner, &repo)?;
    own(&branch, &login().await?)?;
    let found = rest(Method::GET, &format!("/repos/{owner}/{repo}/pulls?head={owner}:{}&state=all&per_page=1", path_branch(&branch)), None).await?;
    Ok(newest_pull(&found, &owner, &repo, &branch))
}

/// The pull request's number from GitHub's list, only if it really is from that branch of this
/// repository (not a fork's branch of the same name).
pub fn newest_pull(list: &Value, owner: &str, repo: &str, branch: &str) -> Option<u64> {
    let pr = list.as_array()?.first()?;
    let head_ref = pr.pointer("/head/ref").and_then(|r| r.as_str())?;
    let head_repo = pr.pointer("/head/repo/full_name").and_then(|r| r.as_str())?;
    (head_ref == branch && head_repo.eq_ignore_ascii_case(&format!("{owner}/{repo}"))).then(|| pr.get("number").and_then(|n| n.as_u64())).flatten()
}

/// Where a proposal stands: open, published or closed, and how far behind the main version.
#[tauri::command]
pub async fn github_proposal_status(owner: String, repo: String, number: u64) -> Result<ProposalStatus> {
    check_repo(&owner, &repo)?;
    let pr = rest(Method::GET, &format!("/repos/{owner}/{repo}/pulls/{number}"), None).await?;
    let text = |p: &str| pr.pointer(p).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let state = if pr.get("merged").and_then(|m| m.as_bool()).unwrap_or(false) || pr.get("merged_at").is_some_and(|m| !m.is_null()) {
        "merged"
    } else if text("/state") == "closed" {
        "closed"
    } else {
        "open"
    };
    let head_oid = text("/head/sha");
    let base = text("/base/ref");
    if !rules::valid_oid(&head_oid) || !rules::valid_branch(&base) {
        return Err(WriteError::new("other", "GitHub's answer about the pull request could not be read"));
    }
    let (mut behind_by, mut ahead_by) = (0, 0);
    if state == "open" {
        let cmp = rest(Method::GET, &format!("/repos/{owner}/{repo}/compare/{}...{head_oid}", path_branch(&base)), None).await?;
        behind_by = cmp.get("behind_by").and_then(|n| n.as_u64()).unwrap_or(0);
        ahead_by = cmp.get("ahead_by").and_then(|n| n.as_u64()).unwrap_or(0);
    }
    let url = Some(text("/html_url")).filter(|u| super::is_github_page(u)).unwrap_or_default();
    Ok(ProposalStatus { state, draft: pr.get("draft").and_then(|d| d.as_bool()).unwrap_or(false), head_oid, base, behind_by, ahead_by, url })
}

#[derive(Serialize, Debug, PartialEq)]
pub struct BroughtIn {
    /// "merged": a new commit joins the latest work in; "up_to_date": nothing to bring in;
    /// "conflict": both sides changed the same lines, and the app must merge them itself.
    pub outcome: &'static str,
    pub oid: Option<String>,
}

/// What GitHub's merge answer means for "Bring in latest".
pub fn brought_in(status: u16, body: &Value) -> Option<BroughtIn> {
    match status {
        201 => body.get("sha").and_then(|s| s.as_str()).filter(|s| rules::valid_oid(s)).map(|s| BroughtIn { outcome: "merged", oid: Some(s.to_string()) }),
        204 => Some(BroughtIn { outcome: "up_to_date", oid: None }),
        409 => Some(BroughtIn { outcome: "conflict", oid: None }),
        _ => None,
    }
}

/// Brings the latest work from `from` (usually the main version) into the user's own proposal
/// branch, as a merge commit GitHub makes. Only ever into the user's own branch: `from` is
/// read, never changed.
#[tauri::command]
pub async fn github_bring_in_latest(owner: String, repo: String, branch: String, from: String) -> Result<BroughtIn> {
    check_repo(&owner, &repo)?;
    own(&branch, &login().await?)?;
    if !rules::valid_branch(&from) || from == branch {
        return Err(WriteError::invalid("Not a branch to bring in"));
    }
    let body = json!({ "base": branch, "head": from, "commit_message": format!("Bring in the latest from {from}") });
    let r = send(Method::POST, &format!("/repos/{owner}/{repo}/merges"), Some(body)).await?;
    let answer = if r.status == 201 { parse(&r)? } else { Value::Null };
    brought_in(r.status, &answer).ok_or_else(|| refused(&r))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_fallback_ladder_picks_the_first_route_that_works() {
        assert_eq!(route(true, true, true, true), ("read_only", Some("archived")));
        assert_eq!(route(false, false, true, true), ("read_only", Some("app_permissions")));
        assert_eq!(route(false, true, true, true), ("branch", None));
        assert_eq!(route(false, true, false, true), ("fork", None));
        assert_eq!(route(false, true, false, false), ("read_only", Some("no_access")));
    }

    #[test]
    fn the_app_must_be_allowed_to_write_on_that_account() {
        let inst = json!({ "installations": [
            { "account": { "login": "Acme" }, "permissions": { "contents": "write", "pull_requests": "write", "metadata": "read" } },
            { "account": { "login": "alice" }, "permissions": { "contents": "read", "metadata": "read" } },
            { "account": { "login": "half" }, "permissions": { "contents": "write", "pull_requests": "read" } },
        ] });
        assert!(installation_can_write(&inst, "acme"));
        assert!(!installation_can_write(&inst, "alice"), "read-only installation");
        assert!(!installation_can_write(&inst, "half"), "pull requests read-only");
        assert!(!installation_can_write(&inst, "nobody"), "not installed");
        assert!(!installation_can_write(&json!({}), "acme"));
    }

    #[test]
    fn branch_names_in_paths_are_encoded() {
        assert_eq!(path_branch("mf/alice/trip-7f3a"), "mf%2Falice%2Ftrip-7f3a");
        assert_eq!(path_branch("main"), "main");
    }

    #[test]
    fn a_save_is_one_commit_that_names_the_head_it_builds_on() {
        let files = vec![FileChange { path: "plan.md".into(), base64: "aGk=".into() }];
        let v = commit_input("acme", "docs", "mf/alice/x-0001", &"a".repeat(40), &files, &["old.md".into()], "Update plan\n\nMore detail");
        assert_eq!(v.pointer("/branch/repositoryNameWithOwner"), Some(&json!("acme/docs")));
        assert_eq!(v.pointer("/branch/branchName"), Some(&json!("mf/alice/x-0001")));
        assert_eq!(v.pointer("/expectedHeadOid"), Some(&json!("a".repeat(40))));
        assert_eq!(v.pointer("/message/headline"), Some(&json!("Update plan")));
        assert_eq!(v.pointer("/message/body"), Some(&json!("More detail")));
        assert_eq!(v.pointer("/fileChanges/additions/0"), Some(&json!({ "path": "plan.md", "contents": "aGk=" })));
        assert_eq!(v.pointer("/fileChanges/deletions/0"), Some(&json!({ "path": "old.md" })));
    }

    #[test]
    fn only_the_users_own_open_proposals_are_sent_for_review() {
        let pr = |state: &str, head: &str, repo: &str| json!({ "state": state, "head": { "ref": head, "repo": { "full_name": repo } } });
        assert!(own_open_pull(&pr("open", "mf/alice/x-0001", "acme/docs"), "acme", "docs", "alice"));
        assert!(!own_open_pull(&pr("closed", "mf/alice/x-0001", "acme/docs"), "acme", "docs", "alice"), "closed");
        assert!(!own_open_pull(&pr("open", "mf/bob/x-0001", "acme/docs"), "acme", "docs", "alice"), "someone else's");
        assert!(!own_open_pull(&pr("open", "feature", "acme/docs"), "acme", "docs", "alice"), "not a proposal branch");
        assert!(!own_open_pull(&pr("open", "mf/alice/x-0001", "alice/docs"), "acme", "docs", "alice"), "from a fork");
        assert!(!own_open_pull(&json!({}), "acme", "docs", "alice"));
    }

    #[test]
    fn a_pull_request_is_found_only_from_that_branch_of_this_repository() {
        let pr = |head: &str, repo: &str| json!([{ "number": 12, "head": { "ref": head, "repo": { "full_name": repo } } }]);
        assert_eq!(newest_pull(&pr("mf/alice/x-0001", "acme/docs"), "acme", "docs", "mf/alice/x-0001"), Some(12));
        assert_eq!(newest_pull(&pr("mf/alice/x-0001", "eve/docs"), "acme", "docs", "mf/alice/x-0001"), None, "a fork");
        assert_eq!(newest_pull(&pr("mf/alice/y-0002", "acme/docs"), "acme", "docs", "mf/alice/x-0001"), None);
        assert_eq!(newest_pull(&json!([]), "acme", "docs", "mf/alice/x-0001"), None);
    }

    #[test]
    fn reviewers_without_access_are_named() {
        assert_eq!(
            not_collaborators(&["bob".into()], "acme", "docs"),
            "Nothing was sent. bob can't review this: they don't have access to acme/docs, or the name is misspelt. Leave them out, or ask an owner of the repository to add them."
        );
        assert!(not_collaborators(&["bob".into(), "eve".into(), "max".into()], "acme", "docs").starts_with("Nothing was sent. bob, eve and max can't review this"));
    }

    #[test]
    fn reviewers_are_asked_once_and_never_the_author() {
        let asked = asked_reviewers(&["bob".into(), "Alice".into(), "BOB".into(), "carol".into()], "alice");
        assert_eq!(asked, vec!["bob".to_string(), "carol".to_string()]);
    }

    #[test]
    fn repository_rules_are_read_by_type() {
        let answer = json!([{ "type": "required_signatures" }, { "type": "creation", "ruleset_id": 3 }, { "nope": 1 }]);
        assert_eq!(rule_types(&answer), vec!["required_signatures", "creation"]);
        assert!(rule_types(&json!({ "message": "Not Found" })).is_empty());
    }

    #[test]
    fn bringing_in_latest_reads_githubs_answer() {
        let sha = "b".repeat(40);
        assert_eq!(brought_in(201, &json!({ "sha": sha })), Some(BroughtIn { outcome: "merged", oid: Some("b".repeat(40)) }));
        assert_eq!(brought_in(201, &json!({ "sha": "nope" })), None);
        assert_eq!(brought_in(204, &Value::Null), Some(BroughtIn { outcome: "up_to_date", oid: None }));
        assert_eq!(brought_in(409, &Value::Null), Some(BroughtIn { outcome: "conflict", oid: None }));
        assert_eq!(brought_in(403, &Value::Null), None);
    }

    #[test]
    fn failures_before_github_answers_keep_their_kind() {
        assert_eq!(WriteError::from(format!("{OFFLINE} (dns error)")).kind, "offline");
        assert_eq!(WriteError::from("Signed out".to_string()).kind, "signed_out");
        assert_eq!(WriteError::from("Not signed in to GitHub".to_string()).kind, "signed_out");
        assert_eq!(WriteError::from("Something".to_string()).kind, "other");
    }

    #[test]
    fn refusals_keep_githubs_message_and_kind() {
        let r = ApiReply { status: 403, body: r#"{"message":"Resource not accessible by integration"}"#.into(), kind: Some("forbidden"), sso_url: None, sso_orgs: vec![] };
        assert_eq!(refused(&r), WriteError { kind: "forbidden", message: "Resource not accessible by integration".into(), sso_url: None });
        let r = ApiReply { status: 502, body: "".into(), kind: Some("server"), sso_url: None, sso_orgs: vec![] };
        assert_eq!(refused(&r).message, "GitHub answered 502");
    }
}
