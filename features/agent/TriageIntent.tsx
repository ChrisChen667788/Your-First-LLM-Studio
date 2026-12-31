"use client";

import React, { useEffect, useLayoutEffect, useId, useMemo, useRef, useState } from "react";
import type { IntentProps, IntentReview, Requirement, TriageLine } from "./triage-types";
import {
  activeIntent, asRequirement, confirmIntent, demoNotes, intentCopy, intentRoles, markIntent,
  restoreIntent, userLines, withdrawIntent, type IntentNotes, type IntentScope,
} from "./triage-intent";
import { retention, sampleVersions, type SampleEvidence, type IntentVersion } from "./triage-intent-compression";
import { TriageIntentCompression } from "./TriageIntentCompression";

const empty: IntentNotes = { marks: [], choices: {} };
type Branch = IntentProps["branch"];
type NotesByBranch = Partial<Record<Branch, IntentNotes>>;

function SourcePicker({ locale, lines, selected, notes, choose, update }: {
  locale: string; lines: TriageLine[]; selected: TriageLine; notes: IntentNotes;
  choose: (value: number) => void; update: (notes: IntentNotes) => void;
}) {
  const { t, turn, roles, scopes } = intentCopy(locale);
  const [role, setRole] = useState<Requirement["role"]>("goal");
  const [scope, setScope] = useState<IntentScope>("once");
  const [quote, setQuote] = useState("");
  const [previous, setPrevious] = useState("");
  const candidates = activeIntent(notes).active.filter(m => m.role === role && m.turn <= selected.turn);
  const value = { role, turn: selected.turn, text: quote };
  const replacement = candidates.some(m => m.id === previous) ? previous : "";
  const next = markIntent(notes, lines, value, scope, replacement || undefined);
  return (
    <div className="cc-stack">
      <label className="cc-stack">{t("用户原句", "User message", "使用者原句", "사용자 원문", "ユーザー原文")}
        <select data-intent-turn value={selected.turn} onChange={e => choose(Number(e.target.value))}>
          {lines.map(line => <option key={line.turn} value={line.turn}>{turn} {line.turn}</option>)}
        </select>
      </label>
      <label className="cc-stack">
        {t("选中原文片段，或在下方照录", "Select a phrase here or copy it below", "選取原文片段，或在下方照錄",
          "원문을 선택하거나 아래에 그대로 입력하세요", "原文を選択するか、下に書き写してください")}
        <textarea readOnly rows={3} data-intent-source={selected.turn} value={selected.text}
          onSelect={event => {
            const { selectionStart, selectionEnd } = event.currentTarget;
            if (selectionStart !== selectionEnd) setQuote(selected.text.slice(selectionStart, selectionEnd));
          }} />
      </label>
      <label className="cc-stack">{t("原文片段", "Exact phrase", "原文片段", "원문 구절", "原文の一部")}
        <input data-intent-quote value={quote} autoComplete="off" onChange={e => setQuote(e.target.value)} />
      </label>
      <div className="cc-links">
        <label className="cc-stack">{t("要求类型", "Requirement", "要求類型", "요구 사항", "要件の種類")}
          <select data-intent-role value={role} onChange={e => {
            setRole(e.target.value as Requirement["role"]);
            setPrevious("");
          }}>
            {intentRoles.map(key => <option key={key} value={key}>{roles[key]}</option>)}
          </select>
        </label>
        <label className="cc-stack">{t("适用范围", "Applies to", "適用範圍", "적용 범위", "適用範囲")}
          <select data-intent-scope value={scope} onChange={e => setScope(e.target.value as IntentScope)}>
            {Object.entries(scopes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>
      {candidates.length > 0 && (
        <label className="cc-stack">{t("这次替换哪一项", "Which item does this replace?", "這次替換哪一項", "대체할 항목", "置き換える要件")}
          <select data-intent-replace value={replacement} onChange={e => setPrevious(e.target.value)}>
            <option value="">{t("新增，不替换", "Add separately", "新增，不取代", "별도 추가", "別に追加")}</option>
            {candidates.map(m => <option key={m.id} value={m.id}>{turn} {m.turn} · {m.text}</option>)}
          </select>
        </label>
      )}
      {quote && next === notes && <small role="status">{t(
        "请选取尚未标出且只出现一次的原文。", "Use an unmarked phrase that appears exactly once.",
        "請選取尚未標出且只出現一次的原文。", "한 번만 나오는 미표시 구절을 선택하세요.", "未登録で一度だけ出てくる原文を選んでください。")}</small>}
      <button className="cc-button" type="button" data-intent-add disabled={next === notes}
        onClick={() => { update(next); setQuote(""); setPrevious(""); }}>
        {t("确认这条要求", "Confirm requirement", "確認這條要求", "요구 사항 확인", "要件を確認")}
      </button>
    </div>
  );
}

export function TriageIntent({ locale, lines: input, demo, branch, onReview, restored, restoredUncertain }: IntentProps) {
  const { t, roles, scopes, turn } = intentCopy(locale);
  const lines = userLines(input);
  const [book, setBook] = useState<NotesByBranch>(() => {
    const initial: NotesByBranch = demo ? { main: demoNotes(locale, "main"), alternate: demoNotes(locale, "alternate") } : {};
    if (restored) {
      const recovered = restoreIntent(lines, restored);
      const original = initial[branch];
      // Retain the sample's earlier quantity only when its full set of current anchors matches.
      const match = original && activeIntent(original).active;
      if (!match || match.length !== recovered.marks.length || match.some(m => !recovered.marks.some(v => v.id === m.id))) {
        initial[branch] = recovered;
      }
    }
    return initial;
  });
  const [recheck, setRecheck] = useState<Branch | undefined>(() =>
    restoredUncertain || (restored && restoreIntent(lines, restored).marks.length !== restored.length) ? branch : undefined);
  const [sourceTurn, setSourceTurn] = useState<number>();
  const [evidence, setEvidence] = useState<SampleEvidence>("full");
  const panel = useRef<HTMLDetailsElement>(null);
  const status = useRef<HTMLHeadingElement>(null);
  const panelId = useId();
  const selected = lines.find(l => l.turn === sourceTurn) ?? lines.at(-1);
  const current = book[branch] ?? empty;
  const valid = current.marks.every(m => lines.some(l => l.turn === m.turn && l.text.includes(m.text)));
  const notes = valid && branch !== "unknown" ? current : empty;
  const { active, pending } = useMemo(() => activeIntent(notes), [notes]);
  const history = notes.marks.filter(m => !active.includes(m));
  const sample = demo && branch === "main";
  const [annotations,setVersions] = useState<IntentVersion[]>([]);
  const versions = useMemo(() => sample ? sampleVersions(locale,evidence) : demo || branch!=="main" ? [] : annotations, [sample, locale, evidence, demo, branch, annotations]);
  const latest = versions.at(-1);
  const observations = latest ? active.map(m => retention(m, lines, latest)) : [];
  const compression = observations.includes("omitted") ? "lost"
    : observations.length && !observations.includes("unknown") ? "kept" : "unknown";
  const review = useMemo<IntentReview>(() => ({
    accepted: active.map(asRequirement),
    uncertain: Boolean(recheck === branch || pending.length || !active.some(m => m.role === "goal")),
    compression,
  }), [active, pending, compression, branch, recheck]);
  useEffect(() => onReview(review), [onReview, review]);

  function update(next: IntentNotes) {
    setBook(old => ({ ...old, [branch]: next }));
    status.current?.focus();
  }
  // Focus as the chosen source mounts. A later frame can steal focus from
  // someone already entering the quote or choosing its role.
  const locating = useRef(false);
  useLayoutEffect(() => {
    if (!locating.current) return;
    locating.current = false;
    panel.current?.querySelector("textarea")?.focus();
  }, [sourceTurn]);
  function locate(value: number) {
    if (panel.current) panel.current.open = true;
    if (value === sourceTurn) {
      panel.current?.querySelector("textarea")?.focus();
      return;
    }
    locating.current = true;
    setSourceTurn(value);
  }
  const future = (mode: "future" | "preview") => {
    const view = activeIntent(notes, mode);
    return [...view.active.map(m => m.text), ...view.pending.map(role => roles[role] + " ?")].join(" · ") ||
      t("无", "None", "無", "없음", "なし");
  };

  return (
    <section className="cc-stack" data-triage-intent>
      <h3 ref={status} tabIndex={-1}>{t("当前有效要求", "Current requirements", "目前有效要求", "현재 유효한 요구 사항", "現在の要件")}</h3>
      {demo && <small>{t("分叉前共用", "Shared before the fork", "分岔前共用", "분기 전 공통", "分岐前の共通部分")}
        {" · "}{turn} 2 · {lines.find(l => l.turn === 2)?.text}</small>}
      {branch === "unknown" ? <p className="cc-notice">{t(
        "先选分支，再生成续谈稿。", "Choose a branch to prepare a draft.", "先選分支，再產生續談稿。",
        "초안을 작성하려면 먼저 분기를 선택하세요.", "分岐を選んでから下書きを作成してください。")}</p> : <>
        <div className="cc-stack" aria-live="polite">
          {active.map(m => (
            <div key={m.id} className="cc-row">
              <div>
                {roles[m.role]} · <strong data-intent-current={m.role}>{m.text}</strong>
                <br />
                <select aria-label={t("适用范围", "Scope", "適用範圍", "적용 범위", "適用範囲") + " · " + m.text}
                  data-intent-current-scope={m.role} value={m.scope}
                  onChange={e => {
                    const scope = e.target.value as IntentScope;
                    setBook(old => ({ ...old, [branch]: { ...notes,
                      marks: notes.marks.map(mark => mark.id === m.id ? { ...mark, scope } : mark) } }));
                  }}>
                  {Object.entries(scopes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </div>
              <div className="cc-links">
                <button className="cc-link" type="button" aria-controls={panelId}
                  aria-label={t("看原句", "Source", "看原句", "원문", "原文") + " · " + turn + " " + m.turn + " · " + m.text}
                  onClick={() => locate(m.turn)}>{turn} {m.turn} · {t("看原句", "Source", "看原句", "원문", "原文")}</button>
                <button type="button" className="cc-button" data-intent-withdraw={m.role}
                  aria-label={t("撤回", "Withdraw", "撤回", "철회", "撤回") + " " + m.text}
                  onClick={() => update(withdrawIntent(notes, m.id))}>
                  {t("撤回", "Withdraw", "撤回", "철회", "撤回")}
                </button>
              </div>
            </div>
          ))}
          {pending.map(role => (
            <div className="cc-notice cc-stack" key={role} data-tone="warning" data-intent-pending={role}>
              <p>{roles[role]} · {t("待确认。只确认要求，不恢复审批。", "Choose a value. No approval is restored.",
                "待確認。只確認要求，不恢復核准。", "값을 확인하세요. 승인은 복원되지 않습니다.", "値を確認してください。承認は復元されません。")}</p>
              {history.filter(m => m.role === role).map(m => (
                <button key={m.id} className="cc-button" type="button" data-intent-confirm={m.turn}
                  onClick={() => update(confirmIntent(notes, m.id))}>
                  {t("确认", "Confirm", "確認", "확인", "確認")} · {turn} {m.turn} · {m.text}
                </button>
              ))}
            </div>
          ))}
        </div>
        {recheck === branch && <div className="cc-notice cc-stack" data-tone="warning">
          <p>{t("上次还有要求未确认。请重新标出缺项，再核对本任务。", "Unresolved requirements remain. Mark missing details and review this task.",
            "上次還有要求未確認。請重新標出缺項，再核對本任務。", "미확인 요구 사항이 있습니다. 빠진 내용을 표시하고 이번 작업을 확인하세요.",
            "未確認の要件があります。不足分を登録し、今回のタスクを確認してください。")}</p>
          <button className="cc-button" type="button" disabled={!!pending.length || !active.some(m => m.role === "goal")}
            onClick={() => { setRecheck(undefined); status.current?.focus(); }}>
            {t("已核对当前要求", "Confirm reviewed requirements", "已核對目前要求", "현재 요구 사항 확인", "現在の要件を確認済み")}
          </button>
        </div>}
        {history.some(m => !pending.includes(m.role)) && <details>
          <summary>{t("历史要求，仅供追溯", "Earlier requirements for reference", "歷史要求，僅供追溯", "이전 요구 사항 보기", "過去の要件を参照")}</summary>
          {history.filter(m => !pending.includes(m.role)).map(m => (
            <button key={m.id} type="button" className="cc-link" aria-controls={panelId}
              onClick={() => locate(m.turn)}>{turn} {m.turn} · {roles[m.role]} · {m.text}</button>
          ))}
        </details>}
        {notes.marks.some(m => m.scope !== "once") && <div className="cc-notice">
          <p>{t("后续任务", "Future tasks", "後續任務", "이후 작업", "次回以降")} · {future("future")}</p>
          {active.some(m => m.scope === "unknown") && <p>{t("若确认沿用", "If extended", "若確認沿用", "계속 적용할 경우", "引き継ぐ場合")} · {future("preview")}</p>}
        </div>}
        {selected && <details ref={panel} id={panelId} open={!demo && !notes.marks.length}>
          <summary>{t("查看原句并标出要求", "Inspect and mark user requests", "檢視原句並標出要求", "사용자 원문에서 요구 사항 표시", "ユーザー原文から要件を指定")}</summary>
          <SourcePicker key={branch + selected.turn} locale={locale} lines={lines} selected={selected}
            notes={notes} choose={locate} update={update} />
        </details>}
        {active.length > 0 && <TriageIntentCompression key={branch} {...{
          active, history, lines, locale, versions, setVersions, sample, evidence, setEvidence,
        }} />}
      </>}
    </section>
  );
}
