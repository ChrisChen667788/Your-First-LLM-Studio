"use client";

import {useRef,useState} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import type {StockReport} from "./inventory";
import {freshProbeFile} from "./probe-timing";
import {retryCommand,type StockRetry} from "./inventory-retry";
import {formatSlots,initialSlots,retryCost,retryOptions,taskSlots,type StockRecipe} from "./stock-recovery";
import {StockCorrection} from "./StockCorrection";
import {StockAttempts} from "./StockAttempts";
import {StockChecklist} from "./StockChecklist";
import pane from "./DeviceInsight.module.css";
import css from "./InventorySetup.module.css";

export function StockRecovery({report,source}:{report:StockReport;source:string}){
  const t=useInterfaceText();
  const [slots,set]=useState(()=>initialSlots(report));
  const [budget,edit]=useState(String(report.budgetMs/1000));
  const [confirmed,confirm]=useState(false);
  const [out,prepare]=useState("");
  const [critical,mark]=useState<number[]>([]);
  const [retry,select]=useState<StockRetry>();
  const [generation,reset]=useState(0);
  const first=useRef<HTMLInputElement>(null);
  const budgetMs=Math.round(Number(budget)*1000);
  const valid=/^\d{1,4}(?:\.\d{1,3})?$/.test(budget) && budgetMs>=1000 && budgetMs<=1800000;
  const opts=retryOptions(report,budgetMs);
  const cost=retryCost(report,slots,opts.budgetMs);
  const canPrepare=valid&&!!source&&!!slots.length;
  const invalid=formatSlots(report);
  function change(next:number[]){
    prepare("");confirm(false);
    set(taskSlots.filter(slot=>next.includes(slot)));
  }
  function restore(plan?:StockRecipe){
    change(plan?.slots??initialSlots(report));
    edit(String((plan?.budgetMs??report.budgetMs)/1000));
    mark(plan?.critical??[]);
    reset(n=>n+1);
    first.current?.focus();
  }
  const seconds=(n:number)=>String(Math.ceil(n)/1000)+" s";
  return <>
    <details className={pane.row} data-stock-recovery="">
      <summary>{t("选择补测题目","Choose tasks to rerun","選擇補測題目","재검사할 문항 선택","再テストする問題を選択")} · {slots.length} / {taskSlots.length}</summary>
      <p>{t("默认选中缺答题。每题两侧都重跑，初测结果保留。","Missing tasks are preselected. Both sides rerun. The original stays intact.","預選缺答題。每題兩側都重跑，保留初測結果。","누락 문항을 미리 선택합니다. 양쪽을 다시 실행하며 원본은 유지됩니다.","未回答の問題を初期選択します。両側で再実行し、初回結果を残します。")}</p>
      <fieldset className={css.slots}>
        <legend>{t("题号","Task numbers","題號","문항 번호","問題番号")}</legend>
        <div className={pane.flex}>{taskSlots.map(slot=><label key={slot}>
          <input ref={slot===1?first:undefined} type="checkbox" data-retry-slot={slot} checked={slots.includes(slot)}
            onChange={e=>change(e.target.checked?[...slots,slot]:slots.filter(i=>i!==slot))}/> {slot}
        </label>)}</div>
      </fieldset>
      <div className={pane.flex}>
        <button className="analysis-action" type="button" data-add-format="" disabled={!invalid.some(i=>!slots.includes(i))} onClick={()=>change([...slots,...invalid])}>
          {t("加选格式错误","Add format errors","加入格式錯誤","형식 오류 추가","形式エラーを追加")} · {invalid.length}</button>
        <button className="analysis-action" type="button" data-retry-reset="" onClick={()=>restore()}>
          {t("恢复默认选择","Restore defaults","恢復預設選擇","기본 선택 복원","初期選択に戻す")}</button>
      </div>
      <div className={pane.box}>
        <label>{t("总时限（秒）","Budget (seconds)","總時限（秒）","총 제한 시간(초)","合計制限（秒）")}
          <input inputMode="decimal" type="text" data-retry-budget="" aria-invalid={!valid} value={budget}
            onChange={e=>{edit(e.target.value);prepare("");confirm(false);}}/>
        </label>
        <div>{t("生成请求","Generations","生成請求","생성 요청","生成リクエスト")}<strong data-retry-size="">{cost.requests}</strong></div>
        <div>{t("已有耗时记录","Recorded timings","已有耗時記錄","기록된 시간","計測済み")}<strong data-retry-coverage="">{cost.covered} / {cost.requests}</strong></div>
        <div>{t("历史估时","Past-time estimate","歷史估時","기록 기반 추정","履歴による目安")}<strong data-retry-estimate="">{cost.estimateMs===null?"—":seconds(cost.estimateMs)}</strong></div>
        <div>{t("请求时间上限","Request time cap","請求時間上限","요청 시간 상한","リクエスト上限")}<strong data-retry-upper="">{valid?seconds(cost.upperMs):"—"}</strong></div>
      </div>
      {!valid?<p role="alert">{t("请输入 1 至 1800 秒，最多三位小数。","Enter 1–1800 seconds, up to three decimals.","請輸入 1 至 1800 秒，最多三位小數。","1~1800초, 소수점 세 자리까지 입력하세요.","1～1800 秒、小数第 3 位まで入力してください。")}</p>:
        cost.over&&<p role="status" data-retry-over="">{t("预计会超时，请减少题数或延长时限。","May time out. Select fewer tasks or increase the budget.","預計會逾時，請減少題數或延長時限。","예상 시간이 초과됩니다. 문항을 줄이거나 시간을 늘리세요.","制限を超える見込みです。問題を減らすか時間を延長してください。")}</p>}
      <p>{t("每侧首条用时只算一次，后续按中位数估算。缺少记录时显示横线。另有两次目录预检。","Each side uses one first call, then its median. A dash means insufficient history. Two catalog checks are extra.","每側首筆只計一次，其餘採中位數。資料不足顯示橫線。另有兩次目錄預檢。","각 측의 첫 요청과 이후 중앙값을 사용합니다. 기록 부족은 대시로 표시합니다. 목록 확인은 두 번 별도입니다.","各側の初回と以降の中央値で推定します。履歴不足は横線で示します。別に 2 回の一覧確認があります。")}</p>
      <StockChecklist key={generation} report={report} slots={slots} critical={critical} budgetMs={opts.budgetMs} valid={valid} restore={restore}/>
      {!source?<p role="status">{t("无法校验原文件。请在本机安全环境中打开。","Cannot verify the source file. Use a secure local context.","無法核對原檔，請在安全的本機環境開啟。","원본을 확인할 수 없습니다. 안전한 로컬 환경에서 여세요.","元ファイルを確認できません。安全なローカル環境で開いてください。")}</p>:<>
        <p dir="ltr" data-retry-order="">{report.order.split("").join(" → ")} · {slots.join(", ")||"—"} · {report.mode==="schema"?"JSON Schema":t("仅提示","Prompt only","僅提示","프롬프트만","指示のみ")} · {seconds(report.timeoutMs)}</p>
        <label className={css.confirm}><input data-retry-confirm="" type="checkbox" checked={confirmed} disabled={!canPrepare}
          onChange={e=>{confirm(e.target.checked);prepare("");}}/>
          {t("已核对两侧模型、量化和设备与初测一致。报告无法自动确认这些信息。","I checked both models, quantizations and devices against the original. Reports cannot verify them.","已核對兩側模型、量化與裝置與初測一致。報告無法自動確認。","양쪽 모델, 양자화 및 기기가 원본과 같은지 확인했습니다. 보고서만으로는 검증할 수 없습니다.","両側のモデル、量子化、端末が初回と同じことを確認しました。レポートだけでは検証できません。")}</label>
        <button type="button" className="analysis-action" data-retry-prepare="" disabled={!canPrepare||!confirmed}
          onClick={()=>prepare(freshProbeFile().replace("total-pairs-","inventory-"))}>
          {t("生成补测命令","Prepare rerun commands","產生補測命令","재검사 명령 생성","再テストコマンドを作成")}</button>
        {out&&canPrepare&&confirmed&&<>
          <p>{t("替换两个模型 ID 和必要的端口。第一行预览，第二行手动执行。输出包含回答。","Set model IDs and any custom ports. Preview with the first line. Run the second manually. Output includes answers.","替換模型 ID 和必要的連接埠。首行預覽，第二行手動執行。輸出含回答。","모델 ID와 필요 시 포트를 바꾸세요. 첫 줄은 미리보기, 둘째 줄은 직접 실행합니다. 출력에 답변이 포함됩니다.","モデル ID と必要なポートを変更。1 行目は確認、2 行目は手動実行です。出力に回答を含みます。")}</p>
          {[false,true].map(run=><code key={String(run)} data-retry-command={String(run)} dir="ltr">{retryCommand(opts,out,run,slots,source)}</code>)}
        </>}
      </>}
    </details>
    {source&&<StockAttempts report={report} source={source} onChange={select}/>}
    <StockCorrection report={report} critical={critical} onCritical={mark} retry={retry}/>
  </>;
}
