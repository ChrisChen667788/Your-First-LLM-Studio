"use client";

import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {sides,type StockReport,type StockStop} from "./inventory";
import {diagnoseStock} from "./stock-diagnosis";
import pane from "./DecisionReturn.module.css";

export function StockDiagnosis({report}:{report:StockReport}){
  const t=useInterfaceText();
  const data=diagnoseStock(report);
  const actions:Record<StockStop,string>={
    identity:t("重新确认两侧模型和量化，再完整运行。不要沿用这份报告。","Confirm both models and quantizations, then start a fresh run. Discard this comparison.","重新確認兩側模型與量化，再完整執行。請勿沿用這份報告。","두 모델과 양자화를 확인한 뒤 이 결과를 재사용하지 말고 처음부터 다시 실행하세요.","両モデルと量子化を確認し、この結果を再利用せず初めから実行してください。"),
    timeout:t("先确认模型就绪，再检查单次时限。","Check model readiness and the request timeout.","先確認模型就緒，再檢查單次時限。","모델 준비 상태와 개별 제한 시간을 확인하세요.","モデルの準備状況と各リクエストの制限時間を確認してください。"),
    budget:t("先核对剩余题量和总时限。","Check the remaining tasks against the total time limit.","先核對剩餘題量與總時限。","남은 문항 수와 전체 제한 시간을 확인하세요.","残りの問題数と全体の制限時間を確認してください。"),
    cancelled:t("先核对已保存的结果，再决定补测范围。","Review saved results before choosing what to retry.","先核對已儲存的結果，再決定補測範圍。","저장된 결과를 확인한 뒤 재시험 범위를 정하세요.","保存済みの結果を確認し、再試行する範囲を決めてください。"),
    service:t("检查本机服务、端口和模型列表。","Check the local server, port and model list.","檢查本機服務、連接埠與模型清單。","로컬 서비스와 포트, 모델 목록을 확인하세요.","ローカルサービス、ポート、モデル一覧を確認してください。"),
    protocol:t("确认服务支持非流式 Chat Completions 响应。","Check support for non-streaming Chat Completions.","確認服務支援非串流 Chat Completions 回應。","비스트리밍 Chat Completions 지원 여부를 확인하세요.","非ストリーミングの Chat Completions に対応しているか確認してください。"),
    limit:t("检查响应大小，确认服务遵守输出上限。","Check response size and whether the server honors the output limit.","檢查回應大小，確認服務遵守輸出上限。","응답 크기와 서버의 출력 제한 적용 여부를 확인하세요.","応答サイズと出力上限の適用状況を確認してください。"),
  };
  const unknown=t("未知","Unknown","未知","알 수 없음","不明");
  const conflict=t("时长矛盾，无法归因","Conflicting times, cause unknown","時長矛盾，無法歸因","시간 불일치로 원인 확인 불가","時間の矛盾により原因不明");
  const next=data.firstMissing;
  return <div className={pane.panel+" "+pane.flow+" "+pane.card} data-stock-diagnosis="">
    <div className={pane.bar}>
      <strong data-diagnosis-count="recorded">{t("已记录","Recorded","已記錄","기록됨","記録済み")} · {data.recorded} / {data.planned}</strong>
      <span data-diagnosis-count="missing">{t("未记录","Missing","未記錄","미기록","未記録")} · {data.missing}</span>
      <span data-diagnosis-count="invalid">{t("已返回但无法判分","Returned but unscorable","已回傳但無法評分","응답 수신 후 채점 불가","応答あり・採点不可")} · {data.invalid}</span>
    </div>
    {next && data.action && <p data-diagnosis-action={data.action}>
      <strong data-first-missing={next.side+"-"+next.slot}>{t("首个未记录位置","First missing result","首個未記錄位置","첫 미기록 위치","最初の未記録位置")} · {next.side} #{next.slot}</strong>
      {"　"}{actions[data.action]}
    </p>}
    {!!data.near.length && <div className={pane.bar}>
      <span>{t("用时达单次时限的 90% 以上","At least 90% of request timeout","用時達單次時限的 90% 以上","개별 제한 시간의 90% 이상","制限時間の 90% 以上")} · {report.timeoutMs} ms</span>
      {data.near.map(({side,slot,ms})=><strong key={side+slot} data-near-timeout={side+"-"+slot}>{side} #{slot} · {ms} ms</strong>)}
    </div>}
    {data.recorded>0 && <details className={pane.divider} data-stock-timing="">
      <summary>{t("首条、后续请求与加载耗时","First, subsequent and load times","首筆、後續請求與載入耗時","첫 요청, 후속 요청 및 로딩 시간","初回・後続の所要時間と読み込み時間")}</summary>
      <div className={pane.flow}>
        <p>{t("全程用时含目录检查，不能推断首字延迟或冷启动。后续至少两条才显示中位数。加载耗时仅采用服务自报值。",
          "Full times include catalog checks. They cannot identify first-token latency or a cold start. A median needs two later records. Load times come only from the server.",
          "全程用時含目錄檢查，無法推斷首字延遲或冷啟動。後續至少兩筆才顯示中位數。載入耗時僅採用服務回報值。",
          "전체 시간에는 목록 확인이 포함되며 첫 토큰 지연이나 콜드 스타트를 판단할 수 없습니다. 후속 기록이 두 건 이상이면 중앙값을 표시합니다. 로딩 시간은 서버 보고값만 사용합니다.",
          "全体時間は一覧の確認を含み、最初のトークンまでの時間やコールドスタートは判断できません。後続が 2 件以上の場合のみ中央値を表示します。読み込み時間はサーバーの報告値です。")}</p>
        <div className={pane.matrix}>{sides.map(k=>{
          const {firstMs,medianMs,entries}=data.lanes[k];
          if(firstMs===null)return null;
          return <div className={pane.cell} data-stock-lane={k} key={k}>
            <strong data-first-ms={firstMs}>{k} · {t("首条","First","首筆","첫 요청","初回")} {firstMs} ms</strong>
            {medianMs!==null&&<div data-median-ms={medianMs}>{t("后续中位数","Later median","後續中位數","후속 중앙값","後続の中央値")} · {medianMs} ms</div>}
            <dl className={pane.list}>
              {entries.map(({slot,ms,load})=><div key={slot}>
                <dt>{k} #{slot} · {ms} ms</dt>
                <dd data-stock-load-ns={k+"-"+slot} data-state={load.state}>
                  {t("加载","Load","載入","로딩","読み込み")} · {load.ns===null?unknown:load.ns+" ns"}
                  {load.state==="conflict"&&<strong> · {conflict}</strong>}
                </dd>
              </div>)}
            </dl>
          </div>;
        })}</div>
      </div>
    </details>}
  </div>;
}
