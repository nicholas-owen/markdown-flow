//! The spelling checker behind the underlines and corrections in both editors.
//!
//! The page sends single words, never whole notes, and everything is looked up here in
//! dictionaries built into the app (src-tauri/dictionaries): nothing goes to the network.
//! Words the user adds are kept in a small list in the app's data folder.

use crate::files::atomic_write;
use serde::{Deserialize, Serialize};
use spellbook::Dictionary;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};

const STORE: &str = "spelling-words.json";
/// Corrections offered for one word.
const MAX_SUGGESTIONS: usize = 5;
/// Words looked up in one call. The page sends more in several calls.
const MAX_BATCH: usize = 5000;
/// No English word comes close; anything longer is not worth the time.
const MAX_WORD: usize = 60;
/// Words the user may add.
const MAX_ADDED: usize = 20_000;

/// The dictionary for `language`, read the first time it is needed.
fn dictionary(language: &str) -> Result<&'static Dictionary, String> {
    static BRITISH: OnceLock<Result<Dictionary, String>> = OnceLock::new();
    static AMERICAN: OnceLock<Result<Dictionary, String>> = OnceLock::new();
    let read = |aff: &str, dic: &str| Dictionary::new(aff, dic).map_err(|e| e.to_string());
    let found = match language {
        "en-GB" => BRITISH.get_or_init(|| read(include_str!("../dictionaries/en-GB.aff"), include_str!("../dictionaries/en-GB.dic"))),
        "en-US" => AMERICAN.get_or_init(|| read(include_str!("../dictionaries/en-US.aff"), include_str!("../dictionaries/en-US.dic"))),
        _ => return Err("There is no dictionary for that language".into()),
    };
    found.as_ref().map_err(Clone::clone)
}

/// Whether `word` is spelt correctly. A possessive is right if the word it is made from is.
fn correct(dict: &Dictionary, word: &str) -> bool {
    word.chars().count() > MAX_WORD
        || dict.check(word)
        || word.strip_suffix("'s").is_some_and(|stem| dict.check(stem))
}

/// Up to `MAX_SUGGESTIONS` corrections for `word`, the likeliest first.
fn corrections(dict: &Dictionary, word: &str) -> Vec<String> {
    if word.is_empty() || word.chars().count() > MAX_WORD {
        return Vec::new();
    }
    let mut found = Vec::new();
    dict.suggest(word, &mut found);
    let mut out: Vec<String> = Vec::new();
    for s in found {
        if s != word && !out.contains(&s) {
            out.push(s);
        }
        if out.len() == MAX_SUGGESTIONS {
            break;
        }
    }
    out
}

/// The words among `words` that are misspelt.
#[tauri::command(async)]
pub fn spell_check(language: String, words: Vec<String>) -> Result<Vec<String>, String> {
    if words.len() > MAX_BATCH {
        return Err("Too many words at once".into());
    }
    let dict = dictionary(&language)?;
    Ok(words.into_iter().filter(|w| !correct(dict, w)).collect())
}

/// Corrections for one word.
#[tauri::command(async)]
pub fn spell_suggest(language: String, word: String) -> Result<Vec<String>, String> {
    Ok(corrections(dictionary(&language)?, &word))
}

#[derive(Serialize, Deserialize, Default)]
struct Store {
    words: Vec<String>,
}

/// Load, change and save happen one at a time.
static LOCK: Mutex<()> = Mutex::new(());

/// A word that may be added: letters, with apostrophes or hyphens inside it.
fn addable(word: &str) -> bool {
    !word.is_empty()
        && word.chars().count() <= MAX_WORD
        && word.chars().any(char::is_alphabetic)
        && word.chars().all(|c| c.is_alphabetic() || matches!(c, '\'' | '-' | '\u{300}'..='\u{36f}'))
}

/// `words` with `word` added, in alphabetical order.
fn with_word(mut words: Vec<String>, word: &str) -> Result<Vec<String>, String> {
    if !addable(word) {
        return Err("Only words can be added to the dictionary".into());
    }
    if !words.iter().any(|w| w == word) {
        if words.len() >= MAX_ADDED {
            return Err("The dictionary is full".into());
        }
        words.push(word.to_string());
        words.sort_by_key(|w| (w.to_lowercase(), w.clone()));
    }
    Ok(words)
}

