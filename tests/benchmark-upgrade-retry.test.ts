import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { UpgradeCallDetails, UpgradeRetryFailures } from "@/features/benchmark/UpgradeCallSummary";
import { priorRequests, requestAccounting, upgradeAccounting } from "@/features/benchmark/upgrade-accounting";
import { buildUpgradePairs, buildUpgradeReport, defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import type { UpgradeDetail } from "@/features/benchmark/upgrade-session";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

test("only confirmed failures can be retried, and the original run id is bound to the button", () => {
  const { log } = upgradeReportFixture(5);
  const [timeout, wrong, missing, skipped, cancelled] = log.results[1].samples;
  Object.assign(timeout, { ok: false, warning: "deadline exceeded", latencyMs: 9000 });
  wrong.passed = false;
  Object.assign(missing, { ok: false, latencyMs: 0 });
  Object.assign(skipped, { ok: false, dispatched: false });
  Object.assign(cancelled, { ok: false, dispatched: true, warning: "cancelled" });
  const detail = {
    evaluation: log,
    session: {
      jobs: { evaluation: { runId: "frozen-source", status: "completed", retryable: true } },
      recovery: { targets: log.results.map(g => ({ targetId: g.targetId, canReuse: true })) },
      plan: { input: { budget: { kind: "minutes", minutes: 3 } } },
    },
  } as UpgradeDetail;
  const onRetry = (runId: string) => assert.equal(runId, "frozen-source");
  const markup = () => renderToStaticMarkup(createElement(UpgradeRetryFailures, { detail, busy: false, onRetry }));
  assert.match(markup(), /只重试 2 次失败请求/);
  assert.match(markup(), /最多再用 3 分钟/);
  const tree = UpgradeRetryFailures({ detail, busy: false, onRetry });
  assert.ok(tree);
  tree.props.children[0].props.onClick();
  assert.match(renderToStaticMarkup(createElement(UpgradeRetryFailures, { detail, busy: true, onRetry })), /disabled/);
  detail.session.recovery!.targets[0].canReuse = false;
  assert.match(markup(), /disabled/);
  detail.session.jobs.evaluation!.retryable = false;
  assert.equal(markup(), "");
});

test("successful retries expose the previous failures without duplicate waits or private diagnostics", () => {
  const input = upgradeReportFixture(2);
  const [ok, retry] = input.log.results[1].samples;
  ok.latencyMs = 120;
  ok.priorAttempts = priorRequests(ok);
  ok.resumedFromCheckpoint = true;
  retry.latencyMs = 80;
  retry.priorAttempts = priorRequests({ ...retry, ok: false, warning: "timeout /private/log", latencyMs: 9000 });
  const pairs = buildUpgradePairs(input);
  const report = buildUpgradeReport(input, defaultUpgradePolicy(), []);
  const accounting = upgradeAccounting(pairs, report)[0];
  const html = renderToStaticMarkup(createElement(UpgradeCallDetails, { accounting, pairs }));
  assert.match(html, /2 \/ 3 \/ 2/);
  assert.match(html, /超时 · 等待 9,000 ms/);
  assert.match(html, /9,200 ms/);
  assert.doesNotMatch(html, /private/);
  assert.equal(report.scenarios[0].calls, 5);
  assert.equal(report.scenarios[0].plannedCalls, 4);
  const next = { ...ok, priorAttempts: priorRequests(ok) };
  assert.equal(requestAccounting([next]).attemptedRequestMs, 120, "a repeated checkpoint read costs nothing");
});
