//! The rules every write to GitHub must pass, as plain functions with no network, so each can be
//! tested on its own. The page asks for writes by name (write.rs); these decide whether Rust
//! goes ahead. See GITHUB-COLLABORATION-DESIGN.md, "Nothing overwritten".

// ---- Limits ------------------------------------------------------------------------------------
//
// Every limit on what the app sends to GitHub, in one place. Each is a single number: the checks
// and their error messages below, and the tests, are all worked out from these, so changing a
// limit means changing only its line here. Sizes are in bytes, and text lengths count bytes of
// UTF-8 (the same as characters for plain English, fewer characters for accents and emoji),
// which keeps every limit at or below GitHub's own.
//
// Before raising a size limit, check:
// - A save travels as one request, and its files as base64, a third larger again: 25 MB of
//   files is a request of about 33 MB. Every request has a 60-second time limit (`client()` in
//   mod.rs), which a large save on a slow connection could reach. Raise that with it.
// - GitHub's own limits: a file over 100 MB is refused outright, and it warns about files over
//   50 MB. GitHub doesn't publish a size limit for createCommitOnBranch, the call a save uses.
// - Large files make a repository slow for everyone who clones it. GitHub suggests Git LFS for
//   them, which the app doesn't support.

/// The most one file in a save may be, once decoded. Large enough for photos, well under
/// GitHub's 100 MB refusal and 50 MB warning.
pub const MAX_FILE: usize = 10 * 1024 * 1024;
/// The most one save may send, once decoded, across all its files (see the 60-second time limit
/// above before raising it).
pub const MAX_SAVE: usize = 25 * 1024 * 1024;
/// The most files one save may change or delete: enough for renaming a heading and fixing the
/// links to it across a folder.
pub const MAX_FILES: usize = 100;
/// The longest description of a save (the commit message), in bytes.
pub const MAX_MESSAGE: usize = 2_000;
/// The longest proposal title, in bytes. GitHub allows 256 characters in a pull request title.
pub const MAX_TITLE: usize = 256;
/// The longest proposal description, in bytes. GitHub allows 65,536 characters in a pull
/// request's description: this leaves room for anything the app adds.
pub const MAX_BODY: usize = 60_000;
/// The most reviewers asked at once. GitHub's own limit on one request is 15.
pub const MAX_REVIEWERS: usize = 15;

/// A size for people: "10 MB".
pub fn megabytes(bytes: usize) -> String {
    format!("{} MB", bytes / (1024 * 1024))
}

/// A GitHub user or organisation name: letters, digits and single hyphens, up to 39 characters.
pub fn valid_owner(x: &str) -> bool {
    !x.is_empty() && x.len() <= 39 && x.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

/// A repository name: letters, digits, "-", "_" and ".", up to 100 characters, and not "." or "..".
pub fn valid_repo(x: &str) -> bool {
    !x.is_empty() && x != "." && x != ".." && x.len() <= 100 && x.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
}

/// A full commit hash: 40 hex digits (SHA-1) or 64 (SHA-256).
pub fn valid_oid(x: &str) -> bool {
    (x.len() == 40 || x.len() == 64) && x.bytes().all(|b| b.is_ascii_hexdigit())
}

/// A branch name Git and GitHub both accept, from the safe subset of characters: letters,
/// digits, "-", "_", "." and "/". No empty parts, no "..", nothing Git treats as special.
pub fn valid_branch(x: &str) -> bool {
    !x.is_empty()
        && x.len() <= 200
        && x.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_./".contains(&b))
        && !x.starts_with('-')
        && !x.contains("..")
        && !x.ends_with(".lock")
        && !x.ends_with('.')
        && x.split('/').all(|part| !part.is_empty() && !part.starts_with('.'))
        && x != "HEAD"
}

/// The start of every branch the app makes for `login`: "mf/<login>/", in lower case. GitHub
/// names ignore case, so the same person always gets the same prefix.
pub fn own_prefix(login: &str) -> String {
    format!("mf/{}/", login.to_ascii_lowercase())
}

/// Whether `branch` is one the app made for this user. The app writes to no other branch: not
/// the default branch, not anyone else's, not one with a look-alike name.
pub fn own_branch(branch: &str, login: &str) -> bool {
    valid_owner(login) && valid_branch(branch) && branch.starts_with(&own_prefix(login)) && branch.len() > own_prefix(login).len()
}

/// A short, safe part of a branch name taken from a proposal's title: lower-case letters and
/// digits joined by single hyphens, at most 40 characters. "Fix the trip dates!" → "fix-the-trip-dates".
pub fn slug(title: &str) -> String {
    let mut out = String::new();
    for c in title.chars().flat_map(char::to_lowercase) {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-');
        }
        if out.len() >= 40 {
            break;
        }
    }
    let out = out.trim_matches('-').to_string();
    if out.is_empty() { "changes".into() } else { out }
}

