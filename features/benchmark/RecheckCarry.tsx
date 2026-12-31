"use client";
import { useState, useRef, useEffect } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { saveLocal } from "./PortableQueue";
import { scrubRules, validRules } from "./recheck-rules";
import {
  canTransferRules,
  reviewCounts,
  saveBinding,
  bindingFor,
  readBinding,
  bindingChanges,
  readReviewFile,
  type Inputs,
} from "./recheck-review";
import type { Alias } from "./recheck-config";
import type { ReviewGrades } from "./recheck-types";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./Recheck.module.css";
import pane from "./PortableReview.module.css";

type Props = {
  inputs: Inputs;
  rules: string;
  links: Alias[];
  grades: ReviewGrades;
  onRules: (raw: string) => void;
};
export function RecheckCarry({ inputs, rules, links, grades, onRules }: Props) {
  const t = useInterfaceText();
  const canSave = validRules(rules);
  const [exact, select] = useState<string>();
  const [message, notify] = useState("");
  const [draft, setDraft] = useState<string>();
  const [matches, matched] = useState<boolean>();
  const id = useRef(0),
    file = useRef<HTMLInputElement>(null),
    mode = useRef(""),
    status = useRef<HTMLDivElement>(null),
    focus = useFocusAfterAction(status);
  useEffect(
    () => () => {
      id.current++;
    },
    [],
  );
  const mask = scrubRules(rules);
  const safe = canSave && canTransferRules(rules);
  const raw = canSave && safe && exact === rules ? rules : mask;
  const counts = reviewCounts(inputs, grades);
  const fail = t(
    "未能核对，请检查文件及版本。",
    "Check the file and version.",
    "無法核對，請檢查檔案與版本。",
    "파일과 버전을 확인하세요.",
    "ファイルとバージョンを確認してください。",
  );
  function result(s: string, ok?: boolean) {
    matched(ok);
    notify(s);
    focus();
  }
  function choose(kind: string) {
    mode.current = kind;
    file.current?.click();
  }
  async function read(f: File) {
    const n = ++id.current,
      kind = mode.current;
    setDraft(undefined);
    try {
      const text = (await readReviewFile(f)).replace(/^\uFEFF/, "");
      if (n !== id.current) return;
      if (kind === "rules") {
        if (!validRules(text) || !canTransferRules(text)) throw Error();
        setDraft(text);
        result(
          t(
            "先核对规则内容，确认后替换。",
            "Check these rules before applying.",
            "請先核對規則再替換。",
            "규칙을 확인한 후 적용하세요.",
            "内容を確認してから適用してください。",
          ),
        );
      } else {
        const expected = await readBinding(text);
        const current = await bindingFor(inputs, canSave ? rules : "", links);
        const labels = {
          A: "A",
          B: "B",
          configA: t("请求 A", "Request A", "請求 A", "요청 A", "リクエスト A"),
          configB: t("请求 B", "Request B", "請求 B", "요청 B", "リクエスト B"),
          rules: t("判据", "Rules", "判準", "규칙", "ルール"),
          aliases: t("别名", "Aliases", "別名", "별칭", "別名"),
        };
        const changed = bindingChanges(expected, current);
        if (n !== id.current) return;
        result(
          changed.length
            ? t("不一致或缺失", "Changed or missing", "不同或缺少", "변경 또는 누락", "相違または不足") +
                " · " +
                changed.map((k) => labels[k]).join(" / ")
            : t(
                "原件与判据一致。仍需自行核实来源。",
                "Files and rules match. Verify origin separately.",
                "原件與判準一致。來源仍需另行核實。",
                "원본과 규칙 일치. 출처는 별도 확인이 필요합니다.",
                "原本とルールが一致しました。出所は別途ご確認ください。",
              ),
          !changed.length,
        );
      }
    } catch {
      if (n === id.current) result(fail, false);
    }
  }
  async function download(kind: "link" | "counts" | "rules") {
    const n = ++id.current;
    try {
      const content =
        kind === "link"
          ? await saveBinding(await bindingFor(inputs, rules, links))
          : kind === "rules"
            ? raw
            : counts;
      if (n !== id.current || !content) return;
      saveLocal(content, "tool-" + kind + ".json");
      result(t("已请求下载", "Download requested", "已要求下載", "다운로드 요청됨", "ダウンロードを開始しました"));
    } catch {
      if (n === id.current) result(fail, false);
    }
  }
  const action = "analysis-action";
  return (
    <details data-review-carry="" className={pane.panel}>
      <summary>
        {t(
          "本机复用与隐私导出",
          "Reuse and private exports",
          "本機重用與隱私匯出",
          "로컬 재사용 및 내보내기",
          "ローカルでの再利用と書き出し",
        )}
      </summary>
      <p>
        {t(
          "汇总仅含阶段和计数。换模型可继续用同一套判据。",
          "Summary includes stage counts only. Reuse the same rules for another model.",
          "彙總僅含階段和計數。換模型可沿用判準。",
          "요약에는 단계별 건수만 포함됩니다. 다른 모델에도 규칙을 적용할 수 있습니다.",
          "集計には段階別の件数のみを含めます。別のモデルにもルールを再利用できます。",
        )}
      </p>
      <pre data-review-counts="" tabIndex={0} dir="ltr">
        {counts}
      </pre>
      <button className={action} type="button" data-review-export="" onClick={() => void download("counts")}>
        {t("下载计数", "Download counts", "下載計數", "건수 다운로드", "集計を保存")}
      </button>
      {canSave && (
        <details className={pane.panel} data-review-template="">
          <summary>
            {t("预览复核任务", "Preview review task", "預覽核對任務", "작업 미리보기", "確認タスクをプレビュー")}
          </summary>
          <p>
            {t(
              "默认导出占位草稿。补齐名称与判据并移除 draft 后再用。",
              "Default export is a template. Fill in names and checks and remove draft before reuse.",
              "預設匯出佔位草稿，補齊名稱與判準並移除 draft 再使用。",
              "기본값은 초안입니다. 이름과 규칙을 채우고 draft를 삭제하세요.",
              "既定は下書きです。名前と条件を補い、draft を削除してください。",
            )}
          </p>
          <label className={css.check}>
            <input
              data-review-exact=""
              type="checkbox"
              disabled={!safe}
              checked={exact === rules && safe}
              onChange={(e) => select(e.currentTarget.checked ? rules : undefined)}
            />
            {t(
              "仅自用，保留判据中的实际参数",
              "For personal use, keep actual values in rules",
              "僅自用，保留判準內的實際參數",
              "개인용으로 규칙의 실제 값 유지",
              "自分用にルールの実際の値を保持",
            )}
          </label>
          {!safe && (
            <p>
              {t(
                "含敏感字段，只允许草稿。",
                "Sensitive fields. Template only.",
                "含敏感欄位，只允許草稿。",
                "민감한 필드로 초안만 허용됩니다.",
                "機密項目があるため下書きのみです。",
              )}
            </p>
          )}
          <pre data-review-rule-preview="" tabIndex={0} dir="auto">
            {raw}
          </pre>
          <button
            className={action}
            type="button"
            data-review-save-rules=""
            onClick={() => void download("rules")}
          >
            {t("下载预览内容", "Save preview", "下載預覽內容", "미리보기 저장", "プレビューを保存")}
          </button>
        </details>
      )}
      <p>
        {t(
          "跨页复核时，重选原件并套用原判据，再核对关联文件。关联文件只含摘要，不能恢复原文或授权。",
          "Reopen the originals and apply the same rules before checking a link file. It stores digests only, with no content or permissions.",
          "跨頁時重選原件與原判準，再核對關聯檔。僅含摘要，不含原文或授權。",
          "원본과 규칙을 다시 연 후 연결 파일을 확인하세요. 해시만 포함되며 원문이나 권한은 없습니다.",
          "原本とルールを開いてから照合してください。照合ファイルはハッシュのみで本文や権限を含みません。",
        )}
      </p>
      <div className={css.buttons}>
        <input
          type="file"
          hidden
          ref={file}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void read(f);
          }}
        />
        <button type="button" className={action} data-review-load-rules="" onClick={() => choose("rules")}>
          {t("导入判据", "Import rules", "匯入判準", "규칙 가져오기", "ルールを開く")}
        </button>
        <button
          type="button"
          className={action}
          data-review-link=""
          disabled={!canSave}
          onClick={() => void download("link")}
        >
          {t("保存关联文件", "Save link file", "儲存關聯檔", "연결 파일 저장", "照合ファイルを保存")}
        </button>
        <button type="button" className={action} data-review-verify="" onClick={() => choose("link")}>
          {t("核对关联文件", "Verify link file", "核對關聯檔", "연결 파일 확인", "照合ファイルを確認")}
        </button>
      </div>
      <div ref={status} role="status" data-review-match={matches} tabIndex={-1}>
        {message}
      </div>
      {draft && (
        <>
          <pre tabIndex={0} dir="auto">
            {draft}
          </pre>
          <div className={css.buttons}>
            <button
              type="button"
              className={action}
              data-review-apply-rules=""
              onClick={() => {
                onRules(draft);
                setDraft(undefined);
                result(t("已应用", "Applied", "已套用", "적용됨", "適用しました"));
              }}
            >
              {t("应用判据", "Apply rules", "套用判準", "규칙 적용", "ルールを適用")}
            </button>
            <button
              type="button"
              className={action}
              data-review-discard=""
              onClick={() => {
                setDraft(undefined);
                result(t("已取消", "Cancelled", "已取消", "취소됨", "キャンセルしました"));
              }}
            >
              {t("取消", "Cancel", "取消", "취소", "キャンセル")}
            </button>
          </div>
        </>
      )}
    </details>
  );
}
