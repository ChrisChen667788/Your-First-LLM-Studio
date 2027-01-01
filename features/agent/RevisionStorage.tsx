import { useEffect, useState } from "react";
import type { ReviewDeskProps } from "./RevisionDesk";
import type { RevisionWords } from "./revision-copy";
import { bandReport, affected, revoke, type Sheet } from "./revision-ledger";
import { findingConflict } from "./finding-record";
import { mismatch } from "./statement-record";
import { compareChanges } from "./movement-progress";
import { conflictFields } from "./revision-review";
import { bookKey, unpack } from "./workload-book";
import css from "./Continuation.module.css";
import ui from "./Adoption.module.css";

export function RevisionStorage({
  book,
  sheet,
  sample,
  busy,
  receipt,
  raw,
  categories,
  onWrite,
  onBack,
  c,
}: ReviewDeskProps & { sheet: Sheet; c: RevisionWords }) {
  const { t } = c;
  const [compare, set] = useState<string | null | undefined>();
  const [erase, preview] = useState<string>();
  const [share, inspect] = useState<string>();
  const key = !sample && receipt ? bookKey(receipt.binding) : undefined;
  useEffect(() => {
    if (!key) return;
    const changed = (e: StorageEvent) => {
      if ((e.key === key || e.key === null) && e.newValue !== raw) set(e.newValue);
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [key, raw]);
  function snapshot() {
    if (!key) return true;
    try {
      const data = localStorage.getItem(key);
      if (data === raw) return true;
      set(data);
    } catch {
      set(null);
    }
    return false;
  }
  const fields = {
    batch: t(
      "整批分组或舍入规则变动，请重查相关小计、引用和选型",
      "Batch grouping or rounding changed. Recheck subtotals, references and the decision.",
      "整批分組或捨入規則有變，請重查小計、引用與選型",
      "그룹 또는 반올림 변경. 소계, 인용 및 선택을 다시 확인하세요.",
      "集計範囲または丸めが変更されました。小計・参照・選定を要確認",
    ),
    time: t("资料生效时间", "Effective dates", "資料生效時間", "적용 시점", "適用時期"),
    range: t("字段范围", "Selected fields", "欄位範圍", "필드 범위", "対象範囲"),
    sources: t("核对资料", "Sources", "核對資料", "근거 자료", "照合資料"),
    result: t("错误归因", "Attribution", "錯誤歸因", "오류 원인", "原因判定"),
    graph: c.versions,
    head: c.branch,
    review: c.why,
    cost: c.pages[1],
    origin: c.originTitle,
  };
  const diff = () => {
    try {
      const other = compare ? unpack(compare, book.binding, categories) : undefined;
      const parts = conflictFields(
        sheet,
        other?.sheets?.find((v) => v.job === sheet.job),
      );
      const dispute = findingConflict(sheet.basis, other?.sheets?.find((v) => v.job === sheet.job)?.basis);
      if (dispute) {
        const label = (key?: string) =>
          key === "quote"
            ? t("引用", "Quote", "引述", "인용", "引用")
            : key === "claim"
              ? t("采纳", "Adopted", "採納", "채택", "採用")
              : t("未定", "Open", "未定", "보류", "保留");
        return (
          <span data-fd-conflict="">
            {dispute.scope
              ? t(
                  "两窗的答卷或交付范围不同，请重选。",
                  "Answer or scope differs. Reselect it.",
                  "兩窗的答卷或交付範圍不同，請重選。",
                  "답변 또는 제출 범위가 다릅니다. 다시 선택하세요.",
                  "回答または提出範囲が異なります。再選択してください。",
                )
              : [
                  dispute.side?.toUpperCase(),
                  dispute.round === "first"
                    ? t("首答", "First", "首答", "첫 답변", "初回")
                    : t("补答", "Follow-up", "補答", "추가 답변", "追加"),
                  "#" + ((dispute.index ?? 0) + 1),
                  label(dispute.left) + " / " + label(dispute.right),
                ].join(" · ")}{" "}
            {t(
              "请复查对应交付行、擅改次数和换模判断。",
              "Review the delivery row, unauthorized changes and model choice.",
              "請複查交付列、擅改次數與換模判斷。",
              "제출 행, 무단 변경 수, 모델 선택을 확인하세요.",
              "提出行、無断変更件数、モデル選定を確認してください。",
            )}
          </span>
        );
      }
      const conflict = mismatch(sheet.basis, other?.sheets?.find((v) => v.job === sheet.job)?.basis);
      if (conflict) {
        const pos = (n?: number) => (n === undefined ? "—" : "#" + (n + 1));
        return (
          <span data-st-conflict="">
            {conflict.scope
              ? t(
                  "原话或引用范围已变，请重选原件。",
                  "Sources or scope changed. Reselect originals.",
                  "原話或引用範圍改變，請重選原件。",
                  "원문 또는 범위 변경. 원본을 다시 선택하세요.",
                  "原文か範囲が変更されました。原本を再選択してください。",
                )
              : t(
                  "两窗对同一材料的核实不同",
                  "Reviews differ for the same sources",
                  "兩個視窗的核實不同",
                  "동일 자료의 검토 결과가 다릅니다",
                  "同じ資料の判断が異なります",
                )}
            {conflict.at !== undefined && (
              <bdi>
                {" "}
                {pos(conflict.at)} · {t("本页", "Here", "本頁", "현재", "現在")} → {pos(conflict.left)} ·{" "}
                {t("另一窗口", "Other window", "另一視窗", "다른 창", "別画面")} → {pos(conflict.right)}
              </bdi>
            )}{" "}
            {t(
              "请重查所指明细的数量、分组汇总和换模判断。",
              "Review affected quantities, group totals and model choice.",
              "請重查數量、分組合計和換模判斷。",
              "관련 수량과 소계, 모델 선택을 재검토하세요.",
              "対象数量、小計とモデル選定を再確認してください。",
            )}
          </span>
        );
      }
      const change = compareChanges(sheet.basis, other?.sheets?.find((v) => v.job === sheet.job)?.basis);
      if (change) {
        const desc = (entry: typeof change.left) => {
          if (!entry) return "—";
          return (
            (entry.action === "withdraw"
              ? t("撤回", "Withdrawal", "撤回", "철회", "撤回")
              : entry.action === "edit"
                ? t("修改", "Edit", "修訂", "수정", "変更")
                : t("变更", "Change", "變更", "변경", "更新")) +
            (entry.parent !== undefined ? " ← #" + (entry.parent + 1) : "")
          );
        };
        return (
          <span data-mv-conflict="">
            {t(
              "变更依据冲突。请复核期末、引用和后续单据。",
              "Change records differ. Recheck closing items, citations and dependents.",
              "變更依據衝突。請複核期末、引用與後續單據。",
              "변경 근거 충돌. 기말·인용·후속 내역 확인",
              "変更の根拠が不一致。期末・参照・後続明細を再確認",
            )}
            {change.index !== undefined && (
              <bdi>
                {" "}
                #{change.index + 1} · {t("本页", "Here", "本頁", "현재", "現在")} {desc(change.left)} ·{" "}
                {t("另一窗口", "Other window", "另一視窗", "다른 창", "別画面")} {desc(change.right)} ·{" "}
                {t("影响", "Affected", "影響", "영향", "影響")}{" "}
                {change.affected?.map((i) => "#" + (i + 1)).join(", ")}
              </bdi>
            )}
          </span>
        );
      }
      return (
        (Object.keys(fields) as (keyof typeof fields)[])
          .filter((k) => parts[k])
          .map((k) => fields[k])
          .join(" · ") || c.title
      );
    } catch {
      return c.invalid;
    }
  };
  const disk = raw === null ? undefined : unpack(raw, book.binding, categories);
  const plan = erase && sheet.head === erase ? affected(sheet, erase) : undefined;
  const refs = (book.sheets ?? []).filter((s) =>
    s.drafts.some((d) => d.citation && plan?.has(d.citation.draft)),
  );
  const summary = JSON.stringify(bandReport(book.sheets ?? [], sample), null, 2);
  return (
    <section className={css.study}>
      {compare !== undefined && (
        <div className={ui.recap} data-rv-conflict="" role="alert">
          <strong>
            {t(
              "另一窗口已修改存档。本页未覆盖。",
              "Another window changed this journal. Nothing overwritten.",
              "另一視窗已修改存檔，本頁未覆蓋。",
              "다른 창에서 저장본을 변경했습니다. 덮어쓰지 않았습니다.",
              "別の画面で変更されました。上書きしていません。",
            )}
          </strong>
          <span>{diff()}</span>
          <small>
            {t(
              "取消后保留本页。需采用另一份时，请先留好原件再重新加载页面。",
              "Cancel to keep this page. Keep your originals before reloading to use the other copy.",
              "取消可保留本頁。請保留原件再重新載入以採用另一份。",
              "취소하면 이 화면을 유지합니다. 원본을 보관한 뒤 새로고침해 다른 기록을 여세요.",
              "取消でこの画面を維持します。原本を確保後、再読み込みで別の記録を開けます。",
            )}
          </small>
          <button type="button" data-rv-ignore="" className="cc-button" onClick={() => set(undefined)}>
            {c.cancel}
          </button>
        </div>
      )}
      <div className={css.row}>
        {!sample && (
          <button
            type="button"
            data-rv-save=""
            className="cc-primary"
            disabled={busy}
            onClick={async () => {
              if (snapshot() && !(await onWrite(book, false))) snapshot();
            }}
          >
            {t(
              "保存整周记录与进度",
              "Save week and progress",
              "儲存整週紀錄與進度",
              "주간 기록과 진행 상황 저장",
              "週の記録と進捗を保存",
            )}
          </button>
        )}
        {sheet.head && (
          <button
            className="cc-link"
            type="button"
            data-rv-revoke=""
            disabled={busy}
            onClick={() => preview(sheet.head)}
          >
            {c.clearDraft}
          </button>
        )}
      </div>
      {plan && erase && (
        <div className={css.box} data-rv-removal="">
          <strong>
            {t(
              "永久移除这些稿件、关联核对及本件对照记录。保留手记。",
              "Permanently remove these versions, related checks and the job’s comparison. Keep manual notes.",
              "永久移除這些稿件、核對及本件對照紀錄，保留手記。",
              "해당 버전, 검토와 이 작업의 비교를 영구 삭제합니다. 수기 기록은 유지합니다.",
              "該当版・照合・この作業の比較を完全に削除します。手書き記録は残ります。",
            )}
          </strong>
          <span>{sheet.drafts.flatMap((v, i) => (plan.has(v.id) ? ["#" + (i + 1)] : [])).join(" · ")}</span>
          <span>
            {t(
              "解除其他交付的引用",
              "Unlink other deliveries",
              "解除其他交付引用",
              "다른 납품 참조 해제",
              "他の納品の参照解除",
            )}{" "}
            · {refs.length}
          </span>
          <div className={css.row}>
            <button
              type="button"
              className="cc-button"
              data-rv-purge=""
              disabled={busy}
              onClick={async () => {
                if (!snapshot()) return;
                const next = { ...book, sheets: revoke(book.sheets ?? [], erase) };
                const saved = disk ? { ...disk, sheets: revoke(disk.sheets ?? [], erase) } : undefined;
                if (await onWrite(next, true, saved)) onBack();
                else snapshot();
              }}
            >
              {c.clearDraft}
            </button>
            <button type="button" className="cc-link" onClick={() => preview(undefined)}>
              {c.cancel}
            </button>
          </div>
        </div>
      )}
      <details className={css.box} data-rv-share="">
        <summary>
          {t("分享前检查", "Review before sharing", "分享前檢查", "공유 전 점검", "共有前に確認")}
        </summary>
        <small>
          {t(
            "按工作合并，只给范围。少于三件的分组隐藏。仅代表选中的工作。",
            "Grouped by job. Counts below three are hidden. Selected work only.",
            "按工作合併，少於三件的組別隱藏。僅代表所選工作。",
            "작업별로 묶고 3건 미만은 숨깁니다. 선택한 작업만 해당합니다.",
            "選択した作業のみ集計。3件未満は非表示です。",
          )}
        </small>
        <button type="button" className="cc-button" data-rv-preview="" onClick={() => inspect(summary)}>
          {c.preview}
        </button>
        {share === summary && (
          <>
            <pre dir="ltr" tabIndex={0}>
              {summary}
            </pre>
            <button
              type="button"
              className="cc-button"
              data-rv-download=""
              onClick={() => {
                const a = document.createElement("a");
                a.href = URL.createObjectURL(new Blob([summary], { type: "application/json" }));
                a.download = "review-bands.json";
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
              }}
            >
              {t("下载摘要", "Download summary", "下載摘要", "요약 다운로드", "概要を保存")}
            </button>
          </>
        )}
      </details>
    </section>
  );
}
