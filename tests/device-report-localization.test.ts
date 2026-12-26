import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { APP_LOCALES } from "@/lib/i18n";
import { compareDevices } from "@/features/benchmark/device-comparison";
import { deviceReportText } from "@/features/benchmark/device-report-copy";
import type { Receipt } from "@/features/benchmark/device-receipt";
import { diagnosticLabel } from "@/features/models/diagnostic-labels";
import { describeAdminRuntimePhase } from "@/features/admin/runtime-formatters";

function load(side: "a" | "b"): Receipt {
  return JSON.parse(readFileSync(`docs/assets/verified-goals-2026-12-13/load-${side}.json`, "utf8"));
}

test("localized report preserves verdict, numeric values and receipt identifiers", () => {
  const a = load("a");
  const b = load("b");
  const before = JSON.stringify([a, b]);
  const expected = compareDevices(a, b);
  assert.equal(expected.agreement, "differ");
  const labels = new Set<string>();
  for (const locale of APP_LOCALES) {
    const { message, t } = deviceReportText(locale);
    const result = compareDevices(a, b, "unspecified", message);
    assert.deepEqual(result.differences, expected.differences);
    assert.equal(result.agreement, expected.agreement);
    assert.equal(result.comparable, expected.comparable);
    assert.deepEqual(result.rows.map(row => row.second), expected.rows.map(row => row.second));
    assert.equal(message("unknown-source · 原文"), "unknown-source · 原文");
    assert.equal(message("__proto__"), "__proto__");
    const label = t("{0} 档第 {1} 窗", 4, 3);
    assert.match(label, /4.*3/);
    labels.add(label);
  }
  assert.equal(labels.size, APP_LOCALES.length);
  assert.equal(JSON.stringify([a, b]), before);
});

test("localized blockers identify changed fields, interrupted tests and duplicate runs", () => {
  const a = load("a");
  const b = load("b");
  const { message } = deviceReportText("en");
  assert.match(compareDevices(a, a, "same", message).blocked.join(" "), /Same run/);
  b.recipe.goals!.firstP50Ms = 300;
  b.recipeSha256 = "1".repeat(64);
  b.stopped = "memory-pressure";
  const result = compareDevices(a, b, "same", message);
  assert.equal(result.comparable, false);
  assert.equal(result.agreement, null);
  assert.match(result.blocked.join(" "), /first-text P50 limit/);
  assert.match(result.blocked.join(" "), /B · Memory pressure limit exceeded/);
  assert.doesNotMatch(result.blocked.join(" "), /[一-龥]/);
});

test("runtime status translation keeps unfamiliar diagnostic codes available", () => {
  assert.equal(diagnosticLabel("ko")("ready-to-resume"), "재개 가능");
  assert.equal(diagnosticLabel("ja")("external-backend-v3"), "external-backend-v3");
  assert.equal(diagnosticLabel("en")("constructor"), "constructor");
  assert.equal(describeAdminRuntimePhase(null, "ko").label, "오프라인");
  assert.equal(describeAdminRuntimePhase(null, "ja").label, "オフライン");
});
