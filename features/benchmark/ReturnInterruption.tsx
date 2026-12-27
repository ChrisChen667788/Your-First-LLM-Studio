"use client";
import s from "./StopReview.module.css";
import { useState, useRef } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { retryGroup, type Interruption } from "./stop-review";
import { repeatImpact, type BatchAudit } from "./return-audit";

export function ReturnInterruption({ onChange, busy }: { onChange: (v?: Interruption) => void; busy: boolean }) {
  const t = useInterfaceText();
  const [state, setState] = useState<Interruption | "reading" | "error" | null>(null);
  const [consent, setConsent] = useState(false);
  const gen = useRef(0);
  const field = useRef<HTMLInputElement>(null);
  function clear() {
    gen.current++;
    onChange();
    setState(null);
    setConsent(false);
  }
  async function inspect(files: File[]) {
    if (!files.length) return;
    clear();
    const ticket = gen.current;
    setState("reading");
    try {
      const data = await retryGroup(files);
      if (gen.current === ticket) setState(data);
    } catch {
      if (gen.current === ticket) setState("error");
    }
  }
  const categories = {
    pressure: t("内存压力", "Memory pressure", "記憶體壓力", "메모리 부하", "メモリ負荷"),
    sensor: t("压力读数缺失", "No pressure reading", "缺少壓力讀數", "부하 관측 누락", "負荷計測なし"),
    budget: t("用尽时间", "Time limit", "已達時限", "시간 제한", "時間切れ"),
    cancelled: t("手动停止", "Manual stop", "手動停止", "수동 중단", "手動停止"),
    other: t("其他中止", "Other stop", "其他中止", "기타 중단", "その他の停止"),
  };
  return (
    <details className="analysis-pane space-y-2" data-return-stop="">
      <summary>
        {t(
          "关联设备中止记录（可选）",
          "Link an interrupted device run (optional)",
          "連結裝置中止記錄（選填）",
          "중단 기록 연결 (선택)",
          "端末の中断記録を関連付ける（任意）",
        )}
      </summary>
      <p>
        {t(
          "选择原始中止摘要及同一配方下最多 8 份直接重试摘要。不会自动计为一次新换模。",
          "Choose the original interrupted report and up to eight direct retries. Retries do not add opportunities.",
          "選擇原始中止摘要與同一配方最多 8 份直接重試摘要。重試不增加換模機會。",
          "원본 중단 보고서와 직접 재시도한 요약을 최대 8개 선택하세요. 기회 수는 늘지 않습니다.",
          "中断した元の概要と直接の再試行を最大8件選択します。切替機会は増えません。",
        )}
      </p>
      <label>
        {t("本机设备测试文件", "Local device reports", "本機裝置測試檔", "로컬 기기 기록", "ローカル端末の記録")}
        <span className={s.picker}>
          <span className="analysis-action">
            {t("选择设备记录", "Choose reports", "選擇裝置記錄", "기록 선택", "記録を選択")}
          </span>
          <input
            ref={field}
            className="block w-full min-w-0"
            type="file"
            accept=".json"
            multiple
            disabled={busy}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              void inspect(files);
            }}
          />
        </span>
      </label>
      {state === "reading" && <p role="status">{t("核对中…", "Checking…", "核對中…", "확인 중…", "確認中…")}</p>}
      {state === "error" && (
        <p role="alert">
          {t(
            "文件不完整，或重试来源、配方或模型不符。未关联。",
            "Missing or unrelated reports, recipe or model mismatch. Nothing linked.",
            "檔案不完整，或重試來源、配方或模型不符。未連結。",
            "원본, 설정 또는 모델 불일치로 연결하지 않았습니다.",
            "元の記録、設定、モデルが一致しないため関連付けていません。",
          )}
        </p>
      )}
      {state && typeof state === "object" && (
        <>
          <p>
            {categories[state.cause]} · {t("不同重试", "Distinct retries", "不同重試", "재시도", "再試行")}{" "}
            {state.retries}
          </p>
          <label>
            <input
              type="checkbox"
              checked={consent}
              disabled={busy}
              onChange={(e) => {
                setConsent(e.target.checked);
                onChange(e.target.checked ? state : undefined);
              }}
            />{" "}
            {t(
              "这是同一次换模。我同意把中止类别与重试次数加入复访文件。",
              "Same switch. Include the stop category and retry count in this follow-up.",
              "屬同一次換模。同意在回訪檔加入中止類別和重試次數。",
              "같은 교체 건입니다. 중단 유형과 재시도 횟수를 포함합니다.",
              "同じ切替です。停止区分と再試行数を記録に含めます。",
            )}
          </label>
        </>
      )}
      {state && (
        <button
          type="button"
          className="analysis-action"
          disabled={busy}
          onClick={() => {
            clear();
            field.current?.focus();
          }}
        >
          {t("移除关联", "Remove link", "移除連結", "연결 해제", "関連付けを解除")}
        </button>
      )}
    </details>
  );
}

export function InterruptionCounts({ audit, confirmed }: { audit: BatchAudit; confirmed: boolean }) {
  const t = useInterfaceText(),
    impact = repeatImpact(audit, confirmed);
  if (!impact) return null;
  const pct = (v: number) => (v * 100).toFixed(1) + "%";
  return (
    <div data-interruption-counts="" className="analysis-pane space-y-2">
      <strong>
        {t(
          "复访中的设备中止",
          "Interrupted device runs",
          "回訪中的裝置中止",
          "재방문 중 기기 중단",
          "再訪時の端末停止",
        )}
      </strong>
      <p>
        {t("自报中止", "Reported", "自報中止", "보고됨", "申告")} {impact.declared} ·{" "}
        {t("内存压力", "Memory pressure", "記憶體壓力", "메모리 부하", "メモリ負荷")} {impact.pressure} ·{" "}
        {t(
          "其中报告复测未完成",
          "Of these, reported incomplete",
          "其中回報複測未完成",
          "이 중 미완료 보고",
          "うち再テスト未完了の報告",
        )}{" "}
        {impact.pressureIncomplete} ·{" "}
        {t("原因未关联", "Cause not linked", "未連結原因", "원인 미연결", "理由未連携")} {impact.unspecified}
      </p>
      <p>
        {t("合并的重试", "Retries merged", "已合併重試", "합산된 재시도", "統合した再試行")} {impact.retries} ·{" "}
        {t(
          "同一人的重试只计一次机会，缺少文件不能推断放弃。",
          "One opportunity per person. Missing reports do not establish abandonment.",
          "同一人重試只算一次機會，缺少記錄不能推斷放棄。",
          "한 사람당 한 번만 집계합니다. 누락은 포기의 근거가 아닙니다.",
          "一人一回の機会です。記録がなくても放棄とは限りません。",
        )}
      </p>
      {impact.comparison && (
        <p data-repeat-effect="">
          {t(
            "若误按尝试数加权",
            "If attempts were counted separately",
            "若誤按嘗試次數加權",
            "시도별 가중 시",
            "試行で重み付けした場合",
          )}{" "}
          {pct(impact.comparison.inflated)} ·{" "}
          {t("按机会核对", "By opportunity", "依機會計算", "기회별", "機会単位")} {pct(impact.comparison.actual)}
        </p>
      )}
    </div>
  );
}
