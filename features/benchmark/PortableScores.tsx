import { useState, type RefObject } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { portableHistoryText } from "./portable-history-text";
import { usePersonalJsonText } from "./personal-json-text";
import type { portableReport } from "./portable-review";
import { PortableRepair, type RepairProps } from "./PortableRepair";
import { displayLocalPath } from "./personal-json-document";
import css from "./PortableReview.module.css";

type Props = RepairProps &
  Pick<ReturnType<typeof portableReport>, "summary"> & {
    picker: RefObject<HTMLSelectElement>;
    jump?: { index: number };
  };

export function PortableScores({ rows, summary, included, plan, suggestions, onTrial, picker, jump }: Props) {
  const t = useInterfaceText();
  const text = portableHistoryText(t),
    json = usePersonalJsonText();
  const [index, move] = useState(rows.length - 1);
  const [last, rememberJump] = useState<typeof jump>();
  if (jump !== last) {
    rememberJump(jump);
    if (jump && rows[jump.index]) move(jump.index);
  }
  const row = rows[index];
  const personal = t("个人规则", "Personal", "個人規則", "개인 규칙", "個人ルール");
  const strict = t("严格格式", "Strict format", "嚴格格式", "엄격한 형식", "厳密な書式");
  const [saved, notify] = useState<"sent" | "failed">();
  const [preview, toggle] = useState(false);
  const content = JSON.stringify(summary, null, 2);
  function save() {
    try {
      const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
      try {
        const a = document.createElement("a");
        a.href = url;
        a.download = "external-review-counts.json";
        a.click();
        notify("sent");
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 15000);
      }
    } catch {
      notify("failed");
    }
  }
  return (
    <div className={css.panel} data-portable-scores="">
      <strong>
        {t(
          "通过数 / 可判分次数",
          "Passed / scored task rounds",
          "通過數 / 可判題輪",
          "통과 / 채점 가능 문항 회차",
          "合格数 / 判定可能な課題回数",
        )}
      </strong>
      <p>
        {t(
          "每题每轮每侧最多计一次。缺答、冲突及无法判分的记录不计入通过率。",
          "Each side counts once per task and round. Missing, conflicting and unscorable answers are excluded.",
          "每題每輪每側最多計一次。缺答、衝突及無法判分的紀錄不計入通過率。",
          "한 문항의 한 회차마다 각 측을 한 번만 집계합니다. 누락, 충돌, 판정 불가는 제외합니다.",
          "各課題、各回、各側を一度だけ集計します。欠落、矛盾、判定不能の回答は除外します。",
        )}
      </p>
      <div className={css.scores}>
        {(["A", "B"] as const).map((side) =>
          (["personal", "strict"] as const).map((kind) => {
            const score = summary[side][kind];
            return (
              <div key={side + kind} className={css.tile}>
                <span>
                  {side} · {kind === "personal" ? personal : strict} {summary.rules[kind]}
                </span>
                <strong data-portable-tally={side + "-" + kind}>
                  {score.checked ? score.passed + " / " + score.checked : "—"}
                </strong>
              </div>
            );
          }),
        )}
      </div>
      <p>
        {t(
          "严格格式还检查字段顺序、数字写法和额外字段。补测按冻结的个人规则选题。",
          "Strict checks also require key order, number notation and no extra fields. Retests use the frozen personal rules.",
          "嚴格格式另查欄位順序、數字寫法和額外欄位。補測依凍結的個人規則選題。",
          "엄격한 형식은 키 순서, 숫자 표기, 추가 항목도 검사합니다. 재검사는 고정된 개인 규칙을 따릅니다.",
          "厳密な書式ではキー順、数値表記、余分な項目も確認します。再検査には固定した個人ルールを使います。",
        )}
      </p>
      <label>
        {t(
          "逐条核对 · 导入顺序",
          "Review in import order",
          "逐筆核對 · 匯入順序",
          "가져온 순서로 검토",
          "読込順に照合",
        )}
        <select
          ref={picker}
          data-portable-score-picker=""
          value={index}
          onChange={(e) => move(Number(e.currentTarget.value))}
        >
          {rows.map((r, i) => (
            <option key={i} value={i}>
              {i + 1}/{rows.length} · {r.side} · #{r.original} · {t("轮", "Round", "輪", "회", "回")} {r.reply.round} ·{" "}
              {text.verdict[r.verdict]}
            </option>
          ))}
        </select>
      </label>
      <div className={css.card} aria-live="polite" aria-atomic="true">
        <strong>
          {row.side} · #{row.original} · {text.state[row.reply.state]}
          {row.reply.association && (
            <span data-intake-origin={row.reply.association}>
              {" "}
              ·{" "}
              {row.reply.association === "paired"
                ? t(
                    "文件配对，运行待核实",
                    "File match · run unverified",
                    "檔案配對，執行待核實",
                    "파일 일치 · 실행 미확인",
                    "ファイル一致・実行未確認",
                  )
                : row.reply.association === "manual"
                  ? t(
                      "人工关联，未核实完整输入",
                      "Manual match · full input unverified",
                      "人工關聯，未核實完整輸入",
                      "수동 연결 · 전체 입력 미확인",
                      "手動対応・入力全体は未確認",
                    )
                  : t("已核对题面", "Prompt matched", "已核對題面", "문항 일치", "設問一致")}
            </span>
          )}
        </strong>
        <p>
          {text.mode[row.reply.mode]} · {text.cache[row.reply.cache]}
        </p>
        <div className={css.title}>
          {personal} <strong data-portable-personal={row.verdict}>{text.verdict[row.verdict]}</strong>
        </div>
        <div className={css.title}>
          {strict} <strong data-portable-strict={row.strict}>{text.verdict[row.strict]}</strong>
        </div>
        {!included.has(row) && (
          <p className={css.note}>
            {t(
              "此条未计入汇总。请查看下方的运行记录。",
              "Excluded from totals. Check the run history below.",
              "此筆未計入彙總。請查看下方的執行紀錄。",
              "집계에서 제외되었습니다. 아래 실행 기록을 확인하세요.",
              "集計対象外です。下の実行記録をご確認ください。",
            )}
          </p>
        )}
        {row.problem && <p className={css.note}>{json.issue[row.problem]}</p>}
        {!!row.differences.length && (
          <p className={css.note} data-portable-differences="">
            {row.differences.map((key) => json.field[key]).join(" · ")}
          </p>
        )}
        {row.verdict === "pending" && row.reply.state === "complete" && !row.problem && (
          <p>
            {t(
              "请人工核对数值精度。",
              "Check numeric precision manually.",
              "請人工核對數值精度。",
              "숫자 정밀도를 직접 확인하세요.",
              "数値の精度を手動で確認してください。",
            )}
          </p>
        )}
      </div>
      <PortableRepair
        key={"trial-" + index}
        plan={plan}
        row={row}
        rows={rows}
        included={included}
        suggestions={suggestions}
        onTrial={onTrial}
      />
      <details key={index} data-portable-local="">
        <summary className="py-2">
          {t(
            "查看期望和原答（仅本页）",
            "Show expected and actual values locally",
            "查看預期與原答（僅本頁）",
            "기대값과 원문 보기 (이 페이지에서만)",
            "期待値と元の回答を表示（このページのみ）",
          )}
        </summary>
        <div className={css.card}>
          {row.field && (
            <div>
              <bdi dir="ltr">
                <code data-portable-field="">{displayLocalPath(row.field)}</code>
              </bdi>
            </div>
          )}
          <strong>{json.expected}</strong>
          <pre dir="auto">{row.expected}</pre>
          <strong>{json.observed}</strong>
          <pre dir="auto">{row.reply.text || "—"}</pre>
        </div>
      </details>
      <button
        type="button"
        data-portable-share=""
        className="analysis-action"
        aria-expanded={preview}
        onClick={() => {
          toggle(!preview);
          notify(undefined);
        }}
      >
        {t("预览脱敏统计", "Preview anonymous counts", "預覽去識別統計", "비식별 집계 보기", "匿名の集計を確認")}
      </button>
      {preview && (
        <div>
          <p>
            {t(
              "文件只含计数和规则版本，不含题号、原文、文件名、模型或设备。",
              "Counts and rule versions only. No task IDs, content, filenames, models or devices.",
              "檔案僅含計數和規則版本，不含題號、原文、檔名、模型或裝置。",
              "집계와 규칙 버전만 저장합니다. ID, 원문, 파일명, 모델, 기기는 제외됩니다.",
              "件数とルールのバージョンのみを保存します。ID、本文、ファイル名、モデル、端末は含みません。",
            )}
          </p>
          <pre className={css.card} dir="ltr">
            {content}
          </pre>
          <button className="analysis-action" type="button" data-portable-download="" onClick={save}>
            {t("保存计数", "Save counts", "儲存計數", "집계 저장", "集計を保存")}
          </button>
          {saved === "sent" && (
            <p role="status">
              {t(
                "已请求下载，请检查保存位置。",
                "Download requested. Check the destination.",
                "已要求下載，請檢查儲存位置。",
                "다운로드를 요청했습니다. 저장 위치를 확인하세요.",
                "保存をリクエストしました。保存先を確認してください。",
              )}
            </p>
          )}
          {saved === "failed" && (
            <p role="alert">
              {t(
                "无法下载，请重试。答卷仍在本页。",
                "Download failed. Retry with the answers still on this page.",
                "無法下載，請重試。答卷仍在本頁。",
                "다운로드 실패. 답변은 그대로이니 다시 시도하세요.",
                "保存に失敗しました。回答は残っています。再試行してください。",
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
