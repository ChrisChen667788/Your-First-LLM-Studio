import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { RetestResult } from "./sparse-retest";
import { SparseRetest } from "./SparseRetest";
import { useFocusAfterAction } from "./useFocusAfterAction";
import type { BatchProblem } from "./personal-json-batch";
import type { SwitchReplayResult } from "./switch-replay";
import pane from "./DeviceInsight.module.css";
import css from "./SwitchReplayReview.module.css";

type Props = { review: SwitchReplayResult; notices: Record<BatchProblem, string>; risk: number[]; active?: number };

export function ReplaySelection({ review, notices, risk, active }: Props) {
  const t = useInterfaceText();
  const [lines, setLines] = useState<number[]>([]);
  const [undo, save] = useState<number[]>();
  const [allowed, allow] = useState(false);
  const [failure, fail] = useState(false);
  const [locked, lock] = useState(false);
  const start = useRef<HTMLButtonElement>(null);
  const focusStart = useFocusAfterAction(start);
  function choose(next: number[], restore = false) {
    save(restore ? undefined : lines);
    setLines(next);
    allow(false);
    fail(false);
  }
  function download(subset: boolean, retest?: RetestResult["summary"]) {
    if (subset && (!review.canReuse || !allowed)) return;
    const payload = subset ? review.subset(lines) : JSON.stringify(retest ?? review.summary, null, 2);
    if (!payload) return;
    try {
      const a = document.createElement("a");
      const type = subset ? "application/x-ndjson" : "application/json";
      const url = URL.createObjectURL(new Blob([payload], { type }));
      try {
        a.href = url;
        a.download = subset ? "retest-reference.jsonl" : retest ? "retest-counts.json" : "switch-counts.json";
        a.click();
        fail(false);
        if (subset) allow(false);
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      }
    } catch {
      fail(true);
    }
  }
  return (
    <div className={css.scope}>
      <strong>{t("下一次复测", "Next retest", "下次複測", "다음 재검사", "次の再検査")}</strong>
      <p>
        {t(
          "优先排查缺答、基准波动和错误。筛选不改变已选题。",
          "Prioritize gaps, baseline changes and failures. Filters keep your selection.",
          "優先檢查缺答、基準波動和錯誤。篩選不改變已選題。",
          "누락, 기준 변동, 실패를 먼저 확인하세요. 필터는 선택을 유지합니다.",
          "欠落、基準の変動、失敗を優先します。絞り込んでも選択は残ります。",
        )}
      </p>
      <div className={pane.flex}>
        <button
          type="button"
          className="analysis-action"
          data-replay-risk=""
          disabled={locked || !risk.length}
          onClick={() => choose(risk)}
        >
          {t("只选待查题", "Select issues only", "只選待查題", "확인할 문항만 선택", "要確認のみ選択")} · {risk.length}
        </button>
        <button
          type="button"
          className="analysis-action"
          data-replay-undo=""
          disabled={locked || !undo}
          onClick={() => {
            if (undo) choose(undo, true);
          }}
        >
          {t("撤销选题", "Undo selection", "復原選題", "선택 취소", "選択を元に戻す")}
        </button>
      </div>
      {active !== undefined && (
        <label className={css.pick}>
          <input
            type="checkbox"
            data-replay-pick=""
            disabled={locked}
            checked={lines.includes(active)}
            onChange={(e) =>
              choose(e.target.checked ? [...lines, active].sort((a, b) => a - b) : lines.filter((i) => i !== active))
            }
          />
          {t("复测原始行", "Retest reference line", "複測原始行", "정답 행 재검사", "正解行を再検査")} #{active}
        </label>
      )}
      <p role="status" data-replay-budget="">
        B′ × {lines.length} + C × {lines.length} = <strong>{2 * lines.length}</strong>{" "}
        {t(
          "次请求 · 仅估算",
          "requests · estimate only",
          "次請求 · 僅估算",
          "회 요청 · 예상치",
          "件のリクエスト · 見積もりのみ",
        )}
      </p>
      {!!lines.length && <p>{lines.map((n) => "#" + n).join(" · ")}</p>}
      {review.canReuse ? (
        <>
          <label className={css.pick}>
            <input
              type="checkbox"
              data-replay-consent=""
              disabled={!lines.length}
              checked={allowed}
              onChange={(e) => allow(e.target.checked)}
            />
            {t(
              "我确认将题号和期望答案保存到本机。",
              "Save task IDs and expected answers on this device.",
              "我確認將題號和預期答案儲存到本機。",
              "문항 ID와 정답을 이 기기에 저장합니다.",
              "課題 ID と正解をこの端末に保存します。",
            )}
          </label>
          <button
            type="button"
            className="analysis-action"
            data-replay-subset=""
            disabled={!allowed || !lines.length}
            onClick={() => download(true)}
          >
            {t(
              "保存选中期望行",
              "Save selected references",
              "儲存選取的預期行",
              "선택한 정답 저장",
              "選択した正解行を保存",
            )}{" "}
            · JSONL
          </button>
        </>
      ) : (
        <p role="alert" data-replay-blocked="">
          {t(
            "期望行有错误或编号重复，请先修正后再保存。",
            "Fix invalid or duplicate reference rows before saving.",
            "預期行有錯誤或編號重複，請先修正再儲存。",
            "저장 전에 잘못되거나 중복된 정답 행을 수정하세요.",
            "無効または重複した正解行を修正してから保存してください。",
          )}
        </p>
      )}
      <p>
        <button type="button" className="analysis-action" data-replay-counts="" onClick={() => download(false)}>
          {t(
            "只导出全批计数",
            "Export full batch counts only",
            "僅匯出整批計數",
            "전체 집계만 내보내기",
            "全件の集計のみ出力",
          )}
        </button>
      </p>
      {review.canReuse &&
        lines.length > 0 &&
        (locked ? (
          <SparseRetest
            review={review}
            selection={lines}
            saveCounts={(s) => download(false, s)}
            notices={notices}
            close={(pending) => {
              if (pending?.length) choose(pending);
              lock(false);
              focusStart();
            }}
          />
        ) : (
          <button
            ref={start}
            className="analysis-action"
            type="button"
            data-retest-start=""
            onClick={() => {
              allow(false);
              lock(true);
            }}
          >
            {t(
              "核对选中题的补测结果",
              "Check retest answers for selected tasks",
              "核對所選題的補測結果",
              "선택 문항의 재검사 확인",
              "選択した課題の再検査を確認",
            )}
          </button>
        ))}
      {failure && (
        <p role="alert">
          {t(
            "下载失败，请重试。",
            "Download failed. Try again.",
            "下載失敗，請重試。",
            "다운로드 실패. 다시 시도하세요.",
            "再度ダウンロードしてください。",
          )}
        </p>
      )}
    </div>
  );
}