/// The branch for a new proposal: "mf/<login>/<slug>-<4 hex>", for example "mf/alice/trip-plan-7f3a".
pub fn proposal_branch(login: &str, title: &str, suffix: u16) -> String {
    format!("{}{}-{:04x}", own_prefix(login), slug(title), suffix)
}

/// Picture types a proposal may add beside its notes. SVG is left out: it can carry scripts.
const PICTURES: &[&str] = &["png", "jpg", "jpeg", "gif", "webp", "avif"];
const NOTES: &[&str] = &["md", "markdown", "mdx", "txt"];

/// Whether a save may write `path` inside a repository: a note or a picture, inside the
/// repository, and never in Git's or GitHub's own files (".git…", ".github/", ".gitignore"),
/// so nothing in the page can plant a workflow, a hook or a setting.
pub fn writable_path(path: &str) -> Result<(), String> {
    if path.is_empty() || path.len() > 400 {
        return Err("A file path is empty or too long".into());
    }
    if path.starts_with('/') || path.contains('\\') || path.chars().any(|c| c.is_control()) {
        return Err(format!("“{path}” is not a path inside the repository"));
    }
    for part in path.split('/') {
        if part.is_empty() || part == "." || part == ".." {
            return Err(format!("“{path}” is not a path inside the repository"));
        }
        if part.to_ascii_lowercase().starts_with(".git") {
            return Err(format!("markdown-flow does not change Git's or GitHub's own files (“{path}”)"));
        }
    }
    let ext = path.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    if !NOTES.contains(&ext.as_str()) && !PICTURES.contains(&ext.as_str()) {
        return Err(format!("markdown-flow only saves notes and pictures to GitHub (“{path}”)"));
    }
    Ok(())
}

/// The size of base64 text once decoded, or None if it is not base64. GitHub decodes it
/// itself: this only keeps out what is not base64, and measures it for the size limits.
pub fn base64_len(text: &str) -> Option<usize> {
    let bytes = text.as_bytes();
    if bytes.len() % 4 != 0 {
        return None;
    }
    let pad = bytes.iter().rev().take_while(|&&b| b == b'=').count();
    if pad > 2 || !bytes[..bytes.len() - pad].iter().all(|b| b.is_ascii_alphanumeric() || *b == b'+' || *b == b'/') {
        return None;
    }
    Some(bytes.len() / 4 * 3 - pad)
}

/// One file a save adds or changes, as base64 (notes are UTF-8 text, encoded by the page).
#[derive(serde::Deserialize, Clone, Debug)]
pub struct FileChange {
    pub path: String,
    pub base64: String,
}

/// Checks a whole save: something to save, every path allowed and named once, sizes within
/// limits, and a commit message.
pub fn check_save(files: &[FileChange], deletions: &[String], message: &str) -> Result<(), String> {
    if files.is_empty() && deletions.is_empty() {
        return Err("Nothing to save".into());
    }
    if files.len() + deletions.len() > MAX_FILES {
        return Err(format!("A save can change at most {MAX_FILES} files"));
    }
    if message.trim().is_empty() || message.len() > MAX_MESSAGE {
        return Err("A save needs a short description".into());
    }
    let mut seen = std::collections::HashSet::new();
    let mut total = 0usize;
    for f in files {
        writable_path(&f.path)?;
        let size = base64_len(&f.base64).ok_or_else(|| format!("“{}” could not be read", f.path))?;
        if size > MAX_FILE {
            return Err(format!("“{}” is too large to save to GitHub (over {})", f.path, megabytes(MAX_FILE)));
        }
        total += size;
        if !seen.insert(f.path.to_ascii_lowercase()) {
            return Err(format!("“{}” is in the save twice", f.path));
        }
    }
    for d in deletions {
        writable_path(d)?;
        if !seen.insert(d.to_ascii_lowercase()) {
            return Err(format!("“{d}” is in the save twice"));
        }
    }
    if total > MAX_SAVE {
        return Err(format!("This save is too large for GitHub (over {}). Save fewer pictures at once.", megabytes(MAX_SAVE)));
    }
    Ok(())
}

/// A commit message as GitHub wants it: a one-line headline, and the rest as the body.
pub fn split_message(message: &str) -> (String, String) {
    let message = message.trim();
    match message.split_once('\n') {
        Some((head, rest)) => (head.trim().to_string(), rest.trim().to_string()),
        None => (message.to_string(), String::new()),
    }
}

