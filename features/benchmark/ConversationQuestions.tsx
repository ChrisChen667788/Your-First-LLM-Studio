"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import {
  CONVERSATION_SELECTION_LIMIT as limit,
  CONVERSATION_PROMPT_LIMIT as promptLimit,
  prepareConversationPack,
  type ConversationProblem,
} from "./conversation-input";
import {
  questions,
  findQuestions,
  conversationCounts,
  selectionFor,
  noPicks,
  pickBatch,
  pickOne,
  undoBatch,
  type Query,
  type LoadedConversation,
} from "./conversation-view";
import type { ConversationContext } from "./conversation-context";
import { ConversationContextEditor } from "./ConversationContextEditor";
import { categories, conversationProblem } from "./conversation-copy";
import type { UpgradePack } from "./upgrade-planner";
import { CountPreview } from "./ArchiveReviewControls";
import styles from "./AnswerContract.module.css";
import local from "./ConversationQuestions.module.css";

type Props = { data: LoadedConversation; busy: boolean; draft: boolean; handoff: (pack: UpgradePack) => boolean };
const perPage = 5;
export function ConversationQuestions({ data, busy, draft, handoff }: Props) {
  const t = useInterfaceText(),
    { locale } = useLocale();
  const [edits, setEdits] = useState(new Map<number, string>());
  const [contexts, setContexts] = useState(new Map<number, ConversationContext>());
  const [shown, setShown] = useState<number>();
  const editor = useRef<HTMLTextAreaElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (shown !== undefined) editor.current?.focus();
  }, [shown]);
  const [picks, setPicks] = useState(noPicks);
  const [source, setSource] = useState(0);
  const [query, setQuery] = useState<Query>("all");
  const [unique, setUnique] = useState(false);
  const [page, setPage] = useState(1);
  // A locale change changes the headings and instructions in a composed prompt.
  const [approvedLocale, setApprovedLocale] = useState<typeof locale>();
  const consent = approvedLocale === locale;
  const [failure, setFailure] = useState<{ problem: ConversationProblem; id?: number }>();
  const rows = useMemo(() => questions(data.rows, edits, contexts, locale), [data, edits, contexts, locale]);
  const sources = useMemo(() => [...new Set(data.rows.map((row) => row.source))], [data]);
  const found = useMemo(
    () => findQuestions(rows, picks.ids, query, source, unique),
    [rows, picks, query, source, unique],
  );
  const counts = useMemo(
    () => conversationCounts(rows, picks.ids, data.issues.length, data.ignored),
    [rows, picks, data],
  );
  const pages = Math.max(1, Math.ceil(found.length / perPage)),
    current = Math.min(page, pages);
  const available = useMemo(() => pickBatch(picks, found, rows), [picks, found, rows]);
  const count = available.ids.size - picks.ids.size;
  const sourceText = t("来源", "Source", "來源", "출처", "出典");
  const turn = t("提问", "Question", "提問", "질문", "質問");
  const privacy = t("检查隐私", "Check privacy", "檢查隱私", "개인정보 확인", "個人情報を確認");

  useEffect(() => {
    const hide = () => setShown(undefined);
    const visibility = () => {
      if (document.hidden) hide();
    };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", hide);
    window.addEventListener("blur", hide);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("blur", hide);
    };
  }, []);
  function invalidated() {
    setApprovedLocale(undefined);
    setFailure(undefined);
  }
  function navigate(next = 1) {
    setShown(undefined);
    setPage(next);
  }
  function change(id: number, value?: string) {
    const next = new Map(edits);
    if (value === undefined) next.delete(id);
    else next.set(id, value);
    setEdits(next);
    invalidated();
  }
  function updateContext(id: number, context: ConversationContext) {
    setContexts(new Map(contexts).set(id, context));
    if (context.mode === "defer" && picks.ids.has(id)) setPicks(pickOne(picks, id));
    invalidated();
  }
  const blocked = rows.find((row) => picks.ids.has(row.id) && row.issue);
  const canReview = !busy && !draft && picks.ids.size > 0 && !blocked;
  function confirm() {
    if (!consent || !canReview) return;
    const result = prepareConversationPack(data.rows, selectionFor(rows, picks.ids), locale);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    if (!handoff(result.pack)) setFailure({ problem: "unsupported" });
  }
  function locate(id: number) {
    const index = rows.findIndex((row) => row.id === id);
    if (index < 0) return;
    setSource(0);
    setQuery("all");
    setUnique(false);
    setPage(1 + Math.floor(index / perPage));
    setShown(id);
    if (id === shown) editor.current?.focus();
  }
  const frozen = shown !== undefined;
  // An edit can remove a row from the current filter. Keep its editor mounted
  // until the user hides it so that typing never drops focus or characters.
  const visible = found.slice((current - 1) * perPage, current * perPage);
  const openRow = rows.find((row) => row.id === shown);
  if (openRow && !visible.includes(openRow)) visible.unshift(openRow);
  return (
    <div className={local.body} data-conversation-questions>
      <div className={styles.delta}>
        <strong>
          {sourceText} · {counts.sources}　{turn} · {counts.questions}
        </strong>
        <p>
          {t(
            "忽略非用户消息",
            "Non-user messages ignored",
            "忽略非使用者訊息",
            "사용자 외 메시지 제외",
            "ユーザー以外の発言を除外",
          )}{" "}
          · {counts.ignored}
        </p>
        <p>
          {privacy} · {counts.flagged}　{t(...categories.duplicate)} · {counts.repeated}
        </p>
        <p data-context-counts>
          {t(...categories.pending)} · {counts.pending}　{t(...categories.deferred)} · {counts.deferred}　{t(...categories.missing)} · {counts.missingMaterial}
        </p>
        {!!data.issues.length && (
          <details>
            <summary>
              {t("跳过记录", "Skipped records", "略過記錄", "건너뛴 기록", "除外した記録")} · {data.issues.length}
            </summary>
            {data.issues.slice(0, 10).map((issue, i) => (
              <p key={i}>
                {sourceText} {issue.source} · {conversationProblem(issue.problem, t)}
              </p>
            ))}
            {data.issues.length > 10 && <p>+ {data.issues.length - 10}</p>}
          </details>
        )}
      </div>
      <div className={styles.filters}>
        <label>
          {sourceText}
          <select
            data-question-source
            value={source}
            onChange={(e) => {
              setSource(Number(e.target.value));
              navigate();
            }}
          >
            <option value={0}>{t("全部来源", "All sources", "全部來源", "모든 출처", "全出典")}</option>
            {sources.map((id) => (
              <option value={id} key={id}>
                {sourceText} {id}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("筛选问题", "Question filter", "篩選問題", "질문 필터", "質問の絞り込み")}
          <select
            data-question-filter
            value={query}
            onChange={(e) => {
              const next = e.target.value as Query;
              setQuery(next);
              if (next === "duplicate") setUnique(false);
              navigate();
            }}
          >
            {(Object.keys(categories) as Query[]).map((key) => (
              <option key={key} value={key}>
                {t(...categories[key])}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={styles.toggle}>
        <input
          type="checkbox"
          data-question-unique
          checked={unique}
          onChange={(e) => {
            setUnique(e.target.checked);
            if (query === "duplicate") setQuery("all");
            navigate();
          }}
        />
        {t(
          "隐藏后续重复问题",
          "Hide later duplicates",
          "隱藏後續重複問題",
          "이후 중복 숨기기",
          "2件目以降の重複を隠す",
        )}
      </label>
      <div className={styles.flex}>
        <span role="status">
          {t("符合筛选", "Matches", "符合篩選", "검색 결과", "該当件数")} · {found.length}
        </span>
        {pages > 1 && (
          <>
            <button
              type="button"
              className="analysis-action"
              data-question-prev
              disabled={current === 1}
              onClick={() => navigate(current - 1)}
            >
              {t("上一页", "Previous", "上一頁", "이전", "前へ")}
            </button>
            <span>
              {current} / {pages}
            </span>
            <button
              type="button"
              className="analysis-action"
              data-question-next
              disabled={current === pages}
              onClick={() => navigate(current + 1)}
            >
              {t("下一页", "Next", "下一頁", "다음", "次へ")}
            </button>
          </>
        )}
      </div>
      {visible.map((row) => {
        const label = sourceText + " " + row.source + " · " + turn + " " + row.turn;
        const revealing = row.id === shown;
        return (
          <div className={styles.row} data-question-row key={row.id}>
            <div className={local.heading}>
              <label>
                <input
                  type="checkbox"
                  data-question-pick
                  checked={picks.ids.has(row.id)}
                  disabled={busy || row.issue === "deferred" || (!picks.ids.has(row.id) && picks.ids.size >= limit)}
                  onChange={() => {
                    setPicks(pickOne(picks, row.id));
                    invalidated();
                  }}
                />
                {label}
              </label>
              <button
                type="button"
                className="analysis-action"
                data-question-reveal
                ref={revealing ? trigger : undefined}
                aria-expanded={revealing}
                disabled={busy}
                onClick={() => setShown(revealing ? undefined : row.id)}
              >
                {revealing
                  ? t("遮盖", "Hide", "遮蓋", "숨기기", "隠す")
                  : t("查看并编辑", "View and edit", "檢視並編輯", "보기 및 수정", "表示して編集")}{" "}
                #{row.id}
              </button>
            </div>
            <div className={styles.flex}>
              <span>
                {row.issue === "needs-context" ? t(...categories.pending)
                  : row.issue === "deferred" ? t(...categories.deferred)
                  : row.missingMaterial ? t(...categories.missing)
                  : row.issue ? conversationProblem(row.issue, t)
                  : row.context?.material || row.context?.mode === "premise"
                    ? t("已补全", "Context added", "已補全", "보완 완료", "補足済み")
                    : t(...categories.independent)}
              </span>
              {row.privateHint && (
                <span className="analysis-badge" data-tone="bad">
                  {privacy}
                </span>
              )}
              {row.duplicateOf !== null && (
                <span>
                  {t(...categories.duplicate)} · #{row.duplicateOf}
                </span>
              )}
              {row.edited && <span>{t("已编辑", "Edited", "已編輯", "수정됨", "編集済み")}</span>}
            </div>
            {revealing && (
              <div
                className={local.editor}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && !e.nativeEvent.isComposing) {
                    trigger.current?.focus();
                    setShown(undefined);
                  }
                }}
              >
                <label>
                  {label}
                  <textarea
                    data-question-editor
                    ref={editor}
                    dir="auto"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    rows={4}
                    maxLength={promptLimit}
                    disabled={busy}
                    value={row.prompt}
                    onChange={(e) => change(row.id, e.target.value)}
                  />
                </label>
                <div className={styles.flex}>
                  <span className={local.info}>
                    {row.prompt.length} / {promptLimit}
                  </span>
                  {row.edited && (
                    <button
                      type="button"
                      className="analysis-action"
                      data-question-undo
                      disabled={busy}
                      onClick={() => change(row.id)}
                    >
                      {t("撤销此题编辑", "Undo edits", "撤銷此題編輯", "수정 취소", "編集を元に戻す")}
                    </button>
                  )}
                </div>
                <ConversationContextEditor row={row} disabled={busy} onChange={(next) => updateContext(row.id, next)} />
              </div>
            )}
          </div>
        );
      })}
      <div className={styles.row}>
        <p>
          {t(
            "批选覆盖筛选结果的所有页，仅加入独立、无风险提示且不重复的问题。自动识别可能漏检，请逐项复核。",
            "Bulk selection spans all filtered pages and adds only standalone questions without flags or duplicates. Review them for missed risks.",
            "批選涵蓋篩選結果所有頁，僅加入獨立、無風險提示且不重複的問題。自動辨識可能漏檢，請逐項複核。",
            "필터 결과 전체에서 독립적이고 경고와 중복이 없는 질문만 일괄 선택합니다. 누락된 위험을 직접 확인하세요.",
            "全ページの絞り込み結果から注意表示や重複のない単独の質問だけを一括選択します。見落としがないか確認してください。",
          )}
        </p>
        <div className={styles.flex}>
          <button
            className="analysis-action"
            type="button"
            data-question-batch
            disabled={busy || !count}
            onClick={() => {
              setPicks(available);
              invalidated();
            }}
          >
            {t("批量加入", "Add across pages", "批次加入", "일괄 추가", "一括追加")} · {count}
          </button>
          <button
            className="analysis-action"
            type="button"
            data-question-revert
            disabled={busy || !picks.batch.size}
            onClick={() => {
              setPicks(undoBatch(picks));
              invalidated();
            }}
          >
            {t("撤回批选", "Undo bulk picks", "撤回批選", "일괄 선택 해제", "一括選択を解除")} · {picks.batch.size}
          </button>
          <button
            className="analysis-action"
            type="button"
            data-question-reset
            disabled={busy || !picks.ids.size}
            onClick={() => {
              setPicks(noPicks());
              invalidated();
            }}
          >
            {t("取消全选", "Clear selection", "取消全選", "전체 선택 해제", "選択を解除")}
          </button>
        </div>
      </div>
      <div className={styles.delta} role="status" data-question-counts>
        <strong>
          {t(...categories.selected)} · {counts.selected} / {limit}　{sourceText} · {counts.selectedSources}
        </strong>
        <p>
          {t("待处理", "Needs attention", "待處理", "조치 필요", "要対応")} · {counts.selectedIncomplete}　{privacy} · {counts.selectedFlagged}
        </p>
        {blocked?.issue && (
          <div className={styles.flex}>
            <span>{conversationProblem(blocked.issue, t)}</span>
            <button type="button" className="analysis-action" disabled={busy} data-context-locate onClick={() => locate(blocked.id)}>
              {t("补全问题", "Complete question", "補全問題", "질문 보완", "質問を補う")} #{blocked.id}
            </button>
          </div>
        )}
      </div>
      {draft && (
        <p role="status" data-question-protect>
          {t(
            "已有粘贴草稿。请先在下方导入或清空原草稿。",
            "A pasted draft exists. Use it or clear it below first.",
            "已有貼上草稿。請先在下方匯入或清空原草稿。",
            "붙여넣은 초안이 있습니다. 아래에서 먼저 사용하거나 지우세요.",
            "貼り付けた下書きがあります。先に下で使用するか消去してください。",
          )}
        </p>
      )}
      <label className={styles.toggle}>
        <input
          type="checkbox"
          data-question-consent
          disabled={!canReview}
          checked={consent}
          onChange={(e) => setApprovedLocale(e.target.checked ? locale : undefined)}
        />
        {t(
          "已核对隐私和上下文。将所选问题及补充的前提、材料和判据交给本机题单检查。",
          "I checked privacy and context. Move the selected questions, premises, excerpts and scoring rules to local task review.",
          "已核對隱私和上下文。將所選問題及補充的前提、材料和判據交給本機題單檢查。",
          "개인정보와 문맥을 확인했습니다. 선택한 질문, 전제, 자료, 채점 기준을 로컬 문제 검토로 옮깁니다.",
          "プライバシーと文脈を確認しました。選択した質問、前提、資料、採点基準をローカルの課題確認に渡します。",
        )}
      </label>
      <div className={styles.flex}>
        <button
          type="button"
          className="analysis-action"
          disabled={!consent || !canReview}
          data-question-handoff
          onClick={confirm}
        >
          {t("交给题单检查", "Review selected tasks", "交給題單檢查", "선택한 문제 검토", "選択した課題を確認")}
        </button>
        {frozen && (
          <button type="button" className="analysis-action" onClick={() => setShown(undefined)}>
            {t("隐藏原文", "Hide prompt", "隱藏原文", "원문 숨기기", "本文を隠す")}
          </button>
        )}
      </div>
      {failure && (
        <div className={styles.error} role="alert">
          {conversationProblem(failure.problem, t)}{" "}
          {failure.id !== undefined && (
            <button
              type="button"
              className="analysis-action"
              data-question-locate
              onClick={() => locate(failure.id!)}
            >
              {t("定位问题", "Locate question", "定位問題", "질문 찾기", "質問を表示")} #{failure.id}
            </button>
          )}
        </div>
      )}
      <CountPreview locale={locale} kind="conversation" counts={counts} />
    </div>
  );
}
