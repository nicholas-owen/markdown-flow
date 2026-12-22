/**
 * The spelling checker, shared by both editors. Words are looked up by the app's back end
 * (src-tauri/src/spelling.rs) in dictionaries that come with the app. Each answer is
 * remembered, so an editor can ask about every word on every redraw: a word not seen before is
 * looked up in the background, and the editors redraw when the answer is in.
 */
import { useSyncExternalStore } from "react";
import { isTauri, spellingCalls } from "../workspace/fs";
import { plainWord } from "./words";

/** "system" leaves spelling to the web view, as other text boxes do. */
export type SpellingChoice = "en-GB" | "en-US" | "system" | "off";

export const SPELLING_CHOICES: { id: SpellingChoice; label: string; hint: string }[] = [
  { id: "en-GB", label: "British", hint: "British English" },
  { id: "en-US", label: "American", hint: "American English" },
  { id: "system", label: "System", hint: "Your system's own checker and languages, in the Visual editor only. Shift+right-click a word for its corrections." },
  { id: "off", label: "Off", hint: "No spelling underlines" },
];

export interface SpellingBackend {
  /** The words among these that are misspelt. */
  check(language: string, words: string[]): Promise<string[]>;
  suggest(language: string, word: string): Promise<string[]>;
  /** The words the user has added. Adding and removing give back the new list. */
  words(): Promise<string[]>;
  add(word: string): Promise<string[]>;
  remove(word: string): Promise<string[]>;
}

const KEY = "mf-spelling";
/** Words looked up in one call; the back end takes up to 5000. */
const BATCH = 2000;
/** Answers kept before starting afresh. */
const MAX_KNOWN = 100_000;

/** English as the system has it, or the system's own checker where English is not used. */
export function defaultChoice(languages: readonly string[] = navigator.languages ?? []): SpellingChoice {
  const english = languages.find((l) => /^en\b/i.test(l));
  if (!english) return "system";
  return /^en-US$/i.test(english) ? "en-US" : "en-GB";
}

function savedChoice(): SpellingChoice {
  try {
    const saved = localStorage.getItem(KEY);
    if (SPELLING_CHOICES.some((c) => c.id === saved)) return saved as SpellingChoice;
  } catch { /* no storage: use the default */ }
  return defaultChoice();
}

let backend: SpellingBackend | null = isTauri() ? spellingCalls : null;
let choice: SpellingChoice = savedChoice();
/** Whether each word looked up so far, in the current language, is misspelt. */
let known = new Map<string, boolean>();
let waiting = new Set<string>();
/** The user's own words, once read from disk. */
let added: string[] = [];
let addedSet = new Set<string>();
let addedReady: Promise<void> | null = null;
/** Words to leave alone until the app closes. */
const ignored = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;

const subscribers = new Set<() => void>();
let version = 0;
function changed() {
  version++;
  for (const cb of [...subscribers]) cb();
}

/** Calls `cb` when an underline may have to appear or go. */
export function onSpellingChange(cb: () => void): () => void {
  subscribers.add(cb);
  return () => { subscribers.delete(cb); };
}

const language = () => (backend && (choice === "en-GB" || choice === "en-US") ? choice : null);

/** Whether the app's own checker is on. */
export const spellingOn = (): boolean => language() !== null;

/** Whether the web view should underline words itself. */
export const systemSpelling = (): boolean => choice === "system" || (!backend && choice !== "off");

function setAdded(list: string[]) {
  added = list;
  addedSet = new Set(list);
}

function readAdded(from: SpellingBackend): Promise<void> {
  return (addedReady ??= from.words().then(
    (list) => { if (backend === from) setAdded(list); },
    (e) => { console.warn("Added words could not be read", e); },
  ));
}

/** A word is accepted as it was added, and also with a capital or in capitals. */
const accepted = (set: Set<string>, word: string) => set.has(word) || set.has(word.toLowerCase());

