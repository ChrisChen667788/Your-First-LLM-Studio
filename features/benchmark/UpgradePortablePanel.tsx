"use client";
import Link from "next/link";
import { UpgradeCallSummary } from "./UpgradeCallSummary";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { useEffect, useRef, useState } from "react";
import type { PackageKind } from "./upgrade-portable-schema";
import type { portableView } from "./upgrade-portable-store";

type View = ReturnType<typeof portableView>;
const api = "/api/benchmarks/upgrade/portable";
const panel = "space-y-3 rounded-xl border border-white/15 bg-slate-900 p-4 text-slate-100";
const field = "rounded border border-white/20 bg-slate-950 p-2";
const button = "rounded border border-cyan-500/40 px-3 py-2 text-cyan-100 disabled:opacity-40";
const link = "text-cyan-200 underline";
const names = { summary: "可分享摘要", receipt: "脱敏逐项记录", private: "私有复跑包" };
const verdicts = {
  retain: "保留当前",
  replace: "采用候选",
  "both-fail": "双方均未满足",
  insufficient: "证据不足",
};
const errorText = (e: unknown) => (e instanceof Error ? e.message : "读取失败");
async function load(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...init });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "读取失败");
  return data;
}
function JsonDownload({ source, name, label }: { source: string; name: string; label: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(new Blob([source], { type: "application/json" }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [source]);
  return url ? (
    <a download={name + ".json"} className={link} href={url}>
      {label}
    </a>
  ) : null;
}
export function UpgradeExport({ sessionId, revisionId }: { sessionId: string; revisionId?: string }) {
  const [kind, setKind] = useState<PackageKind>("summary");
  const [device, setDevice] = useState("unknown"),
    [include, setInclude] = useState(false);
  const [preview, setPreview] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const seq = useRef(0);
  useEffect(
    () => () => {
      seq.current++;
    },
    [],
  );
  function reset() {
    seq.current++;
    setPreview("");
    setBusy(false);
    setInclude(false);
    setError("");
  }
  async function prepare() {
    const version = ++seq.current;
    setError("");
    setPreview("");
    setBusy(true);
    try {
      const body = await load(api + "?action=export", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId, revisionId, kind, deviceClass: device, includeOriginals: include }),
      });
      if (version === seq.current) setPreview(JSON.stringify(body));
    } catch (e) {
      if (version === seq.current) setError(errorText(e));
    } finally {
      if (version === seq.current) setBusy(false);
    }
  }
  return (
    <section id="upgrade-portable-export" className={panel}>
      <h2 className="text-lg font-semibold">导出本次比较</h2>
      <p>
        {revisionId
          ? "使用当前选择的已保存判定版本。"
          : "使用冻结条件和当前投票。若调整了权重，请先保存该版判定。"}
      </p>
      <label>
        导出内容{" "}
        <select
          className={field}
          value={kind}
          onChange={(e) => {
            reset();
            setKind(e.target.value as PackageKind);
          }}
        >
          {(Object.keys(names) as PackageKind[]).map((k) => (
            <option key={k} value={k}>
              {names[k]}
            </option>
          ))}
        </select>
      </label>
      {kind === "summary" && <p>仅含编号场景、判定、计数和请求等待汇总。题目、回答、评语、模型名称和端点均已省略。</p>}
      {kind === "receipt" && (
        <>
          <p>
            用例与制品使用指纹。逐行记录有效配置、设备类别、规则版本、结果和错误类别。持有相同材料的人可以对照指纹。
          </p>
          <label>
            运行设备（本人声明）{" "}
            <select
              className={field}
              value={device}
              onChange={(e) => {
                reset();
                setDevice(e.target.value);
              }}
            >
              {Object.entries({
                unknown: "未知",
                "apple-silicon": "Apple Silicon",
                "discrete-gpu": "独立 GPU",
                cpu: "CPU",
                other: "其他",
              }).map(([v, s]) => (
                <option key={v} value={v}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {kind === "private" && (
        <label className="block">
          <input
            type="checkbox"
            checked={include}
            onChange={(e) => {
              reset();
              setInclude(e.target.checked);
            }}
          />{" "}
          包含本次选中材料、原答、规则、配置与评语，供本人离线复判
        </label>
      )}
      <button
        className={button}
        disabled={busy || (kind === "private" && !include)}
        onClick={() => void prepare()}
      >
        {busy ? "正在生成…" : "预览导出文件"}
      </button>
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <p>
            JSON 预览 · {(new Blob([preview]).size / 1024).toFixed(1)} KiB
            {preview.length > 6000 ? " · 显示前 6,000 字符" : ""}
          </p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-slate-950 p-2 text-xs">
            {preview.slice(0, 6000)}
          </pre>
          <JsonDownload source={preview} name={"Local-LLM-Lab-" + kind} label={"下载" + names[kind]} />
        </>
      )}
      <p>
        <Link href="/benchmarks/upgrade/portable" className={link}>
          打开已导出的文件
        </Link>
      </p>
    </section>
  );
}
type PrivateView = Extract<View, { kind: "private" }>;
type DecisionRow = PrivateView["report"]["scenarios"][number]["rows"][number];
type Answer = PrivateView["answers"][number];
const outcomes = {
  improved: "候选改善",
  regressed: "候选退化",
  tied: "双方打平",
  "both-failed": "双方均未满足",
  unknown: "未能判定",
};
const rawText =
  "max-h-56 max-w-full overflow-auto whitespace-pre-wrap break-all rounded bg-slate-950 p-3 text-sm";
const abbreviated = (text: string, limit = 42) => (text.length > limit ? text.slice(0, limit) + "…" : text);
const jsonTypes: Record<string, string> = {
  number: "数字",
  string: "字符串",
  boolean: "布尔值",
  array: "数组",
  object: "对象",
  null: "空值",
  missing: "缺失",
};

function ruleSummary(row: DecisionRow, answer?: Answer) {
  if (row.outcome === "unknown" && !row.rawBothRuleFailures) return row.problems[0] ?? "缺少可比的判分证据";
  if (!answer?.rule || row.human) return row.human ? "依据本人盲评" : "缺少逐题规则";
  const rule = answer.rule;
  function side(name: string, output: string | undefined, passed: boolean) {
    if (passed) return name + "通过";
    if (output === undefined) return name + "缺答卷";
    const result = evaluatePersonalJson(output, rule, row.caseId);
    const error = result.evaluation?.checks?.find((c) => c.status === "fail");
    if (!error) return name + "未通过";
    if (error.kind === "parse")
      return name + (error.actual === "Markdown fence" ? "多了 Markdown 代码围栏" : "未返回有效 JSON 对象");
    if (error.kind === "keys") return name + "的字段集合不符";
    const key = abbreviated(error.differencePath ?? error.key ?? "字段", 18);
    if (error.kind === "type")
      return (
        name +
        "的 " +
        key +
        " 应为" +
        (jsonTypes[error.expected] ?? error.expected) +
        "，实际为" +
        (jsonTypes[error.actual ?? "missing"] ?? "未知类型")
      );
    return (
      name +
      "的 " +
      key +
      " 应为 " +
      abbreviated(error.expected, 22) +
      "，实际 " +
      abbreviated(error.actual ?? "缺失", 22)
    );
  }
  return [
    side("基线", answer.baseline, row.outcome === "regressed" || row.outcome === "tied"),
    side("候选", answer.candidate, row.outcome === "improved" || row.outcome === "tied"),
  ].join(" · ");
}

type EvidenceItem = { row: DecisionRow; answer?: Answer; source: string; number?: number };
function EvidenceRow({ item }: { item: EvidenceItem }) {
  const { row, answer } = item;
  const [open, setOpen] = useState(false);
  return (
    <details
      className="rounded-lg border border-slate-700 bg-slate-950/35"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer rounded-lg px-3 py-2 text-sm marker:text-cyan-300">
        <span className="font-semibold text-slate-100">{outcomes[row.outcome]}</span>{" "}
        <span className="ml-2 text-slate-300">
          第 {item.number ?? "?"} 题 · 第 {row.round} 轮 · {abbreviated(item.source)} ·{" "}
          {abbreviated(row.stratum)}
        </span>
        <span className="mt-1 block pl-4 text-slate-300">{ruleSummary(row, answer)}</span>
      </summary>
      {open && (
        <div className="space-y-3 border-t border-slate-700 p-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {(["baseline", "candidate"] as const).map((side) => (
              <div key={side} className="min-w-0">
                <h4 className="mb-1 text-sm font-semibold">{side === "baseline" ? "基线原答" : "候选原答"}</h4>
                <pre className={rawText}>
                  {answer?.[side] === "" ? "（空字符串）" : (answer?.[side] ?? "缺答卷")}
                </pre>
              </div>
            ))}
          </div>
          {row.problems.length > 0 && <p className="text-sm">{row.problems.join(" · ")}</p>}
          <details>
            <summary className="cursor-pointer text-sm text-cyan-200">查看完整题文和评分规则</summary>
            <div className="mt-2 space-y-2">
              <p className="break-all text-sm">
                题号 {row.caseId} · 来源组 {row.sourceGroupId}
              </p>
              <pre className={rawText}>{row.prompt}</pre>
              <pre className={rawText}>
                {answer?.rule ? JSON.stringify(answer.rule, null, 2) : "本人偏好评审"}
              </pre>
            </div>
          </details>
        </div>
      )}
    </details>
  );
}
function EvidenceList({ items }: { items: EvidenceItem[] }) {
  const [page, setPage] = useState(0);
  const size = 8,
    pages = Math.ceil(items.length / size);
  return (
    <div className="space-y-2">
      {items.slice(page * size, (page + 1) * size).map((item) => (
        <EvidenceRow key={item.row.pairId} item={item} />
      ))}
      {pages > 1 && (
        <div className="flex items-center gap-3 text-sm">
          <button className={button} disabled={!page} onClick={() => setPage(page - 1)}>
            上一页
          </button>
          <span>
            第 {page + 1}/{pages} 页
          </span>
          <button className={button} disabled={page + 1 === pages} onClick={() => setPage(page + 1)}>
            下一页
          </button>
        </div>
      )}
    </div>
  );
}

