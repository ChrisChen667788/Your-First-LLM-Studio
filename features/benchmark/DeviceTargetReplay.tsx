"use client";
import { useState, useRef } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useDeviceReportText } from "./device-report-copy";
import { replayTargets } from "./device-insights";
import type { Receipt } from "./device-receipt";
import styles from "./DeviceInsight.module.css";

export function DeviceTargetReplay({ report }: { report: Receipt }) {
  const ui = useInterfaceText();
  const { t } = useDeviceReportText();
  const { goals } = report.recipe;
  const initial = {
    throughput: String(goals?.minGoodput ?? 80),
    misses: String(goals?.maxMissPct ?? 0),
    first: String(goals?.firstP50Ms ?? ""),
  };
  const [target, setTarget] = useState(initial);
  const primary = useRef<HTMLInputElement>(null);
  function valid(k: keyof typeof target) {
    if (k === "first" && target[k] === "") return true;
    return (
      /^\d+$/.test(target[k]) &&
      Number(target[k]) >= (k === "misses" ? 0 : 1) &&
      Number(target[k]) <= { throughput: 60000, misses: 99, first: 300000 }[k]
    );
  }
  const view =
    valid("throughput") && valid("misses") && valid("first")
      ? replayTargets(report, {
          minGoodput: Number(target.throughput),
          maxMissPct: Number(target.misses),
          firstP50Ms: target.first === "" ? null : Number(target.first),
        })
      : null;
  const field = (k: keyof typeof target, label: string) => (
    <label>
      {label}
      <input
        inputMode="numeric"
        ref={k === "throughput" ? primary : undefined}
        maxLength={7}
        value={target[k]}
        aria-invalid={!valid(k)}
        onChange={(e) => setTarget({ ...target, [k]: e.target.value })}
      />
    </label>
  );
  return (
    <>
      <p>
        {ui(
          "仅试算已测固定档的窗口。保持原时限和原始记录，不更新建议或发送请求。",
          "Replay measured fixed-load windows at the original deadline. No requests, records or recommendations change.",
          "僅試算已測固定檔的視窗。保留原時限和原始記錄，不更新建議或傳送請求。",
          "기존 기한의 고정 부하 측정 구간만 시뮬레이션합니다. 요청을 보내거나 기록과 권장값을 바꾸지 않습니다.",
          "元の制限時間で測定済みの固定負荷区間のみ試算します。リクエスト送信や記録、推奨値の変更はありません。",
        )}
      </p>
      {!goals && (
        <p>
          {t("未设负载目标")} · {ui("初值仅作示例", "Example targets", "初值僅作範例", "예시 목표", "初期値は一例です")}
        </p>
      )}
      <div className={styles.box}>
        {field("throughput", t("每分钟任务量") + " · 1–60000")}
        {field("misses", ui("允许未达标", "Allowed misses", "允許未達標", "미달 허용", "未達許容") + " · 0–99%")}
        {field("first", t("首字 P50 上限") + " · 1–300000 ms")}
      </div>
      <div className={styles.flex}>
        <button
          type="button"
          className="analysis-action"
          onClick={() => {
            setTarget(initial);
            primary.current?.focus();
          }}
        >
          {t("恢复初值")}
        </button>
        <button
          type="button"
          className="analysis-action"
          disabled={!target.first}
          onClick={() => {
            setTarget({ ...target, first: "" });
            primary.current?.focus();
          }}
        >
          {t("不限首字")}
        </button>
      </div>
      {!view ? (
        <p role="alert">
          {ui(
            "请按范围输入整数。首字上限可留空。",
            "Enter whole numbers in range. The first-text limit is optional.",
            "請依範圍輸入整數。首字上限可留空。",
            "범위 내 정수를 입력하세요. 첫 글자 제한은 비워 둘 수 있습니다.",
            "範囲内の整数を入力してください。初回表示の上限は任意です。",
          )}
        </p>
      ) : (
        <>
          <p className="analysis-note">
            {ui(
              "下列边界取每档最不利窗口。百分比与首字向上取整，每分钟任务量向下取整。",
              "Bounds use the worst window for each metric. Miss percentage and first text round up, throughput rounds down.",
              "下列邊界取每檔最不利視窗。百分比與首字向上取整，每分鐘任務量向下取整。",
              "지표별 최악의 구간을 기준으로 미달률과 첫 글자는 올림, 처리량은 내림합니다.",
              "各指標の最も厳しい区間を採用。未達率と初回表示は切り上げ、処理量は切り捨てます。",
            )}
          </p>
          <div className={styles.group} role="status" aria-atomic="true">
            {view.map((row) => (
              <div className={styles.row} key={row.level}>
                <strong>
                  {t("{0} 个在途", row.level)} · {row.counted ? t("达标") + " " + row.passed + " / " + row.counted : t("未测")}
                </strong>
                {row.counted < report.recipe.windows && (
                  <p>
                    {t("窗口证据不足")} · {report.recipe.windows - row.counted}
                  </p>
                )}
                {!!row.missed.length && (
                  <p>
                    {t("未达标")} · {row.missed.map((w) => t("第 {0} 窗", w)).join(" / ")}
                  </p>
                )}
                {row.changes.length > 0 && (
                  <p>
                    {ui(
                      "相对原目标变化",
                      "Changed from initial goals",
                      "相對原目標變化",
                      "기존 목표 대비 변경",
                      "元の目標との差",
                    )}{" "}
                    ·{" "}
                    {row.changes
                      .map((c) => t("第 {0} 窗", c.window) + " → " + t(c.now === "pass" ? "达标" : "未达标"))
                      .join(" / ")}
                  </p>
                )}
                {row.maximumMinRate !== null && (
                  <dl className={styles.box}>
                    <div>
                      <dt>{t("每分钟任务量")}</dt>
                      <dd>{row.maximumMinRate < 1 ? t("无法达到") : "≤ " + row.maximumMinRate}</dd>
                    </div>
                    <div>
                      <dt>{ui("允许未达标", "Allowed misses", "允許未達標", "미달 허용", "未達許容")}</dt>
                      <dd>
                        {row.minimumMissPct === null
                          ? "—"
                          : row.minimumMissPct > 99
                            ? t("无法达到")
                            : "≥ " + row.minimumMissPct + "%"}
                      </dd>
                    </div>
                    <div>
                      <dt>{t("首字 P50 上限")}</dt>
                      <dd>
                        {row.minimumFirstMs === null
                          ? "—"
                          : row.minimumFirstMs > 300000
                            ? t("无法达到")
                            : "≥ " + Math.max(1, row.minimumFirstMs) + " ms"}
                      </dd>
                    </div>
                  </dl>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}
