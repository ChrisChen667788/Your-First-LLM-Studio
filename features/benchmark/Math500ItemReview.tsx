"use client";

import { useEffect, useState } from "react";
import type { Math500ItemReview as Review } from "./math500-item-review";

type Item = Review["items"][number];
type Detail = NonNullable<Review["detail"]>;
type Language = { en: boolean };
const issues = {
  truncated: ["输出截断", "Truncated"], identity: ["实返型号不符","Model mismatch"], budget: ["输出预算不同","Output limit mismatch"],
  missing: ["缺题", "Missing ID"], duplicate: ["重复题号", "Duplicate ID"],
  foreign: ["题包外", "Outside dataset"], runtime: ["失败或缺答", "Failed or missing answer"],
  scorer: ["评分异常", "Scorer mismatch"], question: ["题面变化", "Changed prompt"],
  gold: ["参考答案变化", "Changed gold"], unknown: ["待核实", "Unverified"],
} as const;
const changes = {
  regression: ["退步", "Regressed"], improvement: ["改对", "Improved"],
  "both-pass": ["都答对", "Both passed"], "both-fail": ["都答错", "Both failed"],
  unpaired: ["不可比", "Unpaired"], baseline: ["已核对", "Verified"],
} as const;
const configLabels = {
  model: ["目标模型", "Target"], requestedContext: ["请求上下文", "Requested context"],
  requestedThinking: ["请求模式", "Requested mode"], actualModel: ["实测模型", "Observed model"],
  quantization: ["量化", "Quantization"], revision: ["模型修订", "Artifact revision"],
  context: ["生效上下文", "Effective context"], thinking: ["思考模式", "Thinking"],
  adapter: ["适配器摘要", "Adapter digest"],
} as const;

function Answer({ entries, side, en }: { entries: Detail["left"]; side: string } & Language) {
  const unknown = en ? "Unknown" : "未记录";
  return <div className="min-w-0 space-y-2 rounded-xl border border-white/10 bg-slate-950/60 p-3">
    <h4 className="font-semibold text-slate-100">{side}</h4>
    {!entries.length && <p className="text-amber-200">{en ? "No matching entry" : "没有这道题的记录"}</p>}
    {entries.map((entry, index) => <div key={index} className="space-y-2 border-t border-white/10 pt-2 [overflow-wrap:anywhere]">
      <p className="text-slate-300">
        {entry.passed === null || entry.status !== "scored" ? entry.status : entry.passed ? (en ? "Passed" : "答对") : (en ? "Failed" : "答错")}
        {" · "}{entry.score ?? "—"} {en ? "pts" : "分"} · {entry.latencyMs} ms
      </p>
      <p>{en ? "Recorded gold" : "原参考答案"}　{entry.gold ?? unknown}</p>
      {entry.text && entry.excerpt && <p className="text-amber-200">{en ? "Excerpt only" : "仅保留部分原答"}</p>}
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-black/40 p-3 text-xs text-white">{entry.text || (en ? "No answer saved" : "无原答")}</pre>
      <p>{en ? "Scorer" : "评分规则"}　{entry.evaluator ?? unknown}</p>
      <p>{en ? "Observed" : "实测模型与量化"}　{entry.model || unknown} · {entry.quantization || unknown}</p>
      <p>{en?"Stop reason":"结束原因"}　{entry.finish??unknown} · {en?"Input tokens":"实际输入"} {entry.inputTokens??unknown}</p>
      <p>{en?"Output limit (requested → measured)":"输出上限（请求 → 实返）"}　{entry.budget??unknown} → {entry.effectiveBudget??unknown}</p>
      <p>{en?"Template":"模板摘要"}　{entry.template??unknown}</p>
      <p>{en?"Artifact reference":"制品引用摘要"}　{entry.revision??unknown}</p>
      {entry.prompt && <details><summary className="cursor-pointer text-cyan-200">{en ? "Frozen prompt" : "展开运行时题面"}</summary>
        <p className="mt-2 whitespace-pre-wrap">{entry.prompt}</p></details>}
    </div>)}
  </div>;
}

function ReadItem({ review, item, en }: { review: Review; item: Item } & Language) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      view: "review", baselineRunId: review.baseline.runId, itemId: item.id, digest: review.digest,
    });
    if (review.candidate) query.set("candidateRunId", review.candidate.runId);
    void fetch("/api/benchmarks/decision-intelligence?" + query, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw Error();
        const value = await response.json() as Detail;
        if (value.id !== item.id) throw Error();
        if (!controller.signal.aborted) setDetail(value);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [review, item.id]);

  if (failed) return <p role="alert" className="p-3 text-amber-200">{en ? "Unavailable or changed. Refresh the comparison." : "记录已更新或读取失败，请刷新对照。"}</p>;
  if (!detail) return <p role="status" className="p-3">{en ? "Reading…" : "读取中…"}</p>;
  return <div className="space-y-3 pb-3 leading-5 [overflow-wrap:anywhere]">
    <p className="whitespace-pre-wrap text-slate-100">{en ? "Current snapshot" : "当前题包"}　{detail.problem ?? "—"}</p>
    <p>{en ? "Current reference" : "当前参考答案"}　{detail.answer ?? "—"}</p>
    <div className={"grid gap-2 " + (review.candidate ? "md:grid-cols-2" : "")}>
      <Answer en={en} entries={detail.left} side={en ? "Baseline" : "基准原答"} />
      {review.candidate && <Answer en={en} entries={detail.right} side={en ? "Candidate" : "候选原答"} />}
    </div>
  </div>;
}

