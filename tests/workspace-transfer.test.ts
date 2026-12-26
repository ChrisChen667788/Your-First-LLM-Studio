import assert from "node:assert/strict";
import test from "node:test";
import {
  changePreferences,
  currentPreferences,
  exportPreferences,
  parsePreferences,
} from "@/components/layout/portable-preferences";
import { explanation } from "@/features/benchmark/decision-copy";

function browser(seed: Record<string, string> = {}) {
  const values = new Map(Object.entries(seed));
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, v: string) => {
      values.set(key, v);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}
const dock = JSON.stringify({ width: 407, flip: true, paletteFolded: true, paletteWidth: 224 });

test("workspace transfer includes dock settings and resolved locale but no origin data or credentials", () => {
  const source = browser({
    "studio.dock.v1.draft": dock,
    "studio.appearance": "dark",
    "studio.api": "private",
    "studio.dock.v1.extra": "private",
    "studio.session": "private",
  });
  const text = exportPreferences(source, "ja");
  assert(!text.includes("private"));
  const target = browser({ "agent-ui-locale": "ko", "studio.density.models": "compact", history: "keep" });
  const prev = currentPreferences(target);
  const next = parsePreferences(text);
  changePreferences(target, prev, next);
  assert.equal(target.getItem("history"), "keep");
  assert.equal(target.getItem("studio.density.models"), null);
  assert.equal(target.getItem("agent-ui-locale"), "ja");
  assert.equal(target.getItem("studio.dock.v1.draft"), dock);
  changePreferences(target, next, prev);
  assert.deepEqual(currentPreferences(target), prev);
});

test("settings reject unknown fields, extra payload, dangerous widths and malformed files before any write", () => {
  const data = JSON.parse(exportPreferences(browser(), "en"));
  for (const patch of [
    { __unknown__: "x" },
    { "studio.dock.v1.draft": JSON.stringify({ width: 405, flip: false, endpoint: "private" }) },
    { "studio.dock.v1.compare": dock },
    { "studio.sidebar.width": "999" },
    { "agent-ui-locale": "en-US" },
    { "studio.appearance": { value: "dark" } },
    { "studio.dock.v1.draft": '{"flip":false,"width":2048}' },
  ])
    assert.throws(() => parsePreferences(JSON.stringify({ ...data, settings: { ...data.settings, ...patch } })));
  for (const bad of ["null", "{}", JSON.stringify({ ...data, apiKey: "private" }), " ".repeat(8193) + JSON.stringify(data)])
    assert.throws(() => parsePreferences(bad));
});

test("interrupted import rolls back completed writes and refuses stale previews and undo", () => {
  const target = browser({ "agent-ui-locale": "ko" });
  const after = parsePreferences(exportPreferences(browser({ "studio.sidebar": "compact", "studio.appearance": "dark" }), "ja"));
  const before = currentPreferences(target);
  assert.throws(
    () =>
      changePreferences(
        {
          ...target,
          setItem(k, v) {
            if (k === "studio.sidebar") throw Error("quota");
            target.setItem(k, v);
          },
        },
        before,
        after,
      ),
    /quota/,
  );
  assert.deepEqual(currentPreferences(target), before);
  target.setItem("studio.appearance", "light");
  assert.throws(() => changePreferences(target, before, after), /changed/);
  assert.equal(target.getItem("studio.appearance"), "light");
  assert.throws(() => changePreferences(target, after, before), /changed/);
});

test("localized explanations preserve source labels, unknown text and legacy rendering", () => {
  const msg = "Project 乙 · 关键题仍待核实";
  for (const lang of ["en", "ko", "ja", "zh-TW"] as const) {
    const translated = explanation(msg, false, lang);
    assert.ok(translated.startsWith("Project 乙 · ") && translated !== msg);
    assert.equal(explanation("原始笔记 · 不转写", true, lang), "原始笔记 · 不转写");
    assert.ok(explanation("再补 4 个可判分的独立来源", false, lang).includes("4"));
    assert.ok(!explanation("候选 · 输入被截短", true, lang).includes("候选"));
  }
  assert.equal(explanation(msg, false), msg);
  assert.equal(explanation(msg, true), "Project 乙 · Required task still unverified");
});
