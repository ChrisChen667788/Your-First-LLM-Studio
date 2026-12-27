"use client";

import { useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import {
  makeChoiceProgress,
  maxChoiceProgressBytes,
  nextOpenTask,
  previewChoiceProgress,
  restoreChecked,
  type ProgressContext,
  type ProgressPreview,
} from "./choice-progress";
import css from "./ChoiceReview.module.css";

type Props = {
  context: ProgressContext;
  done: ReadonlySet<string>;
  apply: (checked: Map<string, string>) => void;
  jump: (ordinal: number) => void;
};

export function ChoiceProgress({ context, done, apply, jump }: Props) {
  const t = useInterfaceText();
  const [state, setState] = useState<
    "idle" | "reading" | "saving" | "saved" | "bad" | "unavailable" | "restored" | "cleared"
  >("idle");
  const [preview, setPreview] = useState<ProgressPreview>();
  const readButton = useRef<HTMLButtonElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const ticket = useRef(0);
  useEffect(
    () => () => {
      ticket.current++;
    },
    [],
  );
  const next = nextOpenTask(context.queue, done);

  async function start(file?: File) {
    const id = ++ticket.current;
    const active = () => ticket.current === id;
    setPreview(undefined);
    if (!globalThis.crypto?.subtle) {
      setState("unavailable");
      return;
    }
    setState(file ? "reading" : "saving");
    try {
      if (file) {
        if (!file.size || file.size > maxChoiceProgressBytes) throw Error();
        const bytes = await file.arrayBuffer();
        if (!active()) return;
        const data = await previewChoiceProgress(
          new TextDecoder("utf-8", { fatal: true }).decode(bytes),
          context,
          done,
          active,
        );
        if (!active()) return;
        setPreview(data);
        setState("idle");
      } else {
        const data = await makeChoiceProgress(context, done, active);
        if (!active()) return;
        const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
        const el = document.createElement("a");
        el.download = "private-choice-progress.json";
        el.href = url;
        el.click();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        setState("saved");
      }
    } catch {
      if (active()) setState(file ? "bad" : "unavailable");
    }
  }
  const dismiss = () => {
    ticket.current++;
    setState("idle");
    setPreview(undefined);
    readButton.current?.focus();
  };
  const title = t("本机复查进度", "Private review progress", "本機複核進度", "로컬 검토 진행 상황", "ローカルの確認状況");
  const pick = t("读取进度", "Read progress", "讀取進度", "진행 상황 읽기", "進捗を読み込む");
  const busy = state === "reading" || state === "saving";
  return (
    <div role="group" className={css.section + " " + css.note} aria-label={title} data-review-progress="">
      <strong>{title}</strong>
      <p>
        {t(
          "文件只存任务序号、数量和加盐摘要。反复猜测仍可能识别材料，请私人保管。恢复时需使用同一报告、必保项和复查队列。",
          "Only task numbers, counts and salted digests are saved. Repeated guesses may identify material. Keep this file private. Restore with the same report, requirements and queue.",
          "檔案只存任務序號、數量和加鹽摘要。反覆猜測仍可能識別材料，請私人保管。還原須使用相同報告、必保項和複核佇列。",
          "문항 번호, 개수, 솔트가 적용된 요약값만 저장합니다. 반복 추측으로 자료가 식별될 수 있으니 비공개로 보관하세요. 같은 보고서·필수 항목·대기열에서 복원하세요.",
          "保存するのはタスク番号、件数、ソルト付き要約値です。繰り返し推測されると資料が特定される可能性があります。非公開で保管し、同じレポート、必須項目、確認順で復元してください。",
        )}
      </p>
      <div className={css.toolbar}>
        <button
          type="button"
          className="analysis-action"
          disabled={busy}
          data-progress-save=""
          onClick={() => void start()}
        >
          {t("保存私人进度", "Save private progress", "保存私人進度", "개인 진행 상황 저장", "非公開の進捗を保存")}
        </button>
        <button
          type="button"
          className="analysis-action"
          ref={readButton}
          data-progress-open=""
          onClick={() => fileInput.current?.click()}
        >
          {pick}
        </button>
        <input
          hidden
          type="file"
          accept=".json,application/json"
          ref={fileInput}
          aria-label={pick}
          data-progress-file=""
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void start(file);
          }}
        />
        <button
          type="button"
          className="analysis-action"
          data-progress-clear=""
          disabled={!busy && state === "idle" && !preview && !done.size}
          onClick={() => {
            dismiss();
            apply(new Map());
            setState("cleared");
          }}
        >
          {t(
            "清除本页勾选和预览",
            "Clear marks and preview",
            "清除本頁勾選和預覽",
            "체크 및 미리 보기 지우기",
            "チェックとプレビューを消去",
          )}
        </button>
      </div>
      {state === "bad" && (
        <p role="alert">
          {t(
            "无法读取进度。请选用 4 KiB 以内的私人进度文件，不要选匿名计数。",
            "Invalid file. Choose a private progress file up to 4 KiB, not anonymous counts.",
            "無法讀取。請選 4 KiB 內的私人進度檔，請勿選匿名計數。",
            "4 KiB 이하의 개인 진행 파일을 선택하세요. 익명 집계는 읽을 수 없습니다.",
            "4 KiB 以下の非公開進捗ファイルを選択してください。匿名集計は読み込めません。",
          )}
        </p>
      )}
      {state === "unavailable" && (
        <p role="alert">
          {t(
            "此环境无法核对摘要。",
            "Digest verification unavailable here.",
            "此環境無法核對摘要。",
            "이 환경에서는 요약값을 확인할 수 없습니다.",
            "この環境では要約を検証できません。",
          )}
        </p>
      )}
      {preview?.status === "scope" && (
        <p role="alert" data-progress-conflict="scope">
          {t(
            "报告、场景或条件不符。已保留当前勾选。",
            "Report, scenario or settings differ. Current marks are unchanged.",
            "報告、情境或條件不符。已保留目前勾選。",
            "보고서·상황·설정이 다릅니다. 현재 체크를 유지합니다.",
            "レポート、場面または条件が異なります。現在のチェックを保持しました。",
          )}
        </p>
      )}
      {preview?.status === "queue" && (
        <p role="alert" data-progress-conflict="queue">
          {t(
            "队列或文件已变。先还原原有必保项和逐题试算，再读取原文件。",
            "Queue or file changed. Restore the same requirements and task trials, then reopen the original file.",
            "佇列或檔案已變。請先還原原有必保項與逐題試算，再讀取原檔。",
            "대기열이나 파일이 변경되었습니다. 같은 필수 항목과 문항별 계산을 복원한 뒤 원본 파일을 여세요.",
            "確認順またはファイルが変わりました。元の必須項目と設問の試算を再現し、元のファイルを読み込んでください。",
          )}
        </p>
      )}
      <div role="status" data-progress-state={state}>
        {busy
          ? t("正在核对…", "Checking…", "正在核對…", "확인 중…", "確認中…")
          : state === "saved"
            ? t(
                "已生成进度文件。",
                "Progress file created.",
                "已產生進度檔。",
                "진행 파일을 만들었습니다.",
                "進捗ファイルを作成しました。",
              )
            : state === "cleared"
              ? t(
                  "本页勾选已清空。",
                  "Marks cleared on this page.",
                  "本頁勾選已清空。",
                  "페이지 체크를 지웠습니다.",
                  "このページのチェックを消去しました。",
                )
              : state === "restored"
                ? t(
                    "已恢复勾选。原判不变。",
                    "Marks restored. Original decision unchanged.",
                    "已還原勾選。原判不變。",
                    "체크를 복원했습니다. 기존 판단은 유지됩니다.",
                    "チェックを復元しました。元の判定は変わりません。",
                  )
                : null}
        {preview?.status === "matched" && (
          <div data-progress-preview="">
            <strong>
              {t(
                "恢复预览 · 当前 → 文件",
                "Preview · current → file",
                "還原預覽 · 目前 → 檔案",
                "복원 미리 보기 · 현재 → 파일",
                "復元プレビュー · 現在 → ファイル",
              )}{" "}
              · {done.size} → {preview.checked.length} / {preview.total}
            </strong>
            <p>
              {t("新增 / 撤销勾选", "Marks added / removed", "新增 / 撤銷勾選", "체크 추가 / 해제", "追加 / 解除")} ·{" "}
              {preview.additions} / {preview.removals}
            </p>
            <p>
              {t("文件中已查任务", "Checked in file", "檔案中已查任務", "파일의 확인 항목", "ファイルの確認済み項目")} ·{" "}
              {preview.checked.map((n) => "#" + n).join(", ") || "—"}
            </p>
          </div>
        )}
      </div>
      {preview?.status === "matched" && (
        <div className={css.toolbar}>
          <button
            type="button"
            className="analysis-action"
            data-progress-apply=""
            onClick={() => {
              try {
                const restored = restoreChecked(preview, context.queue);
                dismiss();
                apply(restored);
                setState("restored");
              } catch {
                dismiss();
                setState("bad");
              }
            }}
          >
            {t(
              "确认替换本页勾选",
              "Replace current marks",
              "確認取代本頁勾選",
              "현재 체크 바꾸기",
              "現在のチェックを置き換える",
            )}
          </button>
          <button type="button" className="analysis-action" data-progress-cancel="" onClick={dismiss}>
            {t("保留当前", "Keep current marks", "保留目前勾選", "현재 체크 유지", "現在のチェックを保持")}
          </button>
        </div>
      )}
      {next ? (
        <button className="analysis-action" type="button" data-progress-next="" onClick={() => jump(next)}>
          {t(
            "定位首个未查任务",
            "Go to first unchecked task",
            "定位第一個未查任務",
            "첫 미확인 작업으로 이동",
            "最初の未確認タスクへ",
          )}{" "}
          · #{next}
        </button>
      ) : (
        <p>
          {t(
            "队列已全部查看。",
            "Queue fully reviewed.",
            "佇列已全部檢視。",
            "대기열 검토 완료.",
            "全項目を確認済みです。",
          )}
        </p>
      )}
    </div>
  );
}