const pageSize = 10;
export function Math500ItemReview({ review, en }: { review: Review } & Language) {
  const [filter, setFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string>();
  const lang = en ? 1 : 0;
  const { baseline, candidate, items } = review;
  function reset() { setPage(0); setOpen(undefined); }
  const tabs = [
    { id: "all", text: en ? "All" : "全部", match: () => true },
    { id: "verified", text: candidate ? (en ? "Comparable" : "可比") : (en ? "Verified" : "已核对"), match: (i: Item) => !i.issues.length },
    ...(candidate ? (["regression", "improvement", "both-fail", "both-pass"] as const).map(id =>
      ({ id, text: changes[id][lang], match: (i: Item) => i.change === id })) : []),
    { id: "runtime-config", text: en ? "Incomplete runtime data" : "运行配置不全",
      match: (i: Item) => i.left.unknownRuntime || !!i.right?.unknownRuntime },
    ...(Object.keys(issues) as Item["issues"]).map(id =>
      ({ id, text: issues[id][lang], match: (i: Item) => i.issues.includes(id) })),
  ];
  const active = tabs.find(t => t.id === filter) ?? tabs[0];
  const needle = search.trim().toLowerCase();
  const matches = items.filter(i => active.match(i) && (i.id + " " + (i.subject ?? "")).toLowerCase().includes(needle));
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const keys = Object.keys(configLabels) as (keyof typeof configLabels)[];
  return <section aria-label={en ? "Item review" : "逐题复核"} className="mt-4 space-y-3 rounded-xl border border-cyan-300/20 bg-cyan-300/[0.03] p-4 text-xs text-slate-300">
    <details>
      <summary className="cursor-pointer font-semibold text-cyan-100">
        {en ? "Check run settings" : "核对运行配置"} · {baseline.model}{candidate && " → " + candidate.model}
      </summary>
      <div className="mt-3 space-y-2">
        {keys.map(k => <div key={k} className="grid grid-cols-3 gap-2 [overflow-wrap:anywhere]">
          <span>{configLabels[k][lang]}</span>
          <span>{baseline[k] ?? "—"}</span>
          {candidate && <span className={baseline[k] !== candidate[k] ? "text-amber-200" : ""}>{candidate[k] ?? "—"}</span>}
        </div>)}
        <p>{en ? "Dashes mean unavailable. A difference alone does not identify its cause." : "横线表示未记录。多项配置同时变化时，无法单独归因。"}</p>
      </div>
    </details>
    <div className="flex flex-wrap gap-1.5">
      {tabs.map(tab => {
        const count = items.filter(tab.match).length;
        if (!count && tab.id !== "verified") return null;
        return <button key={tab.id} type="button" aria-pressed={filter === tab.id}
          className="rounded-lg border border-white/10 px-2.5 py-2 hover:bg-white/10 aria-pressed:bg-cyan-200 aria-pressed:text-slate-950"
          onClick={() => { setFilter(tab.id); reset(); }}>{tab.text} {count}</button>;
      })}
    </div>
    {items.some(i => i.left.unknownRuntime || i.right?.unknownRuntime) && <p className="leading-5 text-slate-400">
      {en ? "Runtime details are incomplete. Item scores alone cannot establish which model setting caused a change." :
        "部分回执缺少模型修订、量化或生效参数。可以核对题目得分，不能单独归因到某项配置。"}
    </p>}
    {items.some(i => i.issues.length) && <p className="leading-5 text-amber-200">
      {en ? "Issues can overlap. An unverified prompt, scoring rule or missing answer prevents promotion." :
        "同一题可能有多项异常。未冻结题面或评分器、缺答等情况只供复核，不能自动晋级。"}
    </p>}
    <div className="flex flex-wrap items-center justify-between gap-2">
      <input type="search" value={search} onChange={e => { setSearch(e.target.value); reset(); }}
        aria-label={en ? "Find item" : "查找题号或学科"} placeholder={en ? "Item ID or subject" : "查找题号或学科"}
        className="min-w-0 flex-1 rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-base text-white sm:max-w-xs sm:text-sm" />
      <div className="flex items-center gap-3">
        <button type="button" className="p-1 text-cyan-100 disabled:opacity-40" disabled={!page} onClick={() => { setPage(page - 1); setOpen(undefined); }}>{en ? "Previous" : "上一页"}</button>
        <span aria-live="polite">{page + 1} / {pages} · {matches.length} {en ? "items" : "题"}</span>
        <button type="button" className="p-1 text-cyan-100 disabled:opacity-40" disabled={page + 1 >= pages} onClick={() => { setPage(page + 1); setOpen(undefined); }}>{en ? "Next" : "下一页"}</button>
      </div>
    </div>
    {!matches.length && <p>{en ? "No matches. Try a different filter." : "没有匹配的题目，请更换筛选条件。"}</p>}
    <div className="divide-y divide-white/10">
      {matches.slice(page * pageSize, (page + 1) * pageSize).map(item => <div key={item.id}>
        <button type="button" aria-expanded={open === item.id} className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left hover:text-white"
          onClick={() => setOpen(open === item.id ? undefined : item.id)}>
          <span className="min-w-0 break-all">{open === item.id ? "▾ " : "▸ "}{item.id} · {item.subject}</span>
          <span className={item.change === "improvement" ? "text-emerald-200" : item.change === "regression" ? "text-rose-200" :
            item.issues.length ? "text-amber-200" : "text-slate-400"}>
            {item.issues.length ? item.issues.map(i => issues[i][lang]).join(" · ") : changes[item.change][lang]}
          </span>
        </button>
        {open === item.id && <ReadItem review={review} item={item} en={en} />}
      </div>)}
    </div>
  </section>;
}
