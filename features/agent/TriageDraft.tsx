"use client";

import React, { useEffect, useRef, useState } from "react";
import { interfaceText } from "@/components/layout/workspace-routes";
import { normalizeLocale } from "@/lib/i18n";
import {
  changedDraftLines, compareDraft, continuationDraft, selectDraft,
  type ContinuationDraft, type DraftLine,
} from "./triage-draft";
import {
  bringIntoConversation, conversationParagraphs, editConversation, undoPreview, undoTransfer,
  type DraftEditor,
} from "./triage-draft-editor";
import type { DraftProps } from "./triage-types";

type Preview =
  | { kind: "bring"; snapshot: ContinuationDraft; omit: ReadonlySet<string>; original: string }
  | { kind: "undo"; inspected: string }
  | { kind: "stale"; snapshot: ContinuationDraft };
const full = new Set<string>();
const pre = { whiteSpace: "pre-wrap", overflowWrap: "anywhere" } as const;

export function TriageDraft(props: DraftProps) {
  const { locale, originalInput, onSource } = props;
  const t = interfaceText(normalizeLocale(locale));
  const draft = continuationDraft(props);
  const [editors, setEditors] = useState<DraftEditor[]>([]);
  const [index, setIndex] = useState(0);
  const [preview, setPreview] = useState<Preview>();
  const [omit, setOmit] = useState(() => new Set(["risk", "result"]));
  const editor = editors[index];
  const compact = selectDraft(draft, omit);
  const pending = preview?.kind === "bring" || preview?.kind === "undo";
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef(false);
  const selections = useRef(new Map<number, [number, number]>());
  const previous = preview?.kind === "stale" ? preview.snapshot : editor?.transfer?.snapshot;
  const changes = previous ? changedDraftLines(previous, draft) : new Set<string>();
  const expired = editor?.transfer ? changedDraftLines(editor.transfer.snapshot, draft) : new Set<string>();
  const question = t("待确认", "Open question", "待確認", "확인 필요", "確認事項");
  const manual = t("手写或改写，未核实", "Added or edited, unverified", "手寫或改寫，未核實", "추가 또는 수정됨, 미확인", "追記・編集済み、未確認");
  const review = t("请重新核对", "Review again", "請重新核對", "다시 확인", "再確認が必要");
  const cancel = t("取消", "Cancel", "取消", "취소", "キャンセル");
  const effects = {
    goal: t("目标不明", "Goal omitted", "目標不明", "목표 누락", "目標なし"),
    quantity: t("无法核对数量", "Quantity cannot be checked", "無法核對數量", "수량 확인 불가", "数量を確認できません"),
    hold: t("遗漏禁止动作", "Restriction lost", "遺漏禁止動作", "금지 사항 누락", "禁止事項が抜けます"),
    risk: t("可能重复操作", "Risk of a duplicate action", "可能重複操作", "작업 중복 위험", "操作が重複する恐れ"),
    result: t("遗漏已核结果", "Verified outcome omitted", "遺漏已核結果", "확인된 결과 누락", "確認済みの結果が抜けます"),
    question,
  };

  // A prior confirmation must not become usable again after a branch round trip.
  if (preview?.kind === "bring" &&
      (preview.original !== originalInput || changedDraftLines(preview.snapshot, draft).size)) {
    setPreview({ kind: "stale", snapshot: preview.snapshot });
  }
  useEffect(() => {
    if (pending) confirmRef.current?.focus();
    else if (focusAfter.current) {
      focusAfter.current = false;
      const field = editorRef.current;
      if (field) {
        field.focus();
        const end = field.value.length;
        field.setSelectionRange(...(selections.current.get(index) ?? [end, end]));
      } else trigger.current?.focus();
    }
  }, [pending, index]);

  function source(line: DraftLine) {
    const origin = line.source;
    if (origin === undefined) return <small>{line.role === "question" ? question :
      t("安全提醒", "Safety reminder", "安全提醒", "안전 안내", "注意事項")}</small>;
    return <button type="button" className="cc-button" data-triage-draft-source={origin} onClick={() => onSource(origin)}>
      {origin === "query" ? t("核对查询依据", "Review query evidence", "核對查詢依據", "조회 근거 확인", "照会の根拠を確認")
        : t("原话 · 轮次", "Source · turn", "原話 · 輪次", "원문 · 대화", "発言 · ターン") + " " + origin}
    </button>;
  }

  function closePreview() {
    focusAfter.current = true;
    setPreview(undefined);
  }
  function updateEditor(next: DraftEditor) {
    setEditors(current => current.map((item, i) => i === index ? next : item));
  }
  function confirm() {
    if (preview?.kind === "bring") {
      if (preview.original !== originalInput) return;
      const next = bringIntoConversation(crypto.randomUUID(), preview.snapshot, draft, preview.omit);
      if (!next) return;
      setIndex(editors.length);
      setEditors([...editors, next]);
    } else if (preview?.kind === "undo") {
      const next = undoTransfer(editor, preview.inspected);
      if (next === editor) return;
      selections.current.delete(index);
      updateEditor(next);
    }
    closePreview();
  }

  const prior = editor?.conversation.input ?? "";
  const undo = preview?.kind === "undo" && undoPreview(editor);
  const comparison = preview?.kind === "bring" && compareDraft(
    selectDraft(draft, preview.omit).lines, [originalInput, prior].join("\n"));
  return (
    <section className="cc-card cc-stack" data-triage-draft onKeyDown={event => {
      if (pending && event.key === "Escape") {
        event.stopPropagation();
        event.preventDefault();
        closePreview();
      }
    }}>
      <h3>{t("续谈草稿", "Continuation draft", "續談草稿", "대화 이어쓰기 초안", "会話を続ける下書き")}</h3>
      {draft.excluded > 0 && <p className="cc-notice" data-tone="warning" data-triage-draft-excluded>
        {t("已隔离疑似命令、回调、凭据或非纯文本。请重新选取原话。", "Possible commands, callbacks, credentials or formatted content excluded. Select a plain phrase.",
          "已隔離疑似命令、回呼、憑證或非純文字。請重新選取原話。", "명령, 콜백, 인증 정보 또는 서식이 의심되는 문구를 제외했습니다. 원문을 다시 선택하세요.",
          "コマンド、コールバック、認証情報や書式を含む可能性のある箇所を除きました。原文から選び直してください。")} · {draft.excluded}
      </p>}
      {draft.clarifying && <p className="cc-notice" data-triage-draft-clarify>
        {draft.branchKnown
          ? t("要求尚未确定，仅起草澄清问题并保留限制。", "Requirements are unresolved. Only ask for clarification and retain restrictions.",
            "要求尚未確定，僅起草釐清問題並保留限制。", "요구사항이 불분명하여 제한과 확인 질문만 남깁니다.", "要件が未確定のため、制限と確認事項だけを残します。")
          : t("请先选择分支，暂不能带入。", "Choose a branch before transferring.", "請先選擇分支，暫不能帶入。", "먼저 분기를 선택하세요.", "先に分岐を選択してください。")}
      </p>}
      {(preview?.kind === "stale" || changes.size > 0) && <div role="status" className="cc-notice" data-tone="warning" data-triage-draft-stale>
        <strong>{review}</strong>
        <p>{t("原问题或未发内容有变化。请重新预览，手工编辑会保留。", "The issue or unsent text changed. Preview again. Your edits are kept.",
          "原問題或未發內容有變化。請重新預覽，手動編輯會保留。", "문제나 미전송 문구가 바뀌었습니다. 다시 미리 보세요. 수정 내용은 유지됩니다.",
          "問題または未送信の内容が変わりました。編集は保持されます。もう一度プレビューしてください。")}</p>
        {previous?.lines.filter(line => changes.has(line.id)).map(line => <p key={line.id}>− {line.text}</p>)}
        {draft.lines.filter(line => changes.has(line.id)).map(line => <p key={"new" + line.id}>+ {line.text}</p>)}
      </div>}
      {draft.lines.map(line => <div className="cc-row" key={line.id} data-triage-draft-line={line.role}>
        <span>{line.text}</span>{source(line)}
      </div>)}
      <details>
        <summary>{t("比较完整稿与精简稿", "Compare full and short drafts", "比較完整稿與精簡稿", "전체 및 요약 초안 비교", "全文と短縮版を比較")}</summary>
        <div className="cc-stack">
          <small>{t("勾选精简稿中保留的句子。", "Select sentences to keep in the short draft.", "勾選精簡稿中保留的句子。", "요약 초안에 남길 문장을 선택하세요.", "短縮版に残す文を選択してください。")}</small>
          {draft.lines.map(line => <label key={line.id}>
            <input type="checkbox" data-triage-draft-keep={line.id} checked={!omit.has(line.id)}
              disabled={pending || line.role === "question"} onChange={event => {
                const next = new Set(omit);
                if (event.target.checked) next.delete(line.id);
                else next.add(line.id);
                setOmit(next);
              }} /> {line.text}
            {omit.has(line.id) && <strong> · {effects[line.role]}</strong>}
          </label>)}
          {compact.blocked && draft.branchKnown && <p className="cc-notice" data-tone="warning">
            {t("请保留全部限制及未决风险。", "Keep every restriction and unresolved risk.", "請保留全部限制及未決風險。", "모든 제한과 미해결 위험을 유지하세요.", "すべての制限と未解決のリスクを残してください。")}
          </p>}
          <button type="button" className="cc-button" data-triage-draft-preview-short disabled={pending || compact.blocked}
            onClick={() => setPreview({ kind: "bring", snapshot: draft, omit, original: originalInput })}>
            {t("预览精简稿", "Preview short draft", "預覽精簡稿", "요약 초안 미리 보기", "短縮版をプレビュー")}
          </button>
        </div>
      </details>
      <button type="button" className="cc-button" ref={trigger} data-triage-draft-preview disabled={pending || !draft.branchKnown}
        onClick={() => setPreview({ kind: "bring", snapshot: draft, omit: full, original: originalInput })}>
        {t("预览带入新对话", "Preview in a new conversation", "預覽帶入新對話", "새 대화로 가져오기 미리 보기", "新しい会話への引き継ぎをプレビュー")}
      </button>
      {comparison && <section className="cc-stack" data-triage-draft-comparison>
        {originalInput && <div>
          <strong>{t("原对话未发内容", "Unsent in original chat", "原對話未發內容", "기존 대화의 미전송 내용", "元の会話の未送信内容")}</strong>
          <p style={pre}>{originalInput}</p>
        </div>}
        {prior && <div>
          <strong>{t("正在编辑的草稿", "Current unsent draft", "正在編輯的草稿", "편집 중인 초안", "編集中の下書き")}</strong>
          <p style={pre}>{prior}</p>
        </div>}
        {comparison.map(({ line, status }) => <div key={line.id} data-triage-draft-diff={status}>
          <strong>{status === "conflict" ? t("可能冲突", "Possible conflict", "可能衝突", "충돌 가능성", "矛盾の可能性")
            : status === "new" ? t("新增", "New", "新增", "추가", "追加") : t("相同", "Unchanged", "相同", "동일", "同じ")}</strong> · {line.text}
        </div>)}
        <p className="cc-notice">{t("仅将以上选中的纯文本放入独立新对话。已有草稿保持原样，不会拼接。",
          "Only the selected plain text goes into a separate conversation. Existing drafts stay intact.",
          "僅將以上選取的純文字放入獨立新對話。現有草稿保持原樣，不會拼接。",
          "선택한 일반 텍스트만 새 대화로 가져옵니다. 기존 초안은 그대로 남습니다.",
          "選んだテキストだけを新しい会話に引き継ぎます。既存の下書きはそのまま残ります。")}</p>
        <div className="cc-row">
          <button type="button" className="cc-primary" ref={confirmRef} data-triage-draft-confirm onClick={confirm}>
            {t("确认带入", "Confirm transfer", "確認帶入", "가져오기 확인", "引き継ぎを確定")}
          </button>
          <button type="button" className="cc-button" data-triage-draft-cancel onClick={closePreview}>{cancel}</button>
        </div>
      </section>}
      <small>{t("新对话仅在本页编辑。未发送，工具、检索和发送均关闭。离开后草稿不保存。",
        "New conversations are editable here only. Unsent. Tools, retrieval and sending are disabled. Drafts expire on leaving.",
        "新對話僅在本頁編輯。未送出，工具、檢索和傳送均關閉。離開後草稿不儲存。",
        "이 페이지에서만 편집할 수 있습니다. 미전송 상태로 도구, 검색, 전송은 꺼져 있습니다. 나가면 초안은 저장되지 않습니다.",
        "このページだけで編集できます。未送信で、ツール、検索、送信は無効です。ページを離れると下書きは保存されません。")}</small>
      {editor && <section className="cc-stack" data-triage-draft-conversation={editor.conversation.id}>
        {editors.length > 1 && <label>{t("切换草稿", "Switch draft", "切換草稿", "초안 전환", "下書きを切り替え")}
          <select value={index} disabled={pending} onChange={event => {
            focusAfter.current = true;
            setIndex(Number(event.target.value));
            setPreview(undefined);
          }}>
            {editors.map((item, i) => <option key={item.conversation.id} value={i}>{i + 1}</option>)}
          </select>
        </label>}
        <label className="cc-stack">
          <strong>{t("新对话 · 未发送", "New conversation · unsent", "新對話 · 未送出", "새 대화 · 미전송", "新しい会話 · 未送信")} {index + 1}</strong>
          <textarea ref={editorRef} rows={7} data-triage-draft-editor value={prior} readOnly={pending}
            onKeyDown={event => { if (event.key !== "Escape") event.stopPropagation(); }}
            onBlur={event => selections.current.set(index, [event.target.selectionStart, event.target.selectionEnd])}
            onChange={event => updateEditor(editConversation(editor, event.target.value, event.target.selectionStart))} />
        </label>
        {prior && <details>
          <summary>{t("逐句核对来源", "Check sources by sentence", "逐句核對來源", "문장별 출처 확인", "文ごとの出典を確認")}</summary>
          {conversationParagraphs(editor).map(({ start, text, line }) => text && <div className="cc-row" key={start}>
            <span>{text}</span>{!line ? <small>{manual}</small> : expired.has(line.id) ? <small>{review}</small> : source(line)}
          </div>)}
        </details>}
        {editor.transfer && <button type="button" className="cc-button" data-triage-draft-undo disabled={pending}
          onClick={() => setPreview({ kind: "undo", inspected: prior })}>
          {t("撤回本次带入", "Undo this transfer", "撤回本次帶入", "가져오기 취소", "引き継ぎを取り消す")}
        </button>}
        {undo && <div className="cc-stack" data-triage-draft-undo-preview>
          {undo.changed && <p className="cc-notice" data-tone="warning">
            {t("草稿有改动。仅撤回未改写的段落。", "Draft edited. Only untouched paragraphs will be removed.",
              "草稿有改動。僅撤回未改寫的段落。", "초안이 바뀌었습니다. 수정하지 않은 문단만 삭제됩니다.", "下書きが変更されました。未編集の段落だけを削除します。")}
          </p>}
          {undo.removed.map((text, i) => <p key={i}>− {text}</p>)}
          <strong>{t("撤回后保留", "Kept after undo", "撤回後保留", "취소 후 유지", "取り消し後に残る内容")}</strong>
          <p style={pre}>{undo.remaining || t("空白草稿", "Empty draft", "空白草稿", "빈 초안", "空の下書き")}</p>
          <div className="cc-row">
            <button type="button" className="cc-primary" ref={confirmRef} data-triage-draft-undo-confirm onClick={confirm}>
              {t("确认撤回", "Confirm undo", "確認撤回", "취소 확인", "取り消しを確定")}
            </button>
            <button type="button" className="cc-button" data-triage-draft-cancel onClick={closePreview}>{cancel}</button>
          </div>
        </div>}
      </section>}
    </section>
  );
}