function PrivateEvidence({ view }: { view: PrivateView }) {
  const [allOpen, setAllOpen] = useState(false);
  const answers = new Map(view.answers.map((a) => [a.pairId, a]));
  const sources = new Map(view.taskPack.cases.map((c, i) => [c.caseId, { source: c.source, number: i + 1 }]));
  const all: EvidenceItem[] = [];
  return (
    <>
      {view.report.scenarios.map((s) => {
        const selected = new Set(s.decidingIds);
        const items = s.rows.map((row) => ({
          row,
          answer: answers.get(row.pairId),
          source: row.sourceGroupId,
          ...sources.get(row.caseId),
        }));
        all.push(...items);
        const deciding = items.filter(({ row }) => selected.has(row.pairId));
        const original = view.original.find((x) => x.scenario === s.scenario);
        return (
          <details key={s.scenario} className="rounded-lg border border-slate-700 p-3">
            <summary className="cursor-pointer font-semibold">
              {s.scenario} · 复判 {verdicts[s.verdict]} · 原判{" "}
              {original ? verdicts[original.verdict] : "未记录"}
            </summary>
            <div className="mt-3 space-y-2">
              <p>{s.reason}</p>
              <p className="text-sm text-slate-300">
                旧错例 {s.regressionPairs ?? 0} 对 · 候选通过 {s.regressionPassed ?? 0}、仍失败{" "}
                {s.regressionFailed ?? 0}、待核{" "}
                {Math.max(0, (s.regressionPairs ?? 0) - (s.regressionPassed ?? 0) - (s.regressionFailed ?? 0))}{" "}
                对
                <br />
                新留出双方作答 {s.newHoldoutAnswered ?? 0}/{s.newHoldoutPairs ?? 0} 对 · 纳入计分的独立来源{" "}
                {s.sources} 个
              </p>
              {s.gaps.map((g) => (
                <p key={g} className="text-sm text-amber-200">
                  {g}
                </p>
              ))}
              <h3 className="font-medium">
                {deciding.length
                  ? "影响判定的样本（" + deciding.length + " 对）"
                  : items.length
                    ? "本场景暂无决定行，可核对下列答卷"
                    : "该场景暂无答卷"}
              </h3>
              <EvidenceList items={deciding.length ? deciding : items} />
            </div>
          </details>
        );
      })}
      <details onToggle={(e) => setAllOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer text-cyan-200">
          核对原始题目、规则与两侧回答（{all.length} 对）
        </summary>
        {allOpen && (
          <div className="mt-2">
            <EvidenceList items={all} />
          </div>
        )}
      </details>
    </>
  );
}
export function UpgradeImport() {
  const [archives, setArchives] = useState<string[]>([]),
    [labels, setLabels] = useState<Record<string, string>>({}),
    [view, setView] = useState<View | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    void load(api, { signal: c.signal })
      .then((v) => {
        setArchives((prev) => [...new Set<string>([...prev, ...v.archives])]);
        setLabels((prev) => ({ ...v.labels, ...prev }));
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(errorText(e));
      });
    return () => c.abort();
  }, []);
  async function inspect(file?: File, id?: string) {
    setError("");
    setView(null);
    setBusy(true);
    try {
      if (file && file.size > 16 * 1024 * 1024) throw new Error("文件超过 16 MiB。");
      const result: View = file
        ? await load(api + "?action=import", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: file,
          })
        : await load(api + "?archive=" + id);
      setView(result);
      setArchives((prev) => [...new Set([result.sha256, ...prev])]);
      if (result.archiveLabel) setLabels((prev) => ({ ...prev, [result.sha256]: result.archiveLabel }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="min-h-screen bg-slate-950 p-6 text-slate-100">
      <div className="mx-auto max-w-4xl space-y-4">
        <Link className={link} href="/benchmarks/upgrade">
          ← 比较一次升级
        </Link>
        <h1 className="text-2xl font-semibold">恢复评测归档</h1>
        <section className={panel}>
          <label>
            导入本地 JSON（最多 16 MiB）{" "}
            <input
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (file) void inspect(file);
              }}
            />
          </label>
          {archives.length > 0 && (
            <label className="block">
              本地已导入的归档{" "}
              <select
                className={field}
                value={view?.sha256 ?? ""}
                disabled={busy}
                onChange={(e) => e.target.value && void inspect(undefined, e.target.value)}
              >
                <option value="">选择归档</option>
                {archives.map((id) => (
                  <option value={id} key={id}>
                    {labels[id] && labels[id] + " · "}
                    {id.slice(0, 12)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {busy && <p role="status">正在校验并读取…</p>}
          {error && <p role="alert">{error}</p>}
        </section>
        {view && (
          <section className={panel}>
            <h2 className="font-semibold">{names[view.kind]}</h2>
            {view.kind === "private" ? (
              <>
                <p>
                  {view.label} · 规则复判 {view.rescored} 份原答 · 待复核 {view.unavailable} 份 · 新增推理 0 次
                </p>
                <p>
                  请求窗口 {view.settings.contextWindow} · 输出上限 {view.settings.maxTokens} · 抽样种子{" "}
                  {view.seed}
                </p>
                <PrivateEvidence view={view} />
                <p className="text-sm text-slate-300">
                  原题单 · 旧错例 {view.taskPack.cases.filter(c => c.previousRun.regressionId).length} 道，
                  当时留出 {view.taskPack.cases.filter(c => c.previousRun.holdout).length} 道。
                  本页保留原分组。换候选时这些材料都算已见，需另补新来源。
                </p>
                <JsonDownload
                  source={JSON.stringify(view.taskPack, null, 2)}
                  name="复跑题包"
                  label="下载本次题单以重新运行"
                />
              </>
            ) : view.kind === "receipt" ? (
              <>
                <p>
                  导入方提供的设备记录 · {view.data.rows.length} 条 · {view.data.rounds} 轮 · 设备自述{" "}
                  {view.data.deviceClass}
                </p>
                <p>已核对双侧、轮次和文件完整性。复判具体答案需要私有复跑包或在本机重新推理。</p>
                <details>
                  <summary>查看逐项结果和配置指纹</summary>
                  <pre className="max-h-96 overflow-auto text-xs">{JSON.stringify(view.data, null, 2)}</pre>
                </details>
              </>
            ) : (
              <>
                <p>摘要不含原题和回答。独立复判需要原答及规则。</p>
                {view.data.scenarios.map((s) => (
                  <div className="space-y-2" key={s.number}>
                    <p>
                    场景 {s.number} · {verdicts[s.verdict]} · {s.scored}/{s.pairs} 对计分 · {s.sources}{" "}
                    个独立来源</p>
                    {s.accounting ? <UpgradeCallSummary accounting={s.accounting} /> :
                      <p className="text-sm text-slate-400">旧摘要未记录逐侧计数与等待时间。</p>}
                  </div>
                ))}
              </>
            )}
          </section>
        )}
        <p>
          <a className={link} download href="/benchmark-packs/chinese-device-comparison.json">
            下载自管端点验收题包
          </a>{" "}
          ·{" "}
          <a className={link} href="/benchmark-packs/large-model-guide.md">
            大模型与量化对照说明
          </a>
        </p>
      </div>
    </main>
  );
}