/// Sorts a GraphQL error from GitHub into the same kinds as REST refusals (see `error_kind` in
/// mod.rs), plus "moved": the branch is no longer where the save expected, because another
/// computer or a co-author saved first. Nothing is lost; the app brings their work in first.
pub fn graphql_error_kind(kind_field: Option<&str>, message: &str) -> &'static str {
    let m = message.to_ascii_lowercase();
    if m.contains("expected branch to point to") || m.contains("expectedheadoid") {
        "moved"
    } else if m.contains("saml") || m.contains("single sign-on") {
        "sso"
    } else if m.contains("ip allow list") {
        "ip_blocked"
    } else if m.contains("secret") {
        "secret"
    } else if m.contains("rule violation") || m.contains("repository rule") || m.contains("protected branch") {
        "rules"
    } else if m.contains("too large") || m.contains("exceeds") {
        "too_large"
    } else if m.contains("rate limit") {
        "rate_limited"
    } else {
        match kind_field {
            Some("FORBIDDEN") => "forbidden",
            Some("NOT_FOUND") => "not_found",
            Some("RATE_LIMITED") => "rate_limited",
            _ => "other",
        }
    }
}

/// Repository rules that stop the app making or adding to a branch with this name: a rule
/// against creating such branches, or against updating them.
pub fn rules_block_branch(rule_types: &[String]) -> bool {
    rule_types.iter().any(|t| t == "creation" || t == "update")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn branch_names_are_safe() {
        for ok in ["main", "mf/alice/trip-plan-7f3a", "feature/x.y", "release-1_2"] {
            assert!(valid_branch(ok), "{ok}");
        }
        for bad in ["", "-x", "a..b", "a//b", "a/", "/a", "x.lock", "a/.hidden", "a b", "a~1", "a^", "a:b", "a?", "a*", "a[", "a\\b", "HEAD", "a.", "@{x}"] {
            assert!(!valid_branch(bad), "{bad}");
        }
    }

    #[test]
    fn the_app_writes_only_to_its_own_branches_for_this_user() {
        assert!(own_branch("mf/alice/trip-plan-7f3a", "alice"));
        assert!(own_branch("mf/alice/trip-plan-7f3a", "Alice"), "GitHub names ignore case");
        for bad in [
            "main",
            "mf/bob/trip-7f3a",
            "mf/alice",
            "mf/alice/",
            "mf/alicex/trip",
            "mf/alice/../main",
            "MF/alice/trip",
            "refs/heads/mf/alice/x",
            "xmf/alice/trip",
        ] {
            assert!(!own_branch(bad, "alice"), "{bad}");
        }
        assert!(!own_branch("mf//x", ""), "no login, no branch");
    }

    #[test]
    fn titles_become_short_safe_slugs() {
        assert_eq!(slug("Fix the trip dates!"), "fix-the-trip-dates");
        assert_eq!(slug("  --Budget: Q4 (draft)--  "), "budget-q4-draft");
        assert_eq!(slug("Été 2026"), "t-2026");
        assert_eq!(slug("!!!"), "changes");
        assert_eq!(slug(""), "changes");
        assert!(slug(&"word ".repeat(40)).len() <= 40);
        assert!(!slug(&"word ".repeat(40)).ends_with('-'));
        let b = proposal_branch("Alice", "Fix the trip dates!", 0x7f3a);
        assert_eq!(b, "mf/alice/fix-the-trip-dates-7f3a");
        assert!(own_branch(&b, "alice") && valid_branch(&b));
        assert_eq!(proposal_branch("a", "x", 1), "mf/a/x-0001");
    }

    #[test]
    fn only_notes_and_pictures_inside_the_repository_are_written() {
        for ok in ["plan.md", "docs/guide.markdown", "a/b/c.mdx", "notes.TXT", "img/photo.PNG", "img/x.webp", "docs/well-known/x.md"] {
            assert!(writable_path(ok).is_ok(), "{ok}");
        }
        for bad in [
            "",
            "/etc/passwd.md",
            "../outside.md",
            "docs/../../x.md",
            "docs//x.md",
            "./x.md",
            "a\\b.md",
            ".github/workflows/x.yml",
            ".github/workflows/x.md",
            ".GitHub/x.md",
            "docs/.git/config.md",
            ".gitignore",
            ".gitattributes.md",
            ".gitmodules.txt",
            "script.js",
            "index.html",
            "logo.svg",
            "Makefile",
            "x.md\n",
            "noextension",
        ] {
            assert!(writable_path(bad).is_err(), "{bad:?}");
        }
        assert!(writable_path(&format!("{}.md", "a".repeat(400))).is_err());
    }

    #[test]
    fn base64_is_measured_and_anything_else_refused() {
        assert_eq!(base64_len(""), Some(0));
        assert_eq!(base64_len("aGk="), Some(2));
        assert_eq!(base64_len("aGVsbG8="), Some(5));
        assert_eq!(base64_len("aGVsbG8h"), Some(6));
        for bad in ["aGk", "aG=k", "a===", "aGk!", "aGk=\n", "????"] {
            assert_eq!(base64_len(bad), None, "{bad:?}");
        }
    }

    fn file(path: &str, base64: &str) -> FileChange {
        FileChange { path: path.into(), base64: base64.into() }
    }

    #[test]
    fn a_save_is_checked_as_a_whole() {
        assert!(check_save(&[file("plan.md", "aGk=")], &[], "Update plan.md").is_ok());
        assert!(check_save(&[], &["old.md".into()], "Remove old.md").is_ok());
        assert!(check_save(&[], &[], "Nothing").is_err(), "empty");
        assert!(check_save(&[file("plan.md", "aGk=")], &[], "  ").is_err(), "no message");
        assert!(check_save(&[file("plan.md", "aGk=")], &[], &"x".repeat(MAX_MESSAGE + 1)).is_err());
        assert!(check_save(&[file(".github/workflows/x.md", "aGk=")], &[], "m").is_err());
        assert!(check_save(&[], &[".github/workflows/ci.yml".into()], "m").is_err(), "deletions are checked too");
        assert!(check_save(&[file("plan.md", "not base64!")], &[], "m").is_err());
        assert!(check_save(&[file("plan.md", "aGk="), file("Plan.md", "aGk=")], &[], "m").is_err(), "twice");
        assert!(check_save(&[file("plan.md", "aGk=")], &["plan.md".into()], "m").is_err(), "changed and deleted");
        let big = "A".repeat((MAX_FILE / 3 + 1) * 4);
        assert!(check_save(&[file("big.png", &big)], &[], "m").is_err(), "one file too large");
        let many: Vec<FileChange> = (0..=MAX_FILES).map(|i| file(&format!("n{i}.md"), "aGk=")).collect();
        assert!(check_save(&many, &[], "m").is_err(), "too many files");
        let nine = "A".repeat(9 * 1024 * 1024 / 3 * 4);
        let three: Vec<FileChange> = (0..3).map(|i| file(&format!("p{i}.png"), &nine)).collect();
        assert!(check_save(&three, &[], "m").is_err(), "too much in all");
    }

    #[test]
    fn size_errors_name_the_current_limits() {
        assert_eq!(megabytes(3 * 1024 * 1024), "3 MB");
        let big = "A".repeat((MAX_FILE / 3 + 1) * 4);
        let err = check_save(&[file("big.png", &big)], &[], "m").unwrap_err();
        assert!(err.contains(&megabytes(MAX_FILE)), "{err}");
    }

    #[test]
    fn messages_split_into_headline_and_body() {
        assert_eq!(split_message("Update plan.md"), ("Update plan.md".into(), String::new()));
        assert_eq!(split_message("  Update plan.md\n\nBudget figures for Q4.\n"), ("Update plan.md".into(), "Budget figures for Q4.".into()));
    }

    #[test]
    fn graphql_errors_are_sorted_into_kinds() {
        assert_eq!(graphql_error_kind(Some("STALE_DATA"), "Expected branch to point to \"abc\" but it did not. Pull and try again."), "moved");
        assert_eq!(graphql_error_kind(None, "Resource protected by organization SAML enforcement."), "sso");
        assert_eq!(graphql_error_kind(None, "Push cannot contain secrets"), "secret");
        assert_eq!(graphql_error_kind(None, "Repository rule violations found"), "rules");
        assert_eq!(graphql_error_kind(None, "File exceeds the maximum size"), "too_large");
        assert_eq!(graphql_error_kind(Some("FORBIDDEN"), "Resource not accessible by integration"), "forbidden");
        assert_eq!(graphql_error_kind(Some("NOT_FOUND"), "Could not resolve to a Repository"), "not_found");
        assert_eq!(graphql_error_kind(None, "Something else"), "other");
    }

    #[test]
    fn rules_against_creating_or_updating_branches_stop_a_proposal() {
        assert!(rules_block_branch(&["creation".into()]));
        assert!(rules_block_branch(&["required_signatures".into(), "update".into()]));
        assert!(!rules_block_branch(&["required_signatures".into(), "non_fast_forward".into(), "pull_request".into()]));
        assert!(!rules_block_branch(&[]));
    }
}
