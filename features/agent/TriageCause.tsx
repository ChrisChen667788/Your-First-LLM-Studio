"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { readLocal } from "@/features/benchmark/reconcile-read";
import type { CauseProps, CauseReview } from "./triage-types";
import { causeCopy } from "./triage-cause-text";
import { causeDemo, causeExample, queryExample } from "./triage-cause-demo";
import { explain, inspectCause, revisionQuote, type CauseEvidence, type CheckKey } from "./triage-cause";
import { readAttachment, type FileKind } from "./triage-cause-import";
import type { promptfooPage } from "./triage-cause-archive";
import { TriageCauseArchive } from "./TriageCauseArchive";
import { TriageCauseRun } from "./TriageCauseRun";

export function TriageCause(props: CauseProps) {
  const { sessionId, turnId, operationId, branch, step, demo } = props;
  return <CausePanel key={JSON.stringify([sessionId, turnId, operationId, branch, step, demo])} {...props} />;
}

function CausePanel(props: CauseProps) {
  const { locale, lines, accepted, demo, branch, symptom, compression, onReview } = props;
  const { t, checks, conditions, hypotheses, next, status, unknown } = causeCopy(locale);
  const [result, setResult] = useState<CauseReview["result"]>("unknown");
  const [unavailable, setUnavailable] = useState<CheckKey[]>([]);
  const [detailed, setDetailed] = useState(false);
  const [selected, setSelected] = useState<CauseEvidence>();
  const [page, setPage] = useState<ReturnType<typeof promptfooPage>>();
  const [preview, setPreview] = useState<ReturnType<typeof inspectCause>>();
  const [kind, setKind] = useState<FileKind>("run");
  const [message, setMessage] = useState("");
  const reading = useRef<AbortController | null>(null);
  const files = useRef<HTMLDetailsElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const quote = revisionQuote(lines, accepted);
  const sample = demo && branch === "main";
  const report = useMemo(() => inspectCause(sample ? causeDemo(locale, detailed) : selected, quote),
    [sample, locale, detailed, selected, quote]);
  const decision = useMemo(() => explain(report, { symptom, compression }, result, unavailable),
    [report, symptom, compression, result, unavailable]);
  const first = decision.missing[0];
  useEffect(() => onReview(decision.review), [onReview, decision.review]);
  useEffect(() => () => reading.current?.abort(), []);

  const kinds = {
    run: t("同轮材料包", "Turn evidence", "同輪資料包", "같은 턴의 자료", "同じターンの資料") + " · studio.triage.v1",
    query: checks.query + " · CSV / JSON / JSONL", promptfoo: "Promptfoo v3",
    request: checks.request, engine: checks.engine, response: checks.response,
  };
  const resultText = {
    unknown: t("业务结果待核，请勿重试。", "Outcome unknown. Do not retry.", "業務結果待核，請勿重試。",
      "결과 미확인. 재시도하지 마세요.", "結果は未確認です。再試行しないでください。"),
    confirmed: t("查询显示一条有效记录。", "The query shows one active record.", "查詢顯示一筆有效紀錄。",
      "유효한 기록 한 건을 확인했습니다.", "照会で有効な記録が1件見つかりました。"),
    conflict: t("记录有冲突或多条有效记录，请勿重试。", "Conflicting or multiple active records. Do not retry.",
      "紀錄有衝突或多筆有效紀錄，請勿重試。", "기록이 충돌하거나 여러 건입니다. 재시도하지 마세요.", "記録が矛盾または複数あります。再試行しないでください。"),
  };
  const host = {
    success: t("报告成功", "Reported success", "回報成功", "성공 보고", "成功報告"),
    failure: t("报告失败", "Reported failure", "回報失敗", "실패 보고", "失敗報告"),
    executing: t("执行中", "Running", "執行中", "실행 중", "実行中"),
    rejected: t("已拒绝", "Rejected", "已拒絕", "거부됨", "拒否済み"), unknown,
  };
  async function choose(file: File) {
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    setMessage("");
    try {
      const raw = await readLocal(file, controller.signal);
      if (controller.signal.aborted) return;
      const parsed = readAttachment(kind, raw, props, quote);
      if (parsed.kind === "run") setSelected(parsed.data);
      else if (parsed.kind === "query") setResult(parsed.result);
      else if (parsed.kind === "promptfoo") setPage(parsed.page);
      else setPreview(parsed.preview);
      setMessage(kinds[kind] + " · " + t("已读取", "Read locally", "已讀取", "읽음", "読み込み済み"));
    } catch {
      if (!controller.signal.aborted) setMessage(t(
        "请核对文件格式、大小和来源标识。已保留上次结果。", "Check the file format, size and source IDs. Previous results are unchanged.",
        "請核對檔案格式、大小和來源識別碼。已保留上次結果。", "형식, 크기와 출처 ID를 확인하세요. 이전 결과를 유지했습니다.", "形式、サイズ、参照元 ID を確認してください。前の結果を保持しました。"));
    }
  }
  function openFiles() {
    if (!files.current) return;
    files.current.open = true;
    reading.current?.abort();
    setKind(first === "query" ? "query" : "run");
    picker.current?.focus();
  }
  const unclear = decision.hypotheses.filter(key => decision.status[key] === "possible");
  return <div className="cc-stack" data-triage-causes>
    <div data-triage-query tabIndex={-1}>
      <div role="status" className="cc-notice" data-triage-result={result} data-tone={result === "confirmed" ? "success" : "warning"}>
        {demo && t("演练", "Drill", "演練", "연습", "演習") + " · "}{resultText[result]}
        {report.host && <p>{checks.host} · {host[report.host]}</p>}
      </div>
      {sample && <button type="button" className="cc-button" data-triage-query-demo
        onClick={() => setResult(result === "confirmed" ? "unknown" : "confirmed")}>
        {result === "confirmed" ? t("撤下示例查询", "Remove sample query", "撤下範例查詢", "예시 조회 제거", "照会例を外す") :
          t("补入次日查询记录", "Add next-day query", "補入次日查詢紀錄", "다음 날 조회 추가", "翌日の照会記録を追加")}
      </button>}
    </div>
    {report.reply?.incomplete && <p className="cc-notice" data-tone="warning" data-cause-incomplete>
      {report.reply.conflict ? conditions.wrapper : t("答复不完整。", "Incomplete reply.", "答覆不完整。", "불완전한 응답입니다.", "応答は不完全です。")}
    </p>}
    <details data-cause-explanations>
      <summary>{t("比较可能的解释", "Compare explanations", "比較可能的解釋", "가능한 설명 비교", "考えられる原因を比較")} · {unclear.length} {status.possible}</summary>
      <div className="cc-stack">
        {decision.hypotheses.map(key => <div key={key} data-cause={key} data-status={decision.status[key]}>
          <strong>{hypotheses[key]} · {status[decision.status[key]]}</strong>
          <p>{conditions[key]}</p>
        </div>)}
      </div>
    </details>
    <div className="cc-stack" data-cause-check={first ?? "none"}>
      {first ? <>
        <div aria-live="polite">
          <strong>{t("先查一项", "Check first", "先查一項", "먼저 확인", "まず確認")} · {checks[first]}</strong>
          <p>{next[first]}</p>
        </div>
        <div className="cc-links">
          {!demo && branch !== "unknown" && <button type="button" className="cc-button" onClick={openFiles}>
            {t("选择本机材料", "Choose local evidence", "選擇本機資料", "로컬 자료 선택", "端末の資料を選択")}</button>}
          <button type="button" className="cc-button" data-cause-unavailable onClick={() => setUnavailable(prev => [...prev, first])}>
            {t("此件已无法取得", "Mark unavailable", "此件已無法取得", "구할 수 없음", "入手不能にする")}</button>
        </div>
      </> : unclear.length > 0 && <p role="status">
        {t("现有记录无法判定", "Unresolved by these records", "現有紀錄無法判定", "현재 자료로 판단 불가", "現在の記録では判定不能")} · {unclear.map(k => hypotheses[k]).join(" · ")}
      </p>}
      {unavailable.length > 0 && <div className="cc-links">{unavailable.map(key =>
        <button key={key} type="button" className="cc-button" onClick={() => setUnavailable(prev => prev.filter(k => k !== key))}>
          {t("恢复检查", "Restore check", "恢復檢查", "확인 복원", "確認を再開")} · {checks[key]}</button>)}</div>}
    </div>
    {sample && <button type="button" className="cc-button" aria-pressed={detailed} data-cause-demo-more onClick={() => setDetailed(v => !v)}>
      {detailed ? t("撤下补充材料", "Remove extra records", "撤下補充資料", "추가 자료 제거", "追加資料を外す") :
        t("查看示例实际输入、报错与第 51 条", "Show sample input, error and row 51", "查看範例實際輸入、錯誤與第 51 筆",
          "예시 실제 입력, 오류와 51행 보기", "実入力例、エラー、51行目を確認")}
    </button>}
    {!demo && branch !== "unknown" && <details ref={files} data-cause-files>
      <summary>{t("添加本机材料", "Add local evidence", "新增本機資料", "로컬 자료 추가", "端末の資料を追加")}</summary>
      <div className="cc-stack">
        <small>{t("每件最多 2 MiB。单独的请求或回包仅供预览，不参与结案。", "Up to 2 MiB per file. Standalone requests and replies are preview-only.",
          "每件最多 2 MiB。單獨的請求或回應僅供預覽，不參與結案。", "파일당 최대 2 MiB. 단독 요청과 응답은 미리보기 전용입니다.", "1件 2 MiB まで。単独の要求と応答はプレビュー専用です。")}</small>
        <label className="cc-stack">{t("材料类型", "File type", "資料類型", "자료 유형", "資料の種類")}
          <select value={kind} data-cause-kind onChange={e => {
            reading.current?.abort(); setKind(e.target.value as FileKind); setMessage("");
          }}>{Object.entries(kinds).map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
        </label>
        {kind === "query" && !props.operationId && <p>{t(
          "请先选择有操作标识的工具步骤。", "Choose a tool step with an operation ID first.", "請先選擇有操作識別碼的工具步驟。",
          "작업 ID가 있는 도구 단계를 선택하세요.", "操作 ID のあるツール手順を選択してください。")}</p>}
        <label data-triage-picker="">
          {t("选择文件…", "Choose file…", "選擇檔案…", "파일 선택…", "ファイルを選択…")}
          <input ref={picker} data-triage-import type="file" accept=".csv,.json,.jsonl,.ndjson,.txt"
            disabled={kind === "query" && !props.operationId} onChange={e => {
              const file = e.target.files?.[0]; e.target.value = ""; if (file) void choose(file);
            }} />
        </label>
        <p role="status">{message}</p>
        <details>
          <summary>{t("文件格式示例", "Example file formats", "檔案格式範例", "파일 형식 예시", "ファイル形式の例")}</summary>
          <p>{t("将示例标识换成原记录的标识。按需保留材料字段。", "Use the original identifiers. Omit missing evidence sections.",
            "將範例識別碼換成原紀錄的識別碼。按需保留資料欄位。", "원본 ID로 바꾸고 없는 자료 항목은 빼세요.", "原記録の ID に置換し、欠けている資料の項目は省いてください。")}</p>
          <label className="cc-stack">{kinds.run}<textarea readOnly rows={7} value={causeExample(locale)} /></label>
          <label className="cc-stack">{kinds.query}<textarea readOnly rows={4} value={queryExample} /></label>
        </details>
        {preview && <div className="cc-notice"><strong>{t("未关联的预览", "Unlinked preview", "未關聯的預覽", "연결되지 않은 미리보기", "未関連のプレビュー")}</strong>
          <TriageCauseRun locale={locale} report={preview} /></div>}
        <button type="button" className="cc-button" onClick={() => {
          reading.current?.abort(); setPreview(undefined); setPage(undefined); setSelected(undefined); setResult("unknown"); setMessage("");
        }}>{t("移除所选材料", "Remove selected evidence", "移除所選資料", "선택 자료 삭제", "選択した資料を外す")}</button>
      </div>
    </details>}
    <details data-cause-inputs>
      <summary>{t("请求、版本与输出", "Request, versions and output", "請求、版本與輸出", "요청, 버전 및 출력", "リクエスト、版、出力")}</summary>
      <TriageCauseRun locale={locale} report={report} />
    </details>
    {(report.archive || page) && <TriageCauseArchive locale={locale} archive={report.archive} page={page} demo={sample} />}
  </div>;
}
