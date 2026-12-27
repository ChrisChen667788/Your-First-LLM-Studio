import { useState } from "react";
import { loadCommand, type RetryMode } from "./load-handoff";
import { DiagnosticNotice, LoadBudgetView, saveHandoff } from "./LoadHandoffFields";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { LoadOutcome, LocalLoad } from "./local-load";
import { loadRecovery } from "./load-recovery";
import styles from "./DeviceInsight.module.css";
import css from "./LocalLoadPanel.module.css";

export function LoadRecoveryPanel({ report, labels, onPreview }: { report: LocalLoad; labels: Record<LoadOutcome,string>; onPreview?:(mode:RetryMode)=>void }) {
  const t = useInterfaceText();
  const data = loadRecovery(report);
  const [mode,setMode]=useState<RetryMode>("level");
  if (!data) return null;
  const selected=data[mode];
  const baseline=data.level.plan;
  const preview=mode==="level"?data.preview:loadCommand(selected.plan,report.service,"MODEL_ID","",true);
  const phase = {
    before:t("预热前停止","Stopped before warm-up","預熱前停止","예열 전에 중지됨","予熱前に停止"),
    warm:t("预热时停止","Stopped during warm-up","預熱時停止","예열 중 중지됨","予熱中に停止"),
    beforeLevel:t("首档前停止","Stopped before the first level","首組前停止","첫 단계 전에 중지됨","最初の段階の前に停止"),
    during:t("本档中断","Interrupted level","本組中斷","중단된 단계","途中停止した段階"),
    between:t("档位之间停止，下一档","Stopped between levels. Next","組別之間停止，下一組","단계 사이에 중지됨. 다음 단계","段階の間で停止。次の段階"),
  }[data.phase];
  const reason = data.errors[0]?.outcome ?? report.status;
  const advice = reason === "identity"
    ? t("重新核对服务中加载的模型和量化。","Recheck the loaded model and quantization.","重新核對載入的模型和量化。","로드된 모델과 양자화를 다시 확인하세요.","読み込んだモデルと量子化を再確認してください。")
    : reason === "memory" || reason === "busy"
    ? t("检查可用内存和排队情况。资源不足时先不要重跑。","Check memory and queued jobs. Wait for sufficient resources.","檢查可用記憶體和排隊狀態。資源不足時請稍候。","메모리와 대기열을 확인하고 여유가 생길 때까지 기다리세요.","空きメモリとキューを確認し、余裕ができるまで待ってください。")
    : reason === "budget"
    ? t("整次测试已到时限，核对剩余档位的预算。","The run reached its total time limit. Check the budget for the remaining levels.","整次測試已到時限，請核對其餘組別的預算。","전체 제한 시간에 도달했습니다. 남은 단계의 시간을 확인하세요.","全体の制限時間に達しました。残りの段階の時間配分を確認してください。")
    : reason === "timeout" || reason === "cancelled"
    ? t("客户端已停止等待。请先确认服务端没有仍在生成的请求。","The client stopped waiting. Check for active generation on the server before retrying.","用戶端已停止等待。重試前請確認服務端沒有仍在生成的請求。","클라이언트 대기가 끝났습니다. 서버의 생성 작업이 끝났는지 먼저 확인하세요.","クライアントの待機は終了しました。再試行前にサーバー側の生成終了を確認してください。")
    : t("检查服务、端口和响应格式。","Check service, port and response format.","檢查服務、連接埠與回應格式。","서비스, 포트, 응답 형식을 확인하세요.","サービス、ポート、応答形式を確認してください。");
  return <section data-recovery="" className={css.recovery}>
    <strong>{phase} · ×{data.width}</strong>
    <p>{t("正式请求 · 已发 / 失败 / 未发 / 计划","Measured · sent / failed / unsent / planned","正式請求 · 已送出 / 失敗 / 未送出 / 計畫","측정 · 전송 / 실패 / 미전송 / 계획","計測 · 送信済み / 失敗 / 未送信 / 計画")}</p>
    <strong data-load-totals="">{data.sent} / {data.failed} / {data.unsent} / {data.planned}</strong>
    {data.errors.map(row => <p key={row.index}>#{row.index < 0 ? -row.index : row.index+1} · {labels[row.outcome]}</p>)}
    <p>{advice}</p>
    <details className={styles.row}>
      <summary onClick={e=>{if(e.isTrusted && !(e.currentTarget.parentElement as HTMLDetailsElement).open) onPreview?.(mode);}}>{t("预览单档重跑","Preview a single-level retry","預覽單組重跑","한 단계 재실행 미리 보기","1 段階の再実行を確認")} · ×{data.width}</summary>
      <div className={styles.box}>
        <label>{t("复跑方案","Retry plan","重跑方案","재실행 계획","再実行プラン")}
          <select data-retry-mode="" value={mode} onChange={e=>{const next=e.target.value as RetryMode; setMode(next); onPreview?.(next);}}>
            <option value="level">{t("整档重跑","Entire level","整組重跑","단계 전체 재실행","段階全体")}</option>
            <option value="diagnostic">{t("单路最小诊断","Minimal serial check","單路最小診斷","최소 순차 점검","最小直列診断")}</option>
          </select>
        </label>
      </div>
      <p data-retry-gap="">{t("本档正式请求 · 未发 / 整档 / 重复","Measured at this level · unsent / full / repeated","本組正式請求 · 未送出 / 整組 / 重複","이 단계의 측정 · 미전송 / 전체 / 반복","この段階の計測 · 未送信 / 全体 / 再送")} · {data.unissued} / {baseline.rounds*4} / {baseline.rounds*4-data.unissued}</p>
      <div role="status">
        {mode==="diagnostic" && <>
          <p>{t("原档 · 并发 / 轮次 / 预热","Original · concurrency / rounds / warm-ups","原組 · 並行 / 輪次 / 預熱","기존 · 동시 요청 / 회차 / 예열","元の段階 · 同時数 / 周回 / 予熱")} · {data.width} / {baseline.rounds} / {baseline.warmups} → 1 / 1 / 0</p>
          <DiagnosticNotice/>
        </>}
        <LoadBudgetView plan={selected.plan}/>
      </div>
      <button type="button" className={css.button} data-retry-save="" onClick={()=>saveHandoff(selected)}>
        {t("下载配置（不含服务、模型和设备）","Download plan without service, model or device","下載設定（不含服務、模型和裝置）","서비스·모델·기기 정보 없이 계획 저장","サービス・モデル・端末を除いて設定を保存")}
      </button>
      <code className={css.command} tabIndex={0}>{preview}</code>
      <p>{t("这条命令只预览。核对模型和端口后再单独重跑，结果另存。重跑无法还原先前的缓存状态。",
        "Preview only. Verify model and port, then run separately and save a new report. Cache state may differ.",
        "這條指令只供預覽。核對模型和連接埠後另跑一次並另存。快取狀態可能不同。",
        "미리 보기 전용입니다. 모델과 포트를 확인하고 별도로 실행해 새 보고서로 저장하세요. 캐시 상태가 다를 수 있습니다.",
        "プレビュー専用です。モデルとポートを確認後、別に再実行して新規保存してください。キャッシュ状態は変わる場合があります。")}</p>
    </details>
  </section>;
}
