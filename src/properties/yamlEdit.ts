import { Document, isMap, isScalar, isSeq, parseDocument } from "yaml";

/** What a property's value is, for choosing how to edit it. */
export type PropKind = "text" | "number" | "checkbox" | "list" | "date" | "other";

export type PropValue = string | number | boolean | string[];

export interface Property {
  key: string;
  kind: PropKind;
  value: PropValue;
  /** For "other" (nested maps, mixed lists): the YAML as text, shown but not edited here. */
  raw?: string;
}

export type Parsed =
  | { ok: true; props: Property[] }
  | { ok: false; reason: string };

const DATE = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?)?$/;

function parse(yaml: string): { doc: Document.Parsed } | { reason: string } {
  const doc = parseDocument(yaml);
  if (doc.errors.length) return { reason: doc.errors[0].message.split("\n")[0] };
  if (doc.contents && !isMap(doc.contents)) return { reason: "The front matter is not a list of properties." };
  return { doc };
}

/** Reads front matter YAML as a flat list of properties, comments and order untouched elsewhere. */
export function readProperties(yaml: string): Parsed {
  const r = parse(yaml);
  if ("reason" in r) return { ok: false, reason: r.reason };
  const map = r.doc.contents;
  if (!isMap(map)) return { ok: true, props: [] };
  const props: Property[] = [];
  for (const pair of map.items) {
    const key = String(isScalar(pair.key) ? pair.key.value : pair.key);
    const v = pair.value;
    if (isScalar(v)) {
      const x = v.value;
      if (typeof x === "boolean") props.push({ key, kind: "checkbox", value: x });
      else if (typeof x === "number") props.push({ key, kind: "number", value: x });
      else if (typeof x === "string") props.push({ key, kind: DATE.test(x) ? "date" : "text", value: x });
      else props.push({ key, kind: "text", value: "" }); // null: "key:" with nothing after it
    } else if (isSeq(v) && v.items.every((i) => isScalar(i) && (typeof i.value === "string" || typeof i.value === "number"))) {
      props.push({ key, kind: "list", value: v.items.map((i) => String((i as { value: unknown }).value)) });
    } else {
      props.push({ key, kind: "other", value: "", raw: String(new Document(v).toString()).trimEnd() });
    }
  }
  return { ok: true, props };
}

function edit(yaml: string, fn: (doc: Document.Parsed, map: import("yaml").YAMLMap) => void): string {
  const doc = parseDocument(yaml);
  if (!isMap(doc.contents)) doc.contents = doc.createNode({}) as never;
  fn(doc, doc.contents as import("yaml").YAMLMap);
  const map = doc.contents as import("yaml").YAMLMap;
  return map.items.length ? doc.toString({ lineWidth: 0 }).trimEnd() : "";
}

/** Sets a property, keeping its place and any comments. A new key goes at the end. */
export function setProperty(yaml: string, key: string, value: PropValue): string {
  return edit(yaml, (doc, map) => {
    const current = map.get(key, true);
    // A plain value changed in place keeps its comment and quoting choices.
    if (isScalar(current) && !Array.isArray(value)) { current.value = value; return; }
    const node = doc.createNode(value);
    if (map.has(key)) map.set(key, node);
    else map.add(doc.createPair(key, node));
  });
}

export function removeProperty(yaml: string, key: string): string {
  return edit(yaml, (_doc, map) => { map.delete(key); });
}

/** Renames a key in place. Does nothing if the new name is taken or empty. */
export function renameProperty(yaml: string, from: string, to: string): string {
  const name = to.trim();
  if (!name || name === from) return yaml;
  return edit(yaml, (doc, map) => {
    if (map.has(name)) return;
    const pair = map.items.find((p) => String(isScalar(p.key) ? p.key.value : p.key) === from);
    if (pair) pair.key = doc.createNode(name);
  });
}

/** Starting value for a new property of a kind. */
export function defaultValue(kind: Exclude<PropKind, "other">): PropValue {
  switch (kind) {
    case "checkbox": return false;
    case "number": return 0;
    case "list": return [];
    case "date": return new Date().toISOString().slice(0, 10);
    default: return "";
  }
}
