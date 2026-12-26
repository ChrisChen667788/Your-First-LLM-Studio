"use client";
import { CalibrationResult, LanguageResult } from "./LanguageReview";
import Link from "next/link";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import { useLocale } from "@/components/layout/LocaleProvider";
import { UpgradeScoreBreakdown } from "./UpgradeScoreBreakdown";
import { UpgradeCallSummary } from "./UpgradeCallSummary";
import { optionLetter } from "@/lib/agent/benchmark-choice";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { useEffect, useRef, useState } from "react";
import { envelopeSchema, type PackageKind } from "./upgrade-portable-schema";
import type { portableView } from "./upgrade-portable-store";

type View = ReturnType<typeof portableView>;
const api = "/api/benchmarks/upgrade/portable";
const panel = "space-y-3 rounded-xl border border-white/15 bg-slate-900 p-4 text-slate-100";
const field = "rounded border border-white/20 bg-slate-950 p-2";
const button = "rounded border border-cyan-500/40 px-3 py-2 text-cyan-100 disabled:opacity-40";
const link = "text-cyan-200 underline";
const namesEn = {summary:"Summary",private:"Private archive",receipt:"Redacted results"};
const names = { summary: "可分享摘要", receipt: "脱敏逐项记录", private: "私有复跑包" };
const verdicts = {
  retain: "保留当前",
  replace: "采用候选",
  "both-fail": "双方均未满足",
  insufficient: "证据不足",
};
const errorText = (e: unknown) => (e instanceof Error ? e.message : "读取失败");
async function load(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...init, redirect:"error" });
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
  const english=!useLocale().locale.startsWith("zh");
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
      <h2 className="text-lg font-semibold">{english?"Export comparison":"导出本次比较"}</h2>
      <p className="text-sm text-slate-300">{english?"Preview first. Downloads stay in your browser’s download folder. Nothing is shared automatically.":"先预览，再保存到浏览器下载目录。不会自动分享。"}
      {english&&(kind==="private"?" Private files contain selected tasks, original answers, grading rules, settings and notes.":kind==="receipt"?" Per-task scores, timings, settings and fingerprints. No prompts or original answers.":" Only scenario numbers, decisions, counts and waiting times. No prompts or original answers.")}</p>
      <p>
        {english?(revisionId?"Exporting the selected saved decision.":"Uses the original criteria and current votes. Save a revision first if you changed the weights."):revisionId
          ? "使用当前选择的已保存判定版本。"
          : "按原评分规则和当前投票导出。修改权重后，请先保存新版本。"}
      </p>
      <label>
        {english?"Contents":"导出内容"}{" "}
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
              {english?namesEn[k]:names[k]}
            </option>
          ))}
        </select>
      </label>
      {!english && kind === "summary" && <p>仅含编号场景、判定、计数和请求等待汇总。题目、回答、评语、模型名称和端点均已省略。</p>}
      {kind === "receipt" && (
        <>
          <p>
            {english?"Anyone with the same material can compare fingerprints.":"用例与制品使用指纹。逐行记录有效配置、设备类别、规则版本、结果和错误类别。持有相同材料的人可以对照指纹。"}
          </p>
          <label>
            {english?"Device (self-reported)":"运行设备（本人声明）"}{" "}
            <select
              className={field}
              value={device}
              onChange={(e) => {
                reset();
                setDevice(e.target.value);
              }}
            >
              {Object.entries({
                unknown: english?"Unknown":"未知",
                "apple-silicon": "Apple Silicon",
                "discrete-gpu": english?"Discrete GPU":"独立 GPU",
                cpu: "CPU",
                other: english?"Other":"其他",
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
          {english?"Include original tasks, answers, grading rules, settings and notes for private offline review.":"包含本次选中材料、原答、规则、配置与评语，供本人离线复判"}
        </label>
      )}
      <button
        className={button}
        disabled={busy || (kind === "private" && !include)}
        onClick={() => void prepare()}
      >
        {english?(busy?"Preparing…":"Preview export"):busy ? "正在生成…" : "预览导出文件"}
      </button>
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <p>
            {english?"JSON preview":"JSON 预览"} · {(new Blob([preview]).size / 1024).toFixed(1)} KiB
            {preview.length > 6000 ? (english?" · First 6,000 characters":" · 显示前 6,000 字符") : ""}
          </p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-slate-950 p-2 text-xs">
            {preview.slice(0, 6000)}
          </pre>
          <JsonDownload source={preview} name={"Local-LLM-Lab-" + kind} label={english?"Download "+namesEn[kind]:"下载" + names[kind]} />
        </>
      )}
      <p>
        <Link href="/benchmarks/upgrade/portable" className={link}>
          {english?"Open an exported file":"打开已导出的文件"}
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
  if (answer?.choice) {
    const label=(value?:string)=>value===undefined?"未作答":optionLetter(value)||"格式不符";
    return "单选 · 当前 "+label(answer.baseline)+" / 候选 "+label(answer.candidate)+" · 参考 "+answer.choice.answer;
  }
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
  const en = !useLocale().locale.startsWith("zh");
  const review = answer?.review;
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
          {review?.evidence && <aside className="space-y-1 break-words">
            <p>{en ? "Review language" : "评审语言"} · <bdi>{review.evidence.reviewerLanguage}</bdi></p>
            {review.evidence.quote && <blockquote dir="auto">{review.evidence.quote}</blockquote>}
            {review.evidence.unavailable && <p dir="auto">{review.evidence.unavailable}</p>}
            {review.binding && <>
              <p>{en ? "Recorded judge and prompt" : "手录裁判和提示"} · <bdi>{review.binding.modelRevision}</bdi> · <bdi>{review.binding.promptVersion}</bdi> · {review.judge}</p>
              <p className="break-all">SHA-256 {review.binding.digest}</p>
            </>}
          </aside>}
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
                {(answer?.choice || answer?.rule) ? JSON.stringify(answer.choice ?? answer.rule, null, 2) : "本人偏好评审"}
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
  const { locale } = useLocale();
  const [allOpen, setAllOpen] = useState(false);
  const answers = new Map(view.answers.map((a) => [a.pairId, a]));
  const sources = new Map(view.taskPack.cases.map((c, i) => [c.caseId, { source: c.source, number: i + 1 }]));
  const all: EvidenceItem[] = [];
  return (
    <>
      <CalibrationResult data={view.calibration} en={!locale.startsWith("zh")} />
      {view.report.scenarios.map((s, index) => {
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
              <LanguageResult value={s.languageResults} en={!locale.startsWith("zh")} />
              <UpgradeScoreBreakdown value={s.breakdown} en={!locale.startsWith("zh")} />
              <UpgradeCallSummary accounting={view.accounting[index]} />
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
  const { locale } = useLocale();
  const t=(zh:string,en:string)=>locale.startsWith("zh")?zh:en;
  const [choice,setChoice]=useState<{file:File;kind:PackageKind;digest:string}|null>(null);
  const reading=useRef(0);
  async function choose(file?:File) {
    const key=++reading.current;
    setChoice(null);setView(null);setError("");
    if(!file)return;
    try {
      if(file.size>16*1024*1024)throw Error();
      const header=envelopeSchema.parse(JSON.parse(await file.text()));
      if(reading.current===key)setChoice({file,kind:header.kind,digest:header.sha256});
    }catch{
      if(reading.current===key)setError(t("请选择 16 MiB 内的比较归档。","Choose a comparison archive up to 16 MiB."));
    }
  }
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
  async function inspect(file?: File, id?: string, readOnly=false) {
    reading.current++;
    if(id)setChoice(null);
    setError("");
    setView(null);
    setBusy(true);
    try {
      if (file && file.size > 16 * 1024 * 1024) throw new Error("文件超过 16 MiB。");
      const result: View = file
        ? await load(api + (readOnly?"?action=inspect":"?action=import"), {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: file,
          })
        : await load(api + "?archive=" + id);
      setView(result);
      if(readOnly)return;
      setChoice(null);
      setArchives((prev) => [...new Set([result.sha256, ...prev])]);
      if (result.archiveLabel) setLabels((prev) => ({ ...prev, [result.sha256]: result.archiveLabel }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="workbench p-4 sm:p-6">
      <div className="mx-auto max-w-4xl space-y-4">
        <Link className={link} href="/benchmarks/upgrade">
          ← {t("换模评测","Compare models")}
        </Link>
        <h1 className="text-2xl font-semibold">{t("恢复评测归档","Restore archive")}</h1>
        <section className={panel}>
          <LocalFilePicker label={t("导入本地 JSON","Choose archive JSON")} hint="≤ 16 MiB" disabled={busy} onFiles={files=>void choose(files[0])} />
          <p className="text-sm text-slate-400">{t("选文件时仅在浏览器读取。确认后将文件交给当前工作台校验，不调用模型。","Files stay in the browser until confirmed. The studio checks the file without model calls.")}</p>
          {choice&&<section className="space-y-2 break-words" data-archive-confirm>
            <p>{choice.kind==="private"?t("私有包可能含原题、回答、规则、设置和评语。","Private archive may include original tasks, answers, rules, settings and notes."):choice.kind==="receipt"?t("逐项记录含配置指纹和成绩。","Per-task records include fingerprints and results."):t("摘要含判定、计数与用时。","Summary includes decisions, counts and timings.")}
            {t("文件类型尚未核实，整个文件会发送至"," Type not yet verified. The entire file will be sent to ")} <bdi dir="ltr" className="break-all">{window.location.origin}</bdi></p>
            <p className="break-all text-xs">{choice.digest} · {(choice.file.size/1024).toFixed(1)} KiB</p>
            <div className="flex flex-wrap gap-2">
              <button className={button} disabled={busy} onClick={()=>void inspect(choice.file,undefined,true)}>{t("仅查看，不保存","View without saving")}</button>
              <button className={button} disabled={busy} onClick={()=>void inspect(choice.file)}>{t("导入并保存到工作台","Save to studio")}</button>
              <button className={button} disabled={busy} onClick={()=>void choose()}>{t("取消","Cancel")}</button>
            </div>
          </section>}
          {archives.length > 0 && (
            <label className="block">
              {t("本地已导入的归档","Saved archives")}{" "}
              <select
                className={field}
                value={view?.sha256 ?? ""}
                disabled={busy}
                onChange={(e) => e.target.value && void inspect(undefined, e.target.value)}
              >
                <option value="">{t("选择归档","Choose archive")}</option>
                {archives.map((id) => (
                  <option value={id} key={id}>
                    {labels[id] && labels[id] + " · "}
                    {id.slice(0, 12)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {busy && <p role="status">{t("正在校验并读取…","Verifying archive…")}</p>}
          {error && <p role="alert">{error}</p>}
        </section>
        {view && (
          <section className={panel}>
            <h2 className="font-semibold">{t(names[view.kind],namesEn[view.kind])}</h2>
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
                {view.accounting ? <UpgradeCallSummary accounting={view.accounting} /> :
                  <p>旧记录缺少请求或评分明细，累计请求数与等待时间未知。</p>}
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
                    <UpgradeScoreBreakdown value={s.breakdown} en={!locale.startsWith("zh")} />
                    {s.accounting ? <UpgradeCallSummary accounting={s.accounting} /> :
                      <p className="text-sm text-slate-400">旧摘要缺少逐侧计数与等待时间，合计未知。</p>}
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
