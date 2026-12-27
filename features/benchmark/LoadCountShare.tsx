import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { shareCounts } from "./load-handoff";
import { localLoadSchema, type LocalLoad } from "./local-load";
import { saveHandoff } from "./LoadHandoffFields";
import css from "./LocalLoadPanel.module.css";
import styles from "./DeviceInsight.module.css";

export function CountReadout({ file }: { file: ReturnType<typeof shareCounts> }) {
  const t = useInterfaceText();
  const { plan, levels, totals, warmup, timing } = file;
  const label = t(
    "已发 / 完成 / 失败 / 未发 / 计划",
    "Sent / completed / failed / unsent / planned",
    "已送出 / 完成 / 失敗 / 未送出 / 計畫",
    "전송 / 완료 / 실패 / 미전송 / 계획",
    "送信 / 完了 / 失敗 / 未送信 / 計画",
  );
  const score = t(
    "按时正确 / 迟到正确 / 其他完成",
    "Correct on time / correct late / other completed",
    "準時正確 / 遲到正確 / 其他完成",
    "기한 내 정답 / 지연 정답 / 기타 완료",
    "期限内正答 / 遅れた正答 / その他完了",
  );
  const volumes = (r: typeof warmup) => [r.sent, r.completed, r.failed, r.unsent, r.planned].join(" / ");
  const result = (r: typeof totals) => [r.timely, r.lateCorrect, r.incorrect].join(" / ");
  return (
    <div className={css.sheet} data-count-readout="">
      <strong>
        {plan.workload === "json" ? "JSON" : t("算术", "Arithmetic", "算術", "산술", "算術")} · {plan.rounds} × 4 ·{" "}
        {plan.deadlineMs} ms
      </strong>
      <p>
        {t(
          "单次超时 / 总预算",
          "Timeout / total budget",
          "單次逾時 / 總預算",
          "시간 제한 / 전체 한도",
          "タイムアウト / 全体予算",
        )}{" "}
        · {plan.timeoutMs} / {plan.budgetMs} ms
      </p>
      <p>{label}</p>
      <dl>
        <div className={css.clock}>
          <dt>{t("预热", "Warm-up", "預熱", "예열", "予熱")}</dt>
          <dd>{volumes(warmup)}</dd>
        </div>
        <div className={css.clock}>
          <dt>{t("正式请求", "Measured", "正式請求", "측정", "計測")}</dt>
          <dd data-count-total="">{volumes(totals)}</dd>
        </div>
        {levels.map((r) => (
          <div className={css.clock} key={r.width}>
            <dt>×{r.width}</dt>
            <dd>{volumes(r)}</dd>
          </div>
        ))}
      </dl>
      <p>{score}</p>
      <dl>
        <div className={css.clock}>
          <dt>{t("合计", "Total", "合計", "합계", "合計")}</dt>
          <dd>{result(totals)}</dd>
        </div>
        {levels.map((r) => (
          <div className={css.clock} key={r.width}>
            <dt>×{r.width}</dt>
            <dd>{result(r)}</dd>
          </div>
        ))}
      </dl>
      {timing && (
        <div data-count-bands="">
          <p>
            {t(
              "完成耗时分布（毫秒）",
              "Completion times (ms)",
              "完成耗時分布（毫秒）",
              "완료 시간 분포(ms)",
              "完了時間の分布（ミリ秒）",
            )}
          </p>
          <p>≤100 / 101–500 / 501–1000 / 1001–5000 / &gt;5000</p>
          <dl>
            {levels.map((r) => (
              <div className={css.clock} key={r.width}>
                <dt>×{r.width}</dt>
                <dd>{r.intervals?.join(" / ")}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <p>
        {t(
          "匿名计数仅供查看。无法逐题配对，也无法证明测试由其他人独立运行。",
          "Anonymous counts are for review only. They cannot pair tasks or prove an independent run.",
          "匿名計數僅供查看。無法逐題配對，也無法證明測試由他人獨立執行。",
          "익명 집계는 검토 전용입니다. 문항별 비교나 독립 실행 확인에 사용할 수 없습니다.",
          "匿名集計は閲覧専用です。設問ごとの対応付けや独立実行の証明には使えません。",
        )}
      </p>
    </div>
  );
}

export function LoadCountShare({ report }: { report: LocalLoad }) {
  const t = useInterfaceText();
  const [timing, setTiming] = useState(false);
  if (report.schema !== localLoadSchema) return null;
  const file = shareCounts(report, timing);
  return (
    <details
      className={styles.row}
      data-count-share=""
      onToggle={(e) => {
        if (!e.currentTarget.open) setTiming(false);
      }}
    >
      <summary>
        {t(
          "预览并分享匿名计数",
          "Preview and share anonymous counts",
          "預覽並分享匿名計數",
          "익명 집계 미리 보기 및 공유",
          "匿名集計を確認して共有",
        )}
      </summary>
      <div className={styles.group}>
        <p>
          {t(
            "按原时限统计。移除模型、制品、服务、量化、上下文、设备、系统、测试时间和逐题明细。",
            "Uses the original deadline. Omits model, artifact, service, quantization, context, device, system, timestamps and individual rows.",
            "按原時限統計。移除模型、成品、服務、量化、上下文、裝置、系統、測試時間和逐題明細。",
            "원래 기한을 사용합니다. 모델·파일·서비스·양자화·문맥·기기·시스템·실행 시각·개별 기록을 제외합니다.",
            "元の期限で集計します。モデル、成果物、サービス、量子化、コンテキスト、端末、システム、日時、個別記録は除外します。",
          )}
        </p>
        <label>
          <input type="checkbox" data-count-timing="" checked={timing} onChange={(e) => setTiming(e.target.checked)} />
          {t(
            "包含完成耗时区间",
            "Include completion time ranges",
            "包含完成耗時區間",
            "완료 시간 구간 포함",
            "完了時間の区分を含める",
          )}
        </label>
        <CountReadout file={file} />
        <button type="button" data-count-save="" className={css.button} onClick={() => saveHandoff(file)}>
          {t("下载匿名计数", "Download anonymous counts", "下載匿名計數", "익명 집계 저장", "匿名集計を保存")}
        </button>
      </div>
    </details>
  );
}