fn store_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map(|d| d.join(STORE)).map_err(|e| e.to_string())
}

/// The added words. A list that is there but cannot be read is an error, so that adding a word
/// never replaces it with a new, nearly empty one.
fn load(app: &AppHandle) -> Result<Vec<String>, String> {
    match std::fs::read(store_path(app)?) {
        Ok(b) => serde_json::from_slice::<Store>(&b).map(|s| s.words).map_err(|e| format!("Your added words could not be read: {e}")),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(format!("Your added words could not be read: {e}")),
    }
}

fn save(app: &AppHandle, words: &[String]) -> Result<(), String> {
    let p = store_path(app)?;
    if let Some(dir) = p.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_vec_pretty(&Store { words: words.to_vec() }).map_err(|e| e.to_string())?;
    atomic_write(&p, &json).map_err(|e| e.to_string())
}

/// The words the user has added.
#[tauri::command(async)]
pub fn spell_words(app: AppHandle) -> Result<Vec<String>, String> {
    let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    load(&app)
}

/// Adds a word, and gives back the whole list.
#[tauri::command(async)]
pub fn spell_add_word(app: AppHandle, word: String) -> Result<Vec<String>, String> {
    let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let words = with_word(load(&app)?, &word)?;
    save(&app, &words)?;
    Ok(words)
}

/// Takes an added word out again, and gives back the whole list.
#[tauri::command(async)]
pub fn spell_remove_word(app: AppHandle, word: String) -> Result<Vec<String>, String> {
    let _one = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut words = load(&app)?;
    words.retain(|w| *w != word);
    save(&app, &words)?;
    Ok(words)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wrong(language: &str, words: &[&str]) -> Vec<String> {
        spell_check(language.into(), words.iter().map(|w| w.to_string()).collect()).unwrap()
    }

    #[test]
    fn misspelt_words_are_found() {
        let words = ["the", "teh", "Receive", "recieve", "don't", "dont", "THE", "London"];
        for language in ["en-GB", "en-US"] {
            assert_eq!(wrong(language, &words), ["teh", "recieve", "dont"], "{language}");
        }
    }

    #[test]
    fn british_and_american_spellings_differ() {
        let words = ["colour", "color", "centre", "center", "organise", "organize"];
        assert_eq!(wrong("en-GB", &words), ["color", "center", "organize"]);
        assert_eq!(wrong("en-US", &words), ["colour", "centre", "organise"]);
    }

    #[test]
    fn possessives_follow_their_word() {
        assert!(wrong("en-GB", &["dog's", "London's", "writing's"]).is_empty());
        assert_eq!(wrong("en-GB", &["recieve's"]), ["recieve's"]);
    }

    #[test]
    fn corrections_come_likeliest_first_and_few() {
        for (word, want) in [("teh", "the"), ("recieve", "receive"), ("seperate", "separate"), ("definately", "definitely")] {
            let got = spell_suggest("en-GB".into(), word.into()).unwrap();
            assert!(got.len() <= MAX_SUGGESTIONS);
            assert!(got.iter().any(|s| s == want), "{word}: {got:?}");
        }
        assert!(spell_suggest("en-GB".into(), "x".repeat(MAX_WORD + 1)).unwrap().is_empty());
    }

    #[test]
    fn unknown_languages_and_huge_requests_are_refused() {
        assert!(spell_check("../../etc".into(), vec!["a".into()]).is_err());
        assert!(spell_check("en-GB".into(), vec!["a".into(); MAX_BATCH + 1]).is_err());
    }

    #[test]
    fn added_words_are_sorted_and_kept_once() {
        let list = with_word(vec!["Milkdown".into()], "alpha").unwrap();
        assert_eq!(list, ["alpha", "Milkdown"]);
        assert_eq!(with_word(list.clone(), "alpha").unwrap(), list);
        for bad in ["", "two words", "a\nb", "<b>", "''", "123"] {
            assert!(with_word(vec![], bad).is_err(), "{bad:?}");
        }
    }
}