const allowed = (word: string) => {
  const stem = word.replace(/'s$/, "");
  return [addedSet, ignored].some((set) => accepted(set, word) || accepted(set, stem));
};

async function lookUp() {
  timer = undefined;
  const asked = backend, lang = language(), answers = known;
  const words = [...waiting];
  waiting = new Set();
  if (!asked || !lang || !words.length) return;
  try {
    await readAdded(asked);
    for (let i = 0; i < words.length; i += BATCH) {
      const batch = words.slice(i, i + BATCH);
      const wrong = new Set(await asked.check(lang, batch));
      for (const w of batch) answers.set(w, wrong.has(w));
    }
  } catch (e) {
    console.warn("Spelling could not be checked", e);
    return;
  }
  // The language may have changed meanwhile; `answers` then belongs to the old one.
  if (answers === known) changed();
}

/** Whether a word is known to be misspelt. A word not seen before is looked up, and is fine until then. */
export function isMisspelt(raw: string): boolean {
  if (!language()) return false;
  const word = plainWord(raw);
  const wrong = known.get(word);
  if (wrong === undefined) {
    if (known.size > MAX_KNOWN) known = new Map();
    waiting.add(word);
    timer ??= setTimeout(() => void lookUp(), 30);
    return false;
  }
  return wrong && !allowed(word);
}

/** The same, waiting for the answer. */
export async function checkWord(raw: string): Promise<boolean> {
  const asked = backend, lang = language();
  if (!asked || !lang) return false;
  await readAdded(asked);
  const word = plainWord(raw);
  return !allowed(word) && (await asked.check(lang, [word])).length > 0;
}

/** Corrections for a word, the likeliest first, written with the same kind of apostrophe. */
export async function suggestions(raw: string): Promise<string[]> {
  const lang = language();
  if (!backend || !lang) return [];
  const found = await backend.suggest(lang, plainWord(raw));
  return raw.includes("’") ? found.map((s) => s.replace(/'/g, "’")) : found;
}

/** Leaves a word alone, everywhere, until the app closes. */
export function ignoreWord(raw: string) {
  ignored.add(plainWord(raw));
  changed();
}

export async function addWord(raw: string): Promise<void> {
  if (!backend) return;
  await readAdded(backend);
  setAdded(await backend.add(plainWord(raw)));
  changed();
}

export async function removeWord(word: string): Promise<void> {
  if (!backend) return;
  setAdded(await backend.remove(word));
  changed();
}

export function setSpellingChoice(next: SpellingChoice) {
  if (next === choice) return;
  choice = next;
  try { localStorage.setItem(KEY, next); } catch { /* lasts until the app closes */ }
  known = new Map();
  waiting = new Set();
  changed();
}

/** Uses another checker in place of the app's own. For tests. */
export function setSpellingBackend(next: SpellingBackend | null) {
  backend = next;
  known = new Map();
  waiting = new Set();
  ignored.clear();
  setAdded([]);
  addedReady = null;
  changed();
}

/** Spelling settings, for the Settings dialog. */
export function useSpelling() {
  useSyncExternalStore(onSpellingChange, () => version);
  if (backend && !addedReady) void readAdded(backend).then(changed);
  return { choice, setChoice: setSpellingChoice, available: backend !== null, added, removeWord };
}

/** A misspelt word in an editor, for the right-click menu. */
export interface SpellingHit {
  word: string;
  /** Writes `text` in its place, as one step to undo. */
  replace(text: string): void;
  /** Hands the keyboard back to the editor. */
  focus(): void;
}

const OPEN = "mf-spelling";
/** Asks the editor filling `host` to show corrections for the word at the cursor. `none` runs if it is spelt correctly. */
export function openSpellingMenu(host: HTMLElement | null | undefined, none: () => void) {
  host?.dispatchEvent(new CustomEvent(OPEN, { detail: none }));
}
export function onOpenSpellingMenu(host: HTMLElement, open: (none: () => void) => void): () => void {
  const listen = (e: Event) => open((e as CustomEvent<() => void>).detail);
  host.addEventListener(OPEN, listen);
  return () => host.removeEventListener(OPEN, listen);
}
