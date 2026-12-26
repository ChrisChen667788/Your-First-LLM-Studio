import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readPersonalImport, pendingFreezeKey } from "@/features/benchmark/upgrade-import";
import { receiptSchema, trialSchema, summarizeObservations } from "@/features/benchmark/first-use";
import { availableDataDirectory } from "@/features/desktop/first-run-readiness";
import { UpgradePairEvidence } from "@/features/benchmark/UpgradePairEvidence";
import type { UpgradeReportInput, UpgradePair } from "@/features/benchmark/upgrade-report";
import { preferredLocale, normalizeLocale } from "@/lib/i18n";
import { UpgradeFirstRun } from "@/features/benchmark/UpgradeFirstRun";

test("one multiline task stays intact and 20–100 rows preserve source groups and mandatory cases", () => {
  assert.equal(
    readPersonalImport("def test():\n    return 1", "single").cases[0].prompt,
    "def test():\n    return 1",
  );
  for (const n of [20, 100]) {
    const pack = readPersonalImport(
      Array.from({ length: n }, (_, i) =>
        ["改写第" + i + "条", "改写", "文档" + Math.floor(i / 2), i === 0 ? "是" : "否"].join("\t"),
      ).join("\r\n"),
      "lines",
    );
    assert.equal(pack.cases.length, n);
    assert.equal(new Set(pack.cases.map((x) => x.sourceGroupId)).size, n / 2);
    assert.equal(pack.cases.filter((x) => x.critical).length, 1);
  }
  assert.throws(() => readPersonalImport("a\n a ", "lines"), /第 2 题与第 1 题重复/);
  assert.throws(() => readPersonalImport("a\ts\tx\tmaybe", "lines"), /第 1 行/);
  assert.throws(
    () => readPersonalImport('{"api_key":"DO-NOT-REPEAT"}', "json"),
    (e) => e instanceof Error && e.message.includes("凭据") && !e.message.includes("DO-NOT-REPEAT"),
  );
  assert.throws(() => readPersonalImport("a\nsomeone@example.invalid", "lines"), /第 2 行/);
  assert.throws(() => readPersonalImport("a\n密码：test", "lines"), /凭据/);
  assert.throws(() => readPersonalImport('{"q":"\\u0073k-abcdefghijklm"}', "json"), /凭据/);
  assert.throws(
    () => readPersonalImport("{PRIVATE TEXT", "json"),
    (e) => e instanceof Error && !e.message.includes("PRIVATE"),
  );
});
test("pending freeze only persists a digest and a random ID, never raw text", () => {
  const map = new Map<string, string>();
  const s = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => map.set(k, v) };
  assert.equal(pendingFreezeKey("a", s), pendingFreezeKey("a", s));
  assert.notEqual(pendingFreezeKey("b", s), pendingFreezeKey("a", s));
  assert.equal(map.size, 2);
});
test("internal rehearsals, duplicates and second attempts do not inflate first-use counts", () => {
  const first = () =>
    receiptSchema.parse({
      schema: "studio.first-use.v1",
      kind: "participant",
      participant: randomUUID(),
      attempt: "first",
      seconds: [0, 15],
      blockedAt: 2,
      problem: "不知如何导入",
      helped: true,
      outcome: "还没判断",
    });
  const a = first(),
    b = first(),
    c = {
      ...first(),
      blockedAt: null,
      problem: "无",
      seconds: [0, 10, 20, 30, 40],
      outcome: "能指出一条原答",
    };
  assert.equal(summarizeObservations([a, b]).fixes.length, 0);
  assert.deepEqual(
    summarizeObservations([a, b, c, a, { ...c, attempt: "retest" }, { ...first(), kind: "internal" }]),
    {
      participants: 3,
      completed: 1,
      retests: 1,
      helped: 3,
      explained: 1,
      fixes: [{ name: "导入任务", count: 2 }],
    },
  );
  assert.throws(() => summarizeObservations([a, { ...a, seconds: [0, 3] }]), /冲突/);
  assert.throws(() => summarizeObservations([{ ...c, seconds: [0, 10, 3] }]));
  assert.throws(() => summarizeObservations([{ ...c, answer: "private" }]));
  assert.equal(trialSchema.safeParse({}).success, false);
  assert.equal(trialSchema.safeParse({ ...c, started: 1, blockedAt: 1, problem: "无" }).success, true);
});
test("offline walkthrough is available without inference and a missing external volume cannot fall back to /Volumes", () => {
  assert.equal(availableDataDirectory("/Volumes/" + randomUUID() + "/data"), false);
  assert.equal(availableDataDirectory("package.json"), false);
  const html = renderToStaticMarkup(
    createElement(UpgradeFirstRun, {
      onReplay: () => {
        throw Error();
      },
    }),
  );
  assert.match(html, /看离线示例/);
  assert.match(html, /用我的模型跑一次/);
});
test("legacy identities stay visible, missing runtime receipts never attest a single change", () => {
  const input = {
    baselineId: "old",
    candidateId: "new",
    changeKind: "quantization",
    log: {
      results: [
        { targetId: "old", modelIdentity: { requestedModel: "local-qwen3-0.6b" } },
        { targetId: "new", modelIdentity: { requestedModel: "local-qwen35-0.8b-4bit" } },
      ],
    },
  } as UpgradeReportInput;
  const pair = {
    problems: ["实际返回模型未知或与请求不符"],
    baseline: { runtimeEvidence: { actualModel: "wrong-model" } },
  } as UpgradePair;
  const html = renderToStaticMarkup(createElement(UpgradePairEvidence, { input, pair }));
  assert.match(html, /local-qwen3-0\.6b/);
  assert.match(html, /wrong-model/);
  assert.match(html, /待核实/);
  assert.doesNotMatch(html, /单变量条件一致/);
});

