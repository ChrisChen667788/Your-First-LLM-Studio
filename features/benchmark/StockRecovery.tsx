"use client";

import {useMemo,useRef,useState} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {stockCommand,type StockReport} from "./inventory";
import {freshProbeFile} from "./probe-timing";
import {retryCommand} from "./inventory-retry";
import {formatSlots,initialSlots,retryCost,retryOptions,taskSlots,type StockRecipe} from "./stock-recovery";
import {validContextFlags} from "./StockObservationOptions";
import type {StockObservationsFile} from "./stock-observations";
import type {DiagnoseAction} from "./stock-diagnostic";
import {StockIdentityOption} from "./StockIdentityOption";
import {StockFailureCard} from "./StockFailureCard";
import {StockReview} from "./StockReview";
import {StockChecklist} from "./StockChecklist";
import {CriticalOmissions} from "./StockRecipePreview";
import {StockScopeNotice} from "./StockScopeNotice";
import {narrowSelection,scopeChange,sortedSlots,type ScopeEvidence} from "./stock-scope";
import pane from "./DeviceInsight.module.css";
import css from "./InventorySetup.module.css";

export function StockRecovery({report,source,initialPlan,initialObservation,onDiagnose}:{
  initialObservation?:StockObservationsFile;report:StockReport;source:string;initialPlan?:StockRecipe;onDiagnose?:DiagnoseAction;
}){
  const t=useInterfaceText();
  const [chosen,set]=useState(()=>initialSlots(report));
  const [previous,remember]=useState<{slots:number[];restoreIdentity?:boolean}>();
  const [draft,preview]=useState(!!initialPlan);
  const [scope,updateScope]=useState<ScopeEvidence>({});
  const {full}=scopeChange(scope.check);
  const slots=full?taskSlots:chosen;
  const [budget,edit]=useState(String(report.budgetMs/1000));
  const [confirmed,confirm]=useState(false);
  const [out,prepare]=useState("");
  const [critical,mark]=useState<number[]>([]);
  const [identity,attach]=useState(false);
  const [flags,setFlags]=useState("");
  const [generation,reset]=useState(0);
  const first=useRef<HTMLInputElement>(null);
  const panel=useRef<HTMLDetailsElement>(null);
  const heading=useRef<HTMLElement>(null);
  const budgetMs=Math.round(Number(budget)*1000);
  const valid=/^\d{1,4}(?:\.\d{1,3})?$/.test(budget) && budgetMs>=1000 && budgetMs<=1800000;
  const opts=retryOptions(report,budgetMs);
  const cost=retryCost(report,slots,opts.budgetMs);
  const canPrepare=valid&&validContextFlags(flags)&&!!source&&!!slots.length&&!scope.pending&&!draft;
  const invalid=formatSlots(report);
  const reduced=useMemo(()=>narrowSelection(report,slots,critical,scope),[report,slots,critical,scope]);
  function revoke(){
    prepare("");confirm(false);
  }
  function change(next:number[]){
    revoke();remember(undefined);
    set(sortedSlots(next));
  }
  function undo(){
    if(!previous)return;
    change(previous.slots);
    if(previous.restoreIdentity!==undefined){
      attach(previous.restoreIdentity);
      setFlags("");
    }
  }
  function onScope(next:ScopeEvidence){
    revoke();remember(undefined);
    // Never reuse a partial selection created for an abandoned configuration.
    if(full||scopeChange(next.check).full){
      set(initialSlots(report));edit(String(report.budgetMs/1000));
      attach(false);setFlags("");preview(false);reset(n=>n+1);
    }else undo();
    updateScope(next);
  }
  function restore(plan?:StockRecipe){
    change(plan?.slots??initialSlots(report));
    attach(false);setFlags("");preview(false);
    edit(String((plan?.budgetMs??report.budgetMs)/1000));
    mark(plan?.critical??[]);
    reset(n=>n+1);
    first.current?.focus();
  }
  function isolate(slot:number){
    const extend=!flags.includes(" --identity-v2");
    revoke();
    if(slots.length!==1||slots[0]!==slot||extend){
      remember({slots,...(extend?{restoreIdentity:identity}:{})});
      set([slot]);
    }
    if(extend){attach(true);setFlags(" --identity-v2");}
    if(panel.current){
      panel.current.open=true;
      panel.current.querySelector<HTMLInputElement>('[data-retry-slot="'+slot+'"]')?.focus();
    }
  }
  // A retry of a failed retry is still paired against the original report.
  // A new command still requires a fresh confirmation. Never import IDs.
  const recovery={onRetry:!full&&!scope.pending&&!draft&&source?isolate:undefined,onInvalidate:revoke};
  const seconds=(n:number)=>String(Math.ceil(n)/1000)+" s";
  return <>
    {report.stop&&<StockFailureCard report={report} source={source} {...recovery}/>}
    <details ref={panel} className={pane.row} data-stock-recovery="" open={initialPlan?true:undefined}>
      <summary ref={heading} tabIndex={0}>{full?t("新建双侧初测","New paired run","新增雙側初測","새 양측 검사","両側で新規テスト"):
        t("选择补测题目","Choose tasks to rerun","選擇補測題目","재검사할 문항 선택","再テストする問題を選択")} · {slots.length} / {taskSlots.length}</summary>
      {full&&scope.check?<StockScopeNotice result={scope.check}/>:
        <p>{t("默认选中缺答题。每题两侧都重跑，初测结果保留。","Missing tasks are preselected. Both sides rerun. The original stays intact.","預選缺答題。每題兩側都重跑，保留初測結果。","누락 문항을 미리 선택합니다. 양쪽을 다시 실행하며 원본은 유지됩니다.","未回答の問題を初期選択します。両側で再実行し、初回結果を残します。")}</p>}
      <fieldset className={css.slots} disabled={full}>
        <legend>{t("题号","Task numbers","題號","문항 번호","問題番号")}</legend>
        <div className={pane.flex}>{taskSlots.map(slot=><label key={slot}>
          <input ref={slot===1?first:undefined} type="checkbox" data-retry-slot={slot} checked={slots.includes(slot)}
            onChange={e=>change(e.target.checked?[...slots,slot]:slots.filter(i=>i!==slot))}/> {slot}
        </label>)}</div>
      </fieldset>
      {!full&&<>
      <CriticalOmissions slots={slots} critical={critical} include={()=>{change([...slots,...critical]);first.current?.focus();}}/>
      <div className={pane.flex}>
        <button className="analysis-action" type="button" data-add-format="" disabled={!invalid.some(i=>!slots.includes(i))} onClick={()=>change([...slots,...invalid])}>
          {t("加选格式错误","Add format errors","加入格式錯誤","형식 오류 추가","形式エラーを追加")} · {invalid.length}</button>
        <button className="analysis-action" type="button" data-retry-reset="" onClick={()=>restore()}>
          {t("恢复默认选择","Restore defaults","恢復預設選擇","기본 선택 복원","初期選択に戻す")}</button>
      </div>
      {(reduced||previous)&&<div className={pane.flex+" "+css.undo}>
        {previous?<button type="button" data-scope-undo="" className="analysis-action" onClick={()=>{
          undo();first.current?.focus();
        }}>{t("撤销选择","Undo selection","撤銷選擇","선택 취소","選択を元に戻す")}{previous.slots.length?" · "+previous.slots.join(", "):""}</button>:
          reduced&&<button type="button" data-scope-narrow="" disabled={draft} className="analysis-action" onClick={()=>{
            change(reduced);remember({slots});first.current?.focus();
          }}>{t("仅保留未通过、结果变化或必答题","Keep failures, gaps, changed verdicts and required tasks","只保留未通過、結果變動或必答題","실패·누락·판정 변경·필수 문항만 유지","不正解・未回答・判定変化・必須のみ残す")} · {reduced.join(", ")}</button>}
      </div>}
      </>}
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
      <p>{t("每侧首题按首次耗时估算，后续用中位数。横线表示记录不足。额外核对也会占用总时限。",
        "Each side uses its first call, then its median. A dash means insufficient history. Extra checks also use the time budget.",
        "每側首題採首次耗時，後續用中位數。橫線表示資料不足。額外核對也會占用總時限。",
        "각 측의 첫 문항은 첫 소요 시간, 이후는 중앙값을 씁니다. 기록 부족은 대시로 표시합니다. 추가 확인 시간도 포함됩니다.",
        "各側の初回と以降の中央値で推定します。履歴不足は横線で表示します。追加の確認も制限時間に含みます。")}</p>
      {!full&&<StockChecklist key={generation} report={report} slots={slots} critical={critical} budgetMs={opts.budgetMs}
        valid={valid} restore={restore} initialPlan={generation===0?initialPlan:undefined}
        onDraft={pending=>{preview(pending);revoke();remember(undefined);}}/>}
      {scope.pending&&<p>{t("请先完成配置核对或清空附档。","Compare the settings or clear the details first.","請先完成設定核對或清空附檔。","먼저 설정을 비교하거나 파일을 지우세요.","先に設定を照合するかファイルをクリアしてください。")}</p>}
      {!source?<p role="status">{t("无法校验原文件。请在本机安全环境中打开。","Cannot verify the source file. Use a secure local context.","無法核對原檔，請在安全的本機環境開啟。","원본을 확인할 수 없습니다. 안전한 로컬 환경에서 여세요.","元ファイルを確認できません。安全なローカル環境で開いてください。")}</p>:<>
        <p dir="ltr" data-retry-order="">{report.order.split("").join(" → ")} · {slots.join(", ")||"—"} · {report.mode==="schema"?"JSON Schema":t("仅提示","Prompt only","僅提示","프롬프트만","指示のみ")} · {seconds(report.timeoutMs)}</p>
        <StockIdentityOption retry value={identity} services={opts} flags={flags} taskCount={slots.length}
          changeFlags={v=>{setFlags(v);if(previous)remember({slots:previous.slots});revoke();}}
          change={v=>{attach(v);if(!v)setFlags("");if(previous)remember({slots:previous.slots});revoke();}}/>
        <label className={css.confirm}><input data-retry-confirm="" type="checkbox" checked={confirmed} disabled={!canPrepare}
          onChange={e=>{confirm(e.target.checked);prepare("");}}/>
          {full?t("已确认新配置，A、B 两侧将重跑全部题。","I checked the new setup. Rerun every task on A and B.","已確認新配置，A、B 雙方將重跑全部題。","새 설정을 확인했습니다. A와 B 모두 전체 문항을 다시 실행합니다.","新しい設定を確認し、A と B の全問を再実行します。"):
            t("已核对两侧模型、量化和设备与初测一致。报告无法自动确认这些信息。","I checked both models, quantizations and devices against the original. Reports cannot verify them.","已核對兩側模型、量化與裝置與初測一致。報告無法自動確認。","양쪽 모델, 양자화 및 기기가 원본과 같은지 확인했습니다. 보고서만으로는 검증할 수 없습니다.","両側のモデル、量子化、端末が初回と同じことを確認しました。レポートだけでは検証できません。")}</label>
        <button type="button" className="analysis-action" data-retry-prepare="" disabled={!canPrepare||!confirmed}
          onClick={()=>prepare(freshProbeFile().replace("total-pairs-","inventory-"))}>
          {full?t("生成初测命令","Prepare new run","產生初測命令","초기 검사 명령 생성","初回テストコマンドを作成"):
            t("生成补测命令","Prepare rerun commands","產生補測命令","재검사 명령 생성","再テストコマンドを作成")}</button>
        {out&&canPrepare&&confirmed&&<>
          <p>{t("替换两个模型 ID 和必要的端口。第一行预览，第二行手动执行。输出包含回答。","Set model IDs and any custom ports. Preview with the first line. Run the second manually. Output includes answers.","替換模型 ID 和必要的連接埠。首行預覽，第二行手動執行。輸出含回答。","모델 ID와 필요 시 포트를 바꾸세요. 첫 줄은 미리보기, 둘째 줄은 직접 실행합니다. 출력에 답변이 포함됩니다.","モデル ID と必要なポートを変更。1 行目は確認、2 行目は手動実行です。出力に回答を含みます。")}</p>
          {[false,true].map(run=><code key={String(run)} data-retry-command={String(run)} dir="ltr">
            {full?stockCommand(opts,out,run):retryCommand(opts,out,run,slots,source)}{identity?flags||" --identity":""}</code>)}
        </>}
      </>}
    </details>
    <StockReview initialObservation={initialObservation} report={report} source={source} critical={critical} recovery={recovery}
      onDiagnose={onDiagnose} onCritical={v=>{mark(v);remember(undefined);revoke();}}
      onScope={onScope} onPlan={()=>{if(panel.current)panel.current.open=true;heading.current?.focus();}}/>
  </>;
}
