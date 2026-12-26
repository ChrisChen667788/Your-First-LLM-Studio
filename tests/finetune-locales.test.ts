import assert from "node:assert/strict";
import test from "node:test";
import { APP_LOCALES } from "@/lib/i18n";
import { trainingCopy, trainingText } from "@/features/finetune/localized-copy";
import { trainingNotice, trainingStatus } from "@/features/finetune/training-status";
import { artifactLabel, metricLabel, operationSummary, operationTitle, workerMessage } from "@/features/finetune/report-copy";
import { retestFailure, retestMessage } from "@/features/finetune/lora-retest-copy";
import { buildFineTuneLoraStandardsViewModel, loraSettingLabel } from "@/features/finetune/lora-standards";
import {
  COMMUNITY_DATASET_PRESETS,
  getCommunityPresetDescription,
  getCommunityPresetLicenseRiskLabel,
} from "@/features/finetune/community-preset-catalog";

test("fine-tuning has the same fields, parameter help and adapter checks in all five locales", () => {
  const baseline = trainingCopy("en");
  for (const lang of APP_LOCALES) {
    const { text, help } = trainingCopy(lang);
    const t = trainingText(lang);
    assert.deepEqual(Object.keys(text).sort(), Object.keys(baseline.text).sort());
    assert.deepEqual(Object.keys(help).sort(), Object.keys(baseline.help).sort());
    const lora = buildFineTuneLoraStandardsViewModel("Qwen3-4B", t);
    const copy = [
      ...Object.values(text),
      ...Object.values(help),
      ...lora.checklist,
      ...lora.schedulerPresets.map((preset) => loraSettingLabel(t, preset.id)),
      ...lora.packingPolicies.map((policy) => loraSettingLabel(t, policy.id)),
      ...COMMUNITY_DATASET_PRESETS.map((preset) => getCommunityPresetDescription(preset, lang)),
      trainingStatus(t, "failed"),
      retestMessage("单个文件不能超过 4 MiB。", lang),
    ];
    for (const phrase of copy) {
      assert.ok(phrase.trim(), lang);
      if (lang === "en" || lang === "ko") assert.doesNotMatch(phrase, /\p{Script=Han}/u, lang);
    }
  }
  assert.equal(trainingCopy("ja-JP").text.refresh, "更新");
  assert.equal(trainingCopy("zh-Hant-TW").text.datasetSave, "儲存資料集");
  assert.equal(trainingCopy("ko-KR").text.trainingArgsMatrix, "학습 매개변수");
});

test("training diagnostics keep source line numbers, user paths and unknown provider messages intact", () => {
  const path = "/datasets/会議록-2026.jsonl";
  for (const lang of APP_LOCALES) {
    const t = trainingText(lang);
    const row = trainingNotice(t, "Line 41: invalid JSON.");
    assert.match(row, /41/);
    assert.match(row, /JSON/);
    assert.ok(trainingNotice(t, "Dataset path does not exist. Checked: " + path).endsWith(path));
    assert.equal(trainingNotice(t, "Runtime #17 · " + path), "Runtime #17 · " + path);
    assert.match(trainingNotice(t, "Community dataset download failed: HTTP 404."), /404/);
    assert.match(retestMessage("单个文件不能超过 4 MiB。", lang), /4 MiB/);
    assert.doesNotThrow(() => retestMessage("constructor", lang));
  }
  const unknown = { ...COMMUNITY_DATASET_PRESETS[0], license: "Undeclared" };
  assert.equal(getCommunityPresetLicenseRiskLabel(unknown, "en"), "Unknown");
});

test("report cards translate only known operation templates, preserving user names, metric keys and artifact paths", () => {
  const subject = "Team · 模型 / 실험 / 体験";
  const source = { kind: "evaluation", title: "Evaluation · " + subject, summary: "2/3 real adapter predictions · overlap F1 null" } as const;
  const unknown = { kind: "evaluation", title: subject, summary: "Unknown record · " + subject } as const;
  for (const locale of APP_LOCALES) {
    const t = trainingText(locale);
    assert.equal(operationTitle(t, source).subject, subject);
    assert.equal(operationTitle(t, unknown).subject, subject);
    assert.equal(operationSummary(t, unknown), unknown.summary);
    assert.match(operationSummary(t, source), /2\/3.*F1.*—/);
    assert.doesNotMatch(operationSummary(t, source), /real adapter predictions/);
    assert.equal(metricLabel(t, "constructor"), "constructor");
    assert.equal(artifactLabel(t, "__proto__"), "__proto__");
    assert.equal(artifactLabel(t, subject), subject);
    assert.ok(operationSummary(t, { kind: "export-adapter", summary: "Exported and verified adapter-bundle bytes in " + subject + "." }).endsWith(subject));
    assert.ok(operationSummary(t, { kind: "chat-adapter", summary: "Generated a real adapter response with " + subject + "." }).endsWith(subject));
    assert.match(operationSummary(t, { kind: "distillation", summary: "Generated 7/9 real teacher instruction rows for " + subject + "." }), /7\/9/);
    if (locale !== "en") {
      assert.notEqual(operationTitle(t, source).name, "Adapter evaluation");
      assert.notEqual(artifactLabel(t, "Operation manifest"), "Operation manifest");
      assert.notEqual(trainingStatus(t, "checkpointing"), "checkpointing");
    }
  }
});

test("worker diagnostics distinguish non-resumable runs, validation exclusions and unparsed logs", () => {
  const notice = "Job bundle staged. Validation split had 2 sample(s), below batch size 8; merged it back into training to avoid MLX eval startup failure.";
  const exit = "Fine-tune worker failed with exit code -9.";
  const checkpoint = "Fine-tune worker completed successfully. Selected checkpoint step 800 by eval_loss.";
  const path = "/Volumes/données/학습/素材";
  for (const locale of APP_LOCALES) {
    const t = trainingText(locale);
    assert.match(workerMessage(t, notice), /2 < 8/);
    assert.match(workerMessage(t, exit), /-9/);
    assert.match(workerMessage(t, checkpoint), /800/);
    assert.doesNotMatch(workerMessage(t, checkpoint), /eval_loss/);
    assert.equal(workerMessage(t, "unrecognized " + exit), "unrecognized " + exit);
    assert.equal(workerMessage(t, "worker stderr: " + path), "worker stderr: " + path);
    assert.ok(trainingNotice(t, "Adapter checkpoint does not exist: " + path).endsWith(path));
    assert.match(trainingNotice(t, "Missing Python runtime: " + path), /Python/);
    if (locale !== "en") {
      assert.doesNotMatch(workerMessage(t, exit), /worker failed/);
      assert.doesNotMatch(trainingNotice(t, "Fine-tune job is already running."), /already running/);
    }
  }
});

test("LoRA replay localizes structural errors but preserves literal values and JSON pointers", () => {
  for (const locale of APP_LOCALES) {
    const t = trainingText(locale);
    const type = retestFailure(t, { kind: "type", expected: "string", actual: "number", key: "room", status: "fail" });
    const parse = retestFailure(t, { kind: "parse", expected: "JSON object", actual: "duplicate JSON key", status: "fail" });
    const literal = retestFailure(t, { kind: "value", expected: "string", actual: "number", differencePath: "/room/0", status: "fail" });
    assert.match(literal, /\/room\/0.*string.*number/);
    assert.match(type, /room/);
    assert.match(parse, /JSON/);
    if (locale !== "en") {
      assert.doesNotMatch(type, /string|number/);
      assert.doesNotMatch(parse, /duplicate JSON key/);
    }
  }
});