test("desktop readiness never contacts an external endpoint or starts inference", async (t) => {
  const { GET } = await import("@/app/api/desktop/readiness/route");
  const prior = process.env.LOCAL_AGENT_BASE_URL;
  t.after(() => {
    if (prior === undefined) delete process.env.LOCAL_AGENT_BASE_URL;
    else process.env.LOCAL_AGENT_BASE_URL = prior;
  });
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (uri: URL) => {
    calls.push(String(uri));
    return Response.json({ available_models: [], runtime_import_error: "missing" });
  });
  process.env.LOCAL_AGENT_BASE_URL = "https://provider.invalid/v1";
  assert.equal((await (await GET()).json()).gateway, "unchecked");
  assert.deepEqual(calls, []);
  process.env.LOCAL_AGENT_BASE_URL = "http://127.0.0.1:4111/v1";
  assert.equal((await (await GET()).json()).gateway, "missing-runtime");
  assert.deepEqual(calls, ["http://127.0.0.1:4111/health"]);
});

test("match a supported UI language in priority order and keep Chinese scripts distinct", () => {
  assert.equal(normalizeLocale("zh-Hant-HK"), "zh-TW");
  assert.equal(normalizeLocale("zh_MO"), "zh-TW");
  assert.equal(normalizeLocale("zh-Hans-TW"), "zh-CN");
  assert.equal(preferredLocale("JA-jp", ["ko"]), "ja");
  assert.equal(preferredLocale("malformed_tag", ["ar", "ko-KR", "ja"]), "ko");
  assert.equal(preferredLocale(null, ["zh-HK","en-GB"]), "zh-TW");
  assert.equal(preferredLocale(null, ["es-419", "fr-CA"]), "en");
});

test("pasted multilingual tasks keep the same identity across UI languages", () => {
  const raw = "¿Cuándo?\tCita\ta\tYES\nمتى؟\tموعد\tb\tno\n日時は？\t日程\tc\t是";
  const pack = readPersonalImport(raw, "lines", true);
  assert.deepEqual(pack, readPersonalImport(raw, "lines", false));
  assert.deepEqual(pack.cases.map(r => [r.prompt,r.critical]), [["¿Cuándo?",true],["متى؟",false],["日時は？",true]]);
  assert.doesNotMatch(pack.label, /中文/);
  assert.throws(() => readPersonalImport("a\ts\tx\tok", "lines", true), /Line 1/);
  assert.throws(() => readPersonalImport("a\nuser@example.invalid", "lines", true),
    e => e instanceof Error && e.message.includes("Line 2") && !e.message.includes("user@"));
});
