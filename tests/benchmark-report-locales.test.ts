import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { APP_LOCALES } from "@/lib/i18n";
import { classifyBenchmarkFailure, summarizeBenchmarkFailures } from "@/features/benchmark/failure-analysis";
import { formatBenchmarkReportMatchSource } from "@/features/benchmark/release-evidence-formatters";
import { nextComparisonStep } from "@/features/benchmark/UpgradePairEvidence";
import { UpgradeScoreBreakdown } from "@/features/benchmark/UpgradeScoreBreakdown";
import { buildUpgradeReport, defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

test("historical reports respect the selected locale without changing evidence or the missing pair denominator", () => {
  const input = upgradeReportFixture(6, false, 2);
  input.log.results[1].samples.pop();
  const scene = buildUpgradeReport(input, defaultUpgradePolicy(), []).scenarios[0];
  const snapshot = JSON.stringify(scene);
  const expected = {
    "zh-CN": ["旧错复测", "新私题", "先补第 2 轮", "最近记录", "连接失败"],
    "zh-TW": ["舊錯復測", "新私題", "先補第 2 輪", "最近記錄", "連線失敗"],
    en: ["Prior failures", "New private", "Recover the missing answer", "Recent window", "Connection failed"],
    ko: ["이전 오답 재검사", "새 개인 문제", "2회차의 후보 답변", "최근 기록", "연결 실패"],
    ja: ["過去の誤答を再テスト", "新しい個人問題", "第 2 回の候補", "最近の記録", "接続失敗"],
  };
  for (const locale of APP_LOCALES) {
    const [prior, fresh, next, source, failed] = expected[locale];
    const en = !locale.startsWith("zh");
    const html = renderToStaticMarkup(createElement(UpgradeScoreBreakdown, { value: scene.breakdown, en, locale }));
    for (const label of [prior, fresh, "11/12"]) assert.ok(html.includes(label), label);
    assert.ok(nextComparisonStep(scene, en, locale).includes(next), locale);
    assert.equal(formatBenchmarkReportMatchSource(locale, "recent-window"), source);
    const summary = summarizeBenchmarkFailures(
      [{ targetLabel: "local", samples: [{ ok: false, warning: "fetch failed" }] }],
      undefined, undefined, locale,
    );
    assert.equal(summary?.groups[0].label, failed);
    assert.equal(summary?.mostlyOperational, true);
    assert.equal(classifyBenchmarkFailure("原始 runtime message", locale).detail, "原始 runtime message");
    assert.equal(JSON.stringify(scene), snapshot);
  }
});
