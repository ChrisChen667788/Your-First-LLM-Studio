import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { APP_LOCALES, type AppLocale } from "@/lib/i18n";
import { UpgradeFirstRun } from "@/features/benchmark/UpgradeFirstRun";
import samples from "@/features/benchmark/offline-pairs.json";

test("first comparison localizes the UI in every app language but never rewrites recorded evidence", () => {
  const cues: Record<AppLocale, [string, string, string]> = {
    "zh-CN": ["首次比较", "添加对照模型", "候选多用"],
    "zh-TW": ["首次比較", "添加對照模型", "候選多用"],
    en: ["First comparison", "Add a second model", "The candidate took"],
    ja: ["初回比較", "比較モデルを追加", "候補は"],
    ko: ["첫 비교", "비교 모델 추가", "후보가"],
  };
  for (const locale of APP_LOCALES) {
    const html = renderToStaticMarkup(createElement(UpgradeFirstRun, {
      locale, localCount: 1, showExample: true, onReplay: assert.fail,
    }));
    for (const cue of cues[locale]) assert.ok(html.includes(cue), locale + " missing " + cue);
    const sample = samples.cases[0];
    assert.ok(html.includes(sample.prompt));
    for (const row of sample.answers) assert.ok(html.includes(row.answer));
    assert.equal(html.match(/lang="zh-CN"/g)?.length, 3);
    if (locale !== "en") assert.doesNotMatch(html, /The candidate took|Add a second model/);
  }
});
