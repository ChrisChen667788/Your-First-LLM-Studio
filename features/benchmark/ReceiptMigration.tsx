"use client";

import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { legacyCopy, rawV2 } from "./receipt-migration";
import type { Receipt } from "./device-receipt";
import css from "./DeviceInsight.module.css";

function Ready({ report }: { report: Receipt }) {
  const t = useInterfaceText();
  const [result, setResult] = useState<"loading" | "invalid" | File>();
  const isCurrent = report.schema === rawV2;
  return (
    <div className={css.group}>
      <p>
        {t(
          "可读取原始摘要 v1 和 v2。保存摘要时沿用导入的格式，命令行默认生成 v2。",
          "Reads original v1 and v2 summaries. Saving preserves the imported format. The CLI defaults to v2.",
          "可讀取原始摘要 v1 和 v2。儲存時沿用匯入的格式，命令列預設產生 v2。",
          "v1과 v2 원본을 읽을 수 있습니다. 저장 시 원본 형식을 유지하며 CLI는 기본으로 v2를 만듭니다.",
          "v1 と v2 の元の概要に対応します。保存時は入力形式を維持し、CLI は既定で v2 を生成します。",
        )}
      </p>
      {!isCurrent ? (
        <p>
          {t(
            "此文件已是 v1。无法补出未采集的压力与驻留数据。",
            "Already v1. Missing pressure and residency data cannot be reconstructed.",
            "此檔已是 v1。無法補出未收集的記憶體壓力與駐留資料。",
            "이미 v1입니다. 수집되지 않은 메모리 압력과 상주 정보는 복원할 수 없습니다.",
            "すでに v1 です。未計測の負荷や常駐情報は復元できません。",
          )}
        </p>
      ) : (
        <>
          <p>
            {t(
              "给旧版使用时，可在本机检查一份 v1 副本。副本会去掉预热前后驻留详情、逐窗压力和中止时的在途数。",
              "Check a local v1 copy for older readers. It omits before/after residency details, pressure by window and requests in flight at interruption.",
              "供舊版使用時，可在本機檢查一份 v1 副本。副本會移除預熱前後駐留詳情、各視窗壓力與中斷時的處理中請求數。",
              "이전 버전용 v1 사본을 이 컴퓨터에서 확인할 수 있습니다. 예열 전후 상주 정보, 구간별 메모리 압력, 중단 시 진행 중인 요청 수는 제외됩니다.",
              "旧版向けの v1 コピーを端末で確認できます。ウォームアップ前後の常駐詳細、区間ごとの負荷、中断時の処理中件数が除かれます。",
            )}
          </p>
          <p>
            {t(
              "副本仍含设备信息、运行编号、时间和模型指纹，仅供本机复查。",
              "The copy still contains device information, run ID, timestamps and model fingerprints. Keep it private.",
              "副本仍包含裝置資訊、執行編號、時間及模型指紋，請勿公開。",
              "사본에는 기기 정보, 실행 ID, 시간과 모델 지문이 남아 있습니다. 공개하지 마세요.",
              "端末情報、実行 ID、時刻、モデルの識別情報は残ります。公開しないでください。",
            )}
          </p>
          <div className={css.flex}>
            {result instanceof File ? (
              <>
                <span role="status" className="analysis-badge" data-tone="good">
                  {t(
                    "v1 复读通过，运行编号不变",
                    "v1 re-read passed · Same run ID",
                    "v1 重新讀取成功，執行編號不變",
                    "v1 재검증 완료 · 동일 실행 ID",
                    "v1 再読込済み · 実行 ID は同一",
                  )}
                </span>
                <button
                  type="button"
                  className="analysis-action"
                  data-save-v1=""
                  onClick={() => {
                    const uri = URL.createObjectURL(result);
                    const a = document.createElement("a");
                    a.download = result.name;
                    a.href = uri;
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(uri), 1500);
                  }}
                >
                  {t("保存 v1 副本", "Save v1 copy", "儲存 v1 副本", "v1 사본 저장", "v1 コピーを保存")}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="analysis-action"
                disabled={result === "loading"}
                data-check-v1=""
                onClick={async () => {
                  setResult("loading");
                  try {
                    setResult(await legacyCopy(report));
                  } catch {
                    setResult("invalid");
                  }
                }}
              >
                {result === "loading"
                  ? t("正在核对…", "Checking…", "正在核對…", "확인 중…", "確認中…")
                  : t("检查 v1 副本", "Check v1 copy", "檢查 v1 副本", "v1 사본 확인", "v1 コピーを確認")}
              </button>
            )}
          </div>
          {result === "invalid" && (
            <p role="alert">
              {t(
                "旧格式无法准确表示此次运行。请保留 v2 原件。",
                "This run cannot be represented faithfully in v1. Keep the original v2 file.",
                "舊格式無法準確記錄此次執行。請保留 v2 原檔。",
                "v1에서 이 실행 기록을 정확히 나타낼 수 없습니다. v2 원본을 보관하세요.",
                "旧形式ではこの実行を正確に表せません。元の v2 ファイルを保管してください。",
              )}
            </p>
          )}
        </>
      )}
    </div>
  );
}

export function ReceiptMigration({ report }: { report: Receipt }) {
  const t = useInterfaceText();
  const [open, setOpen] = useState(false);
  return (
    <details
      data-raw-receipt={report.schema === rawV2 ? "2" : "1"}
      className={`analysis-pane ${css.pane}`}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        {t(
          "原始摘要格式与兼容性",
          "Original format and compatibility",
          "原始摘要格式與相容性",
          "원본 형식과 호환성",
          "元の概要形式と互換性",
        )}{" "}
        · {report.schema === rawV2 ? "v2" : "v1"}
      </summary>
      {open && <Ready report={report} />}
    </details>
  );
}
