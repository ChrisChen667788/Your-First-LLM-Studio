import { APP_LOCALES } from "@/lib/i18n";
import { normalizeDock, type SplitId } from "./workspace-sizing";

const format = "first-llm-studio/workspace-v1";
export const maxPreferenceBytes = 8192;
const simple = {
  "agent-ui-locale": APP_LOCALES,
  "studio.appearance": ["light", "dark", "auto"],
  "studio.sidebar": ["wide", "compact"],
  "studio.chat.folded": ["1"],
  "studio.density.models": ["normal", "compact"],
  "studio.density.events": ["normal", "compact"],
  "studio.density.windows": ["normal", "compact"],
} as const;
const docks = ["chat", "compare", "retrieval", "workflow", "draft"] as const satisfies readonly SplitId[];
type Pref = keyof typeof simple | "studio.sidebar.width" | `studio.dock.v1.${SplitId}`;
export const preferenceKeys: readonly Pref[] = [
  ...(Object.keys(simple) as (keyof typeof simple)[]),
  "studio.sidebar.width",
  ...docks.map((id) => `studio.dock.v1.${id}` as const),
];
export type Preferences = Record<Pref, string | null>;
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error("invalid-preference");
}

function checked(key: Pref, value: unknown): string | null {
  if (value === null) return null;
  requireValid(typeof value === "string");
  if (key === "studio.sidebar.width") {
    requireValid(/^\d{3}$/.test(value) && Number(value) >= 198 && Number(value) <= 298);
  } else if (Object.hasOwn(simple, key)) {
    const allow: readonly string[] = simple[key as keyof typeof simple];
    requireValid(allow.includes(value));
  } else {
    const raw = JSON.parse(value);
    const dock = normalizeDock(raw, key.slice("studio.dock.v1.".length) as SplitId);
    requireValid(raw && typeof raw === "object" && Object.keys(raw).length === Object.keys(dock).length);
    for (const k of Object.keys(dock) as (keyof typeof dock)[]) requireValid(raw[k] === dock[k]);
    return JSON.stringify(dock);
  }
  return value;
}

function build(get: (key: Pref) => unknown): Preferences {
  const result = {} as Preferences;
  for (const key of preferenceKeys) result[key] = checked(key, get(key));
  return result;
}

export function currentPreferences(storage: Store): Preferences {
  return build((key) => storage.getItem(key));
}

// Never enumerate browser storage. In particular, credentials, paths and prompts cannot be copied.
export function exportPreferences(storage: Store, language: (typeof APP_LOCALES)[number]) {
  const settings = currentPreferences(storage);
  settings["agent-ui-locale"] ??= language;
  return JSON.stringify({ format, settings }, null, 2);
}

export function parsePreferences(text: string): Preferences {
  requireValid(new TextEncoder().encode(text).length <= maxPreferenceBytes);
  const file = JSON.parse(text);
  requireValid(
    file?.format === format &&
      Object.keys(file).length === 2 &&
      file.settings &&
      Object.keys(file.settings).length === preferenceKeys.length,
  );
  return build((key) => file.settings[key]);
}

export function changePreferences(storage: Store, before: Preferences, after: Preferences) {
  const current = currentPreferences(storage);
  const target = build((key) => after[key]);
  if (preferenceKeys.some((key) => current[key] !== before[key])) throw new Error("changed");
  const set = (key: Pref, value: string | null) => {
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, value);
  };
  const done: Pref[] = [];
  try {
    for (const key of preferenceKeys) {
      if (current[key] === target[key]) continue;
      set(key, target[key]);
      done.push(key);
    }
  } catch (err) {
    let partial = false;
    for (const key of done.reverse()) {
      try {
        set(key, current[key]);
      } catch {
        partial = true;
      }
    }
    if (partial) throw new Error("partial");
    throw err;
  }
}
