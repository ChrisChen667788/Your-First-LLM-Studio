"use client";

import React, { useMemo, useState } from "react";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import { changes, faults, outcomes, wrappers } from "./contract-labels";
import {
  contractDownload, contractTasks, countContract, filterContract, replayContract, views,
  type ContractView, type Origin, type ContractRowSide,
} from "./answer-contract";
import { policies, type WrapperPolicy } from "./contract-json";
import { readContract } from "./contract-schema";
import { sides } from "./upgrade-accounting";
import styles from "./AnswerContract.module.css";

type Props = {
  items: Parameters<typeof contractTasks>[0];
  input: Parameters<typeof contractTasks>[1];
  locale: AppLocale;
  inspect: (id: string) => void;
};
type Fault = NonNullable<ContractRowSide["reason"]>;

function Path({ path }: { path?: string }) {
  if (!path) return null;
  // Keep user keys visually isolated from the diagnostic and its direction.
  return <bdi dir="ltr" className={styles.path}>{JSON.stringify(path).slice(1, -1)
    .replace(/[\u202a-\u202e\u2066-\u2069]/g, x => "\\u" + x.charCodeAt(0).toString(16))}</bdi>;
}

export default function AnswerContract({ items, input, locale, inspect }: Props) {
  const t = interfaceText(locale);
  const [policy, setPolicy] = useState<WrapperPolicy>("strict");
  const [showPaths, setPaths] = useState(false);
  const [draft, setDraft] = useState<string>();
  const [view, setView] = useState<ContractView>("all");
  const [origin, setOrigin] = useState<Origin>("all");
  const [reason, setReason] = useState("");
  const [page, setPage] = useState(1);
  const [failed, setFailed] = useState(false);
  const tasks = useMemo(() => contractTasks(items, input), [items, input]);
  const custom = useMemo(() => draft === undefined ? undefined : readContract(draft), [draft]);
  const rows = useMemo(() => custom?.issue ? [] : replayContract(tasks, policy, custom?.schema), [tasks, policy, custom]);
  const stats = useMemo(() => countContract(rows), [rows]);
  const matches = useMemo(() => filterContract(rows, view, origin, reason), [rows, view, origin, reason]);
  const pages = Math.max(1, Math.ceil(matches.length / 5));
  const current = Math.min(page, pages);
  const available = (Object.keys(faults) as Fault[]).filter(f => stats.baseline.reasons[f] || stats.candidate.reasons[f]);
  const baseline = t("当前", "Baseline", "目前", "현재", "現行");
  const candidate = t("候选", "Candidate", "候選", "후보", "候補");
  const accepted = t("可接收", "Accepted", "可接收", "수용", "受理");
  function reset() {
    setPage(1);
    setView("all");
    setOrigin("all");
    setReason("");
    setFailed(false);
  }
  function save() {
    setFailed(false);
    try {
      const blob = new Blob([contractDownload(rows, policy, !!custom)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      try {
        const link = document.createElement("a");
        link.download = "json-contract-counts.json";
        link.href = url;
        link.click();
      } finally { window.setTimeout(() => URL.revokeObjectURL(url), 15000); }
    } catch { setFailed(true); }
  }
  const template = tasks.find(task => task.schema);
  const sideText = (r: ContractRowSide) => r.reason ? t(...faults[r.reason])
    : r.grade === "pass" ? t("可接收，原判通过", "Accepted, original grade passed", "可接收，原判通過", "수용, 원래 채점 통과", "受理、元の採点は合格")
      : t(...outcomes[r.grade === "wrong" ? "wrong" : "unchecked"]);
  return <div className={styles.body}>
    <p>{t("本机回放本场景全部 JSON 题次。默认检查每题的字段和类型。接收格式与原判分开，原成绩不变。",
      "Replay every JSON task round in this scenario locally. Each task uses its own keys and types by default. Format checks leave grades unchanged.",
      "在本機重播本情境全部 JSON 題次。預設檢查各題欄位及類型。接收格式與原判分開，原成績不變。",
      "이 시나리오의 모든 JSON 응답을 로컬에서 다시 검사합니다. 기본값은 문제별 키와 형식입니다. 원래 점수는 바뀌지 않습니다.",
      "このシナリオの JSON 回答を全回ローカルで再検査します。初期設定は各課題のキーと型です。元の採点は変わりません。")}</p>
    <div className={styles.options}>
      <label>{t("接收方式", "Input policy", "接收方式", "입력 정책", "受理条件")}
        <select data-contract-policy value={policy} onChange={e => { setPolicy(e.target.value as WrapperPolicy); reset(); }}>
          {policies.map(p => <option value={p} key={p}>{t(...wrappers[p])}</option>)}
        </select>
      </label>
      <label className={styles.toggle}><input type="checkbox" checked={showPaths}
        onChange={e => setPaths(e.target.checked)} />
        {t("显示字段路径与规则", "Show field paths and rules", "顯示欄位路徑與規則", "필드 경로 및 규칙 표시", "項目パスとルールを表示")}</label>
    </div>
    {showPaths && <div className={styles.editor}>
      <div className={styles.flex}>
        <label className={styles.toggle}><input type="checkbox" data-contract-template checked={!!custom}
          disabled={!template}
          onChange={e => { setDraft(e.target.checked ? JSON.stringify(template?.schema, null, 2) : undefined); reset(); }} />
          {t("自定义统一规则", "Use one custom schema", "自訂統一規則", "공통 스키마 지정", "共通ルールを編集")}</label>
        {custom && <button type="button" className="analysis-action"
          onClick={() => { setDraft(JSON.stringify(template?.schema, null, 2)); reset(); }}>
          {t("恢复样例", "Restore example", "還原範例", "예시 복원", "例に戻す")} #{template?.number}
        </button>}
      </div>
      {custom && <>
        <label>{t("接收规则（应用到全部 JSON 题次）", "Schema for every JSON task round", "接收規則（套用至所有 JSON 題次）", "모든 JSON 응답에 적용할 스키마", "全 JSON 回答に適用するスキーマ")}
          <textarea spellCheck={false} dir="ltr" value={draft} rows={7} aria-invalid={!!custom.issue}
            onChange={e => { setDraft(e.target.value); reset(); }} />
        </label>
        <details>
          <summary>{t("支持哪些约束？", "Supported constraints", "支援哪些限制？", "지원되는 제약 조건", "対応する制約")}</summary>
          <p>{t("从样例字段开始修改。每层指定类型，必填字段须先声明。超限或不支持的规则会暂停检查。",
            "Edit the example. Specify each type and declare all required keys. Unsupported or oversized rules pause replay.",
            "從範例欄位開始修改。每層指定類型，必填欄位須先宣告。不支援或超限時暫停。",
            "예시를 수정하세요. 형식과 필수 키를 먼저 선언합니다. 미지원 규칙이나 한도 초과 시 검사를 중지합니다.",
            "例を編集します。型を指定し、必須キーを宣言します。制限外または未対応のルールでは検査を停止します。")}</p>
          <code>type · properties · required · additionalProperties (boolean) · items · minItems · maxItems · uniqueItems · minimum · maximum · enum · minLength · maxLength · format (date)</code>
        </details>
      </>}
    </div>}
    {custom && !showPaths && <span className="analysis-badge" data-tone="warn">
      {t("使用自定义规则", "Custom schema active", "使用自訂規則", "사용자 스키마 적용", "共通ルールを適用中")}
    </span>}
    {custom?.issue ? <p role="alert" className={styles.error}>
      {t(...faults[custom.issue.code])} {showPaths && <Path path={custom.issue.path} />}
      {" · "}{t("请修正规则或恢复样例", "Fix the schema or restore the example", "請修正規則或還原範例", "규칙을 수정하거나 예시를 복원하세요", "ルールを修正するか例を復元してください")}
    </p> : <>
      <div className={styles.cards} data-contract-results>
        {sides.map(side => {
          const v = stats[side];
          return <div key={side} className={styles.card}>
            <div className={styles.flex}><strong>{side === "baseline" ? baseline : candidate}</strong>
              <span>{accepted} <b>{v.accepted} / {stats.planned}</b></span></div>
            <div>{t("已查", "Checked", "已查", "검사", "検査済み")} {v.checked}
              {" · "}{t("接收且原判通过", "Accepted and passed", "接收且原判通過", "수용 및 통과", "受理かつ合格")} {v.correct}
            </div>
            {policy !== "strict" && <div>{t(...outcomes.recovered)} {v.recovered}</div>}
          </div>;
        })}
      </div>
      <div className={styles.flex}>
        {(["gain", "loss", "critical", "unknown"] as const).map(k => <span key={k} className="analysis-badge"
          data-tone={k === "critical" && stats.criticalLoss ? "bad" : undefined}>
          {t(...outcomes[k])} {k === "critical" ? stats.criticalLoss : k === "unknown" ? stats.unverified : stats[k]}
        </span>)}
      </div>
      <div className={styles.filters}>
        <label>{t("查看", "Outcome", "檢視", "결과", "結果")}
          <select data-contract-view value={view} onChange={e => { setView(e.target.value as ContractView); setPage(1); }}>
            {views.map(v => <option key={v} value={v}>{t(...outcomes[v])}</option>)}
          </select>
        </label>
        <label>{t("来源", "Source", "來源", "출처", "出典")}
          <select data-contract-origin value={origin} onChange={e => { setOrigin(e.target.value as Origin); setPage(1); }}>
            <option value="all">{t("全部", "All", "全部", "전체", "すべて")}</option>
            <option value="retests">{t("旧错", "Retests", "舊錯", "이전 오답", "過去の誤答")}</option>
            <option value="other">{t("其他题目", "Other tasks", "其他題目", "기타 문제", "その他の課題")}</option>
          </select>
        </label>
        <label>{t("首个问题", "First issue", "首個問題", "첫 문제", "最初の問題")} · A / B
          <select data-contract-fault value={reason} onChange={e => { setReason(e.target.value); setPage(1); }}>
            <option value="">{t("不限", "Any", "不限", "모두", "指定なし")}</option>
            {available.map(f => <option value={f} key={f}>
              {t(...faults[f])} · {stats.baseline.reasons[f] ?? 0} / {stats.candidate.reasons[f] ?? 0}
            </option>)}
          </select>
        </label>
      </div>
      <div className={styles.flex}>
        <span role="status">{t("符合条件", "Matches", "符合條件", "검색 결과", "該当")} {matches.length} / {rows.length}</span>
        <button type="button" className="analysis-action" onClick={reset}>{t("清除筛选", "Reset filters", "清除篩選", "필터 초기화", "絞り込み解除")}</button>
        {pages > 1 && <>
          <button type="button" className="analysis-action" data-contract-prev disabled={current === 1} onClick={() => setPage(current - 1)}>
            {t("上一页", "Previous page", "上一頁", "이전 페이지", "前ページ")}</button>
          <span>{current} / {pages}</span>
          <button type="button" className="analysis-action" data-contract-next disabled={current === pages} onClick={() => setPage(current + 1)}>
            {t("下一页", "Next page", "下一頁", "다음 페이지", "次ページ")}</button>
        </>}
      </div>
      {matches.slice((current - 1) * 5, current * 5).map(row => <div key={row.id} className={styles.row} data-contract-row>
        <div className={styles.flex}>
          <button type="button" className="analysis-action" data-contract-jump onClick={() => inspect(row.id)}>
            {t("查看原答", "Open answers", "查看原答", "원본 답변 보기", "元の回答")} #{row.number}
            {" · "}{t("轮次", "Round", "輪次", "회차", "回")} {row.round}
          </button>
          <strong>{t(...outcomes[row.outcome as ContractView])}</strong>
          {row.critical && row.outcome === "loss" && <span className="analysis-badge" data-tone="bad">{t(...outcomes.critical)}</span>}
        </div>
        {sides.map((side, index) => <div key={side}>
          <b>{index === 0 ? "A" : "B"}</b> · {sideText(row[side])}
          {row[side].recovered && " · " + t(...outcomes.recovered)}
          {row.variable[side] && " · " + t(...outcomes.variable)}
          {showPaths && <Path path={row[side].path} />}
        </div>)}
        {!!row.changes?.total && <div className={styles.delta}>
          {t(...outcomes.drift)} · {row.changes.total}
          {row.changes.first.map((d, i) => <div key={i}>
            {t(...changes[d.kind])} · {d.before} → {d.after} {showPaths && <Path path={d.path} />}
          </div>)}
          {row.changes.total > row.changes.first.length && <span>+ {row.changes.total - row.changes.first.length}</span>}
        </div>}
      </div>)}
      <div className={styles.flex}>
        <button className="analysis-action" type="button" data-contract-download onClick={save}>
          {t("下载本场景全部计数", "Download all scenario counts", "下載本情境所有計數", "전체 시나리오 집계 다운로드", "全件の集計を保存")}
        </button>
        <span>{t("不含规则、编号与原答", "No rules, IDs or answers", "不含規則、編號與原答", "규칙, ID, 원본 답변 제외", "ルール、ID、元の回答を除外")}</span>
      </div>
      {failed && <p role="alert">{t("下载失败，请重试。", "Download failed. Try again.", "下載失敗，請重試。", "다운로드 실패. 다시 시도하세요.", "保存できませんでした。再試行してください。")}</p>}
    </>}
  </div>;
}
