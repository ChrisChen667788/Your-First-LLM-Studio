import { notebook, rules, type Book, type Rules } from "./choice-pair";
export const localKeys = { book: "studio.choice.book.v1", rules: "studio.choice.rules.v1" } as const;
export type Scope = keyof typeof localKeys;
type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const cap = 180000;
function decode(raw: string) {
  if (!raw || raw.length > cap) throw Error("size");
  return JSON.parse(raw) as unknown;
}
export function readChoice(raw: string): Book {
  const value = notebook.parse(decode(raw));
  if (value.sample || !value.jobs.length) throw Error("private");
  return value;
}
export function readRules(raw: string): Rules {
  return rules.parse(decode(raw));
}
function encode(scope: Scope, book: Book) {
  if (book.sample) throw Error("sample");
  if (scope === "rules") return JSON.stringify(rules.parse(book.rules));
  if (!book.jobs.length) throw Error("empty");
  const raw = JSON.stringify(notebook.parse(book));
  if (raw.length > cap) throw Error("size");
  return raw;
}
export function writeChoice(store: StorageLike, scope: Scope, expected: string | null, next: Book | null) {
  const key = localKeys[scope];
  const raw = next ? encode(scope, next) : null;
  if (store.getItem(key) !== expected) return { conflict: true } as const;
  if (raw === null) store.removeItem(key);
  else store.setItem(key, raw);
  if (store.getItem(key) !== raw) throw Error("storage");
  return { conflict: false, raw } as const;
}
export async function saveChoice(
  scope: Scope,
  expected: string | null,
  next: Book | null,
  valid: () => boolean,
) {
  if (!navigator.locks) throw Error("locks");
  return navigator.locks.request(localKeys[scope], () => {
    if (!valid()) return { conflict: true } as const;
    return writeChoice(localStorage, scope, expected, next);
  });
}
