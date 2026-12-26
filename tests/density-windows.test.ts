import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { Receipt, Stage } from "@/features/benchmark/device-receipt";
import {
  copyWindowRows,
  metricText,
  orderedWindows,
  windowColumns,
  windowViews,
} from "@/features/benchmark/window-inspection";

const t = interfaceText("en");
const columns = windowColumns(t);
const receipt = JSON.parse(
  readFileSync("docs/assets/verified-goals-2026-12-13/load-a.json", "utf8"),
) as Receipt;
const sample = (changes: Partial<Stage>): Stage => ({ ...receipt.stages[0], ...changes });

test("metric sorting is stable, puts unavailable values last and keeps the receipt order untouched", () => {
  const stages = [
    sample({ p50Ms: null }),
    sample({ p50Ms: 10 }),
    sample({ p50Ms: 0 }),
    sample({ p50Ms: 10 }),
  ];
  const ids = (order: "ascending" | "descending") =>
    orderedWindows(stages, false, columns.elapsed, order).map(({ index }) => index);
  assert.deepEqual(ids("ascending"), [2, 1, 3, 0]);
  assert.deepEqual(ids("descending"), [1, 3, 2, 0]);
  assert.deepEqual(
    stages.map((stage) => stage.p50Ms),
    [null, 10, 0, 10],
  );
  assert.equal(metricText(columns.first, sample({ firstVisibleCount: 1 })), "—");
  assert.equal(metricText(columns.queue, sample({ queueP50Ms: 0 })), "0");
});

test("misses and incomplete collection are visible even when dispatch counts look normal", () => {
  const stages = [sample({}), sample({ correctTimely: 7 }), sample({ incomplete: true })];
  assert.deepEqual(
    orderedWindows(stages, true).map((row) => row.index),
    [1, 2],
  );
  assert.equal(metricText(columns.late, stages[1]), "1");
  assert.equal(metricText(columns.wrong, stages[1]), "0");
  assert.deepEqual(orderedWindows([stages[0]], true), []);
});

test("a spreadsheet selection contains the displayed values in view order and no run metadata", () => {
  const chosen = [
    sample({ window: 2, p95Ms: null, queueP50Ms: 0 }),
    sample({ window: 1, p95Ms: 920.3, queueP50Ms: 50.9 }),
  ];
  assert.equal(
    copyWindowRows(chosen, [columns.queue, columns.p95], t),
    "Load · Window\tQueue P50 (ms)\tP95 (ms)\n1 in flight · #2\t0\t—\n1 in flight · #1\t51\t920",
  );
  for (const locale of ["zh-CN", "en", "zh-TW", "ko", "ja"] as const) {
    const language = interfaceText(locale);
    const translated = windowColumns(language);
    const text = copyWindowRows(
      receipt.stages,
      windowViews.summary.map((key) => translated[key]),
      language,
    );
    assert.ok(text.split("\n").every((row) => row.split("\t").length === 8));
    assert.doesNotMatch(text, /undefined|NaN|4799e27e|M1 Max|Ollama/);
  }
});
