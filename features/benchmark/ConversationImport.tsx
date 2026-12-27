"use client";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import {
  conversationExample,
  parseConversationInput,
  readConversationFile,
  type ConversationProblem,
} from "./conversation-input";
import type { UpgradePack } from "./upgrade-planner";
import type { LoadedConversation } from "./conversation-view";
import { ConversationQuestions } from "./ConversationQuestions";
import { conversationProblem } from "./conversation-copy";
import styles from "./AnswerContract.module.css";
import local from "./ArchiveReview.module.css";

type Props = { busy: boolean; draft: boolean; handoff: (pack: UpgradePack) => boolean };
export default function ConversationImport(props: Props) {
  const t = useInterfaceText();
  const [open, setOpen] = useState(false);
  // A keyboard user can open the native disclosure before the lazy module hydrates.
  const syncOpen = useCallback((node: HTMLDetailsElement | null) => {
    if (node?.open) setOpen(true);
  }, []);
  return (
    <details ref={syncOpen} className="analysis-pane" data-conversation-import onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">
        {t(
          "从本地对话挑选问题",
          "Pick questions from local chats",
          "從本機對話挑選問題",
          "로컬 대화에서 질문 선택",
          "ローカルの会話から質問を選択",
        )}
      </summary>
      {open && <ImportBody {...props} />}
    </details>
  );
}
function ImportBody({ busy, draft, handoff }: Props) {
  const t = useInterfaceText();
  const [loaded, setLoaded] = useState<{ data: LoadedConversation; key: number }>();
  const [pending, setPending] = useState<File | "example">();
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<ConversationProblem>();
  const ticket = useRef(0);
  const example = useRef<HTMLButtonElement>(null);
  useEffect(
    () => () => {
      ticket.current++;
    },
    [],
  );
  function cancel() {
    ticket.current++;
    setPending(undefined);
    setReading(false);
    setProblem(undefined);
  }
  async function load(next: File | "example") {
    const key = ++ticket.current;
    setReading(true);
    setPending(undefined);
    setProblem(undefined);
    try {
      const data =
        next === "example" ? parseConversationInput(conversationExample) : await readConversationFile(next);
      if (ticket.current !== key) return;
      if (!data.ok) setProblem(data.problem);
      else if (!data.rows.length) setProblem("empty");
      else setLoaded({ data, key });
    } catch {
      if (ticket.current === key) setProblem("encoding");
    } finally {
      if (ticket.current === key) setReading(false);
    }
  }
  function request(next: File | "example") {
    if (loaded) {
      cancel();
      setPending(next);
    } else void load(next);
  }
  return (
    <div className={styles.body}>
      <p>
        {t(
          "只在本页提取你的提问，忽略历史回答。先用虚构示例熟悉流程。收起会清除本次导入和选择。",
          "Only your questions are extracted in this tab. Past answers are ignored. Try a fictional example first. Closing clears the import and selection.",
          "僅在此頁擷取你的提問，忽略歷史回答。可先試用虛構範例。收合會清除本次匯入與選擇。",
          "이 탭에서 질문만 추출하며 이전 답변은 제외합니다. 가상 예시를 먼저 사용해 보세요. 닫으면 가져온 내용과 선택이 지워집니다.",
          "このページで自分の質問だけを抽出し、過去の回答は除きます。架空の例で試せます。閉じると読み込み内容と選択を消去します。",
        )}
      </p>
      <div className={styles.flex}>
        <button
          type="button"
          data-conversation-example
          ref={example}
          className="analysis-action"
          disabled={busy || reading || !!pending}
          onClick={() => request("example")}
        >
          {t("试用本地示例", "Try local example", "試用本機範例", "로컬 예시 사용", "ローカルの例を試す")}
        </button>
        <LocalFilePicker
          className={local.filePicker}
          label={t("选择对话文件", "Choose chat file", "選取對話檔", "대화 파일 선택", "会話ファイルを選択")}
          accept=".json,.jsonl,.ndjson,application/json"
          disabled={busy || reading || !!pending}
          onFiles={(files) => request(files[0])}
        />
        <span>JSON / JSONL · ≤ 4 MiB</span>
        {reading && (
          <button type="button" className="analysis-action" data-conversation-cancel onClick={cancel}>
            {t("取消读取", "Cancel reading", "取消讀取", "읽기 취소", "読込を中止")}
          </button>
        )}
        {loaded && (
          <button
            type="button"
            className="analysis-action"
            data-conversation-clear
            onClick={() => {
              cancel();
              setLoaded(undefined);
              requestAnimationFrame(() => example.current?.focus());
            }}
          >
            {t("清除对话", "Clear chats", "清除對話", "대화 지우기", "会話を消去")}
          </button>
        )}
      </div>
      {pending && (
        <div className={styles.delta}>
          <p role="status">
            {t(
              "读取成功后会替换当前对话、编辑和选择。",
              "A successful import will replace these chats, edits and selections.",
              "讀取成功後將取代目前對話、編輯與選擇。",
              "성공하면 기존 대화, 수정, 선택이 교체됩니다.",
              "読み込みに成功すると今の会話、編集、選択を置き換えます。",
            )}
          </p>
          <div className={styles.flex}>
            <button
              type="button"
              data-conversation-replace
              className="analysis-action"
              disabled={busy}
              onClick={() => void load(pending)}
            >
              {t("确认替换", "Replace chats", "確認取代", "교체 확인", "置き換える")}
            </button>
            <button type="button" data-conversation-keep className="analysis-action" onClick={cancel}>
              {t("保留当前对话", "Keep current chats", "保留目前對話", "기존 대화 유지", "現在の会話を保持")}
            </button>
          </div>
        </div>
      )}
      {problem && (
        <div className={styles.error} role="alert">
          {conversationProblem(problem, t)}{" "}
          {loaded &&
            t(
              "已保留原对话和选择。",
              "Previous chats and selections kept.",
              "已保留原對話和選擇。",
              "이전 대화와 선택을 유지합니다.",
              "前の会話と選択を保持しました。",
            )}
        </div>
      )}
      {loaded && (
        <ConversationQuestions
          key={loaded.key}
          data={loaded.data}
          busy={busy || reading || !!pending}
          draft={draft}
          handoff={handoff}
        />
      )}
    </div>
  );
}
