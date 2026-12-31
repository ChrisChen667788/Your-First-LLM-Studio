"use client";

import {useEffect,useId,useRef} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {sides,stockTasks,type StockSide} from "./inventory";
import {diagnosticCommand,type DiagnosticPlan} from "./stock-diagnostic-plan";
import {useStockDiagnostic} from "./useStockDiagnostic";
import {useDiagnosticText} from "./useDiagnosticText";
import {StockHandoffExport} from "./StockHandoff";
import {StockReplyDetail} from "./StockReplyDetail";
import {DiagnosticFinding,StockDiagnosticResults} from "./StockDiagnosticResults";
import css from "./StockDiagnostic.module.css";
import pane from "./DecisionReturn.module.css";

const names={"lm-studio":"LM Studio",ollama:"Ollama",vllm:"vLLM"};
export type Experiment={plan:DiagnosticPlan;trigger:HTMLButtonElement};

export function StockDiagnosticDialog({experiment,dismiss}:{experiment:Experiment;dismiss:()=>void}){
  const {plan,trigger}=experiment;
  const {slot,side,options,checks}=plan;
  const t=useInterfaceText(),title=useId(),cost=useId();
  const {errors}=useDiagnosticText();
  const dialog=useRef<HTMLDialogElement>(null),notice=useRef<HTMLDivElement>(null);
  const run=useStockDiagnostic(plan);
  const {phase,result,choices,selection,mode,template}=run;
  const busy=phase!=="idle";
  const sequence:StockSide[]=options.order==="AB"?["A","B"]:["B","A"];
  const command=diagnosticCommand(plan,mode,template);
  const only=t("只复现本题","Run this task only","僅重現本題","이 문항만 실행","この問題だけ実行");
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  useEffect(()=>{
    if(result||run.error)notice.current?.focus();
  },[result,run.error]);
  function close(){
    dialog.current?.close();
    dismiss();
    if(trigger.isConnected)trigger.focus({preventScroll:true});
  }
  return <dialog ref={dialog} className={css.dialog+" "+pane.panel} aria-labelledby={title} aria-describedby={cost}
    data-stock-diagnostic={slot} onCancel={e=>{e.preventDefault();close();}}>
    <header>
      <h3 id={title}>{t("单题复现","Single-task check","單題重現","단일 문항 재현","1 問だけ再現")} · #{slot}</h3>
      <button type="button" className="analysis-action" data-diagnostic-close="" onClick={close}>
        {busy?t("停止并关闭","Stop and close","停止並關閉","중지 후 닫기","停止して閉じる"):t("关闭","Close","關閉","닫기","閉じる")}
      </button>
    </header>
    <div className={css.body}>
      <div className={pane.cell}>
        <strong>{side} · <DiagnosticFinding item={plan.before[side]}/></strong>
        {plan.before[side]?.reply&&plan.before[side].status!=="complete"&&<StockReplyDetail reply={plan.before[side].reply}/>}
        <p lang="zh-CN">{stockTasks[slot-1].question}</p>
      </div>
      <div className={pane.flow} id={cost}>
        <div className={pane.bar}>
          <strong>{t("原顺序 · 最多生成 2 次","Original order · up to 2 generations","原順序 · 最多生成 2 次","원래 순서 · 최대 2회 생성","元の順序 · 生成は最大 2 回")}</strong>
          <span>{t("时间上限","Time limit","時間上限","제한 시간","制限時間")} {options.budgetMs/1000} s</span>
        </div>
        <ol className={css.sequence} data-diagnostic-order={options.order}>
          {sequence.map((key,i)=><li key={key} data-diagnostic-step={key}>
            <b>{i+1}</b><strong>{key} · {names[options[key]]}</strong><span>× 1</span>
          </li>)}
        </ol>
        <p>{t(`读取目录最多 ${plan.catalog} 次`,`Up to ${plan.catalog} catalog requests`,`讀取目錄最多 ${plan.catalog} 次`,`목록 요청 최대 ${plan.catalog}회`,`一覧の取得は最大 ${plan.catalog} 回`)}
          {" · "}{t(`执行时额外核查最多 ${checks.extraMax} 次`,`Up to ${checks.extraMax} checks during execution`,`執行時額外核對最多 ${checks.extraMax} 次`,`실행 시 추가 확인 최대 ${checks.extraMax}회`,`実行時の追加確認は最大 ${checks.extraMax} 回`)}</p>
      </div>
      <div className={pane.matrix}>
        <label>{t("输出格式","Output format","輸出格式","출력 형식","出力形式")}
          <select data-diagnostic-mode="" disabled={busy||!!result} value={mode}
            onChange={e=>run.settings(e.target.value==="schema"?"schema":"prompt",template)}>
            <option value="schema">JSON Schema</option>
            <option value="prompt">{t("仅提示","Prompt only","僅提示","프롬프트만","指示のみ")}</option>
          </select>
        </label>
        <label>{t("系统指令","System instruction","系統指令","시스템 지시","システム指示")}
          <select data-diagnostic-template="" disabled={busy||!!result} value={template}
            onChange={e=>run.settings(mode,e.target.value==="compact"?"compact":"standard")}>
            <option value="standard">{t("标准","Standard","標準","표준","標準")}</option>
            <option value="compact">{t("精简","Compact","精簡","간결","簡潔")}</option>
          </select>
        </label>
      </div>
      {!result&&<p data-diagnostic-isolated="">
        {mode!==options.mode||template!=="standard"?t("实验参数已调整。","Experiment settings changed. ","實驗參數已調整。","실험 설정이 변경되었습니다. ","実験設定を変更しました。"):null}
        {t("独立实验，不计分。模型与采样参数不从报告恢复。温度 0，输出上限 224 词元。",
          "Unscored experiment. Models and sampling settings are not restored. Temperature 0, up to 224 output tokens.",
          "獨立實驗，不計分。模型與取樣參數不從報告還原。溫度 0，輸出上限 224 詞元。",
          "점수에 반영되지 않습니다. 모델과 샘플링 설정은 복원하지 않습니다. 온도 0, 최대 224 출력 토큰입니다.",
          "独立した実験で、採点対象外です。モデルとサンプリング設定は復元しません。温度 0、出力上限 224 トークンです。")}
      </p>}
      {!busy&&!result&&<div className={pane.flow}>
        <div className={pane.bar}>
          <button type="button" className="analysis-action" data-diagnostic-catalog="" onClick={run.list}>
            {choices?t("刷新模型","Refresh models","重新整理模型","모델 새로고침","モデルを更新"):
              t("读取本机模型","List local models","讀取本機模型","로컬 모델 불러오기","ローカルモデルを取得")}
          </button>
          <span>{t("只读目录，不生成答案","Read-only, no generation","唯讀目錄，不生成答案","목록만 조회, 생성 없음","一覧のみ取得、生成なし")}</span>
        </div>
        {choices&&<>
          <div className={pane.matrix}>{sides.map(k=>
            <label key={k}>{k} · {names[options[k]]}
              <select value={selection[k]} data-diagnostic-select={k} onChange={e=>run.choose({...selection,[k]:e.target.value})}>
                <option value="">{t("选择本机模型","Select local model","選擇本機模型","로컬 모델 선택","モデルを選択")}</option>
                {choices[k].map(({id,label})=><option key={id} value={id}>{label}</option>)}
              </select>
              {choices[k].filter(v=>v.id===selection[k]&&v.label.length>23).map(v=><bdi key={v.id} dir="ltr">{v.label}</bdi>)}
            </label>
          )}</div>
          {run.duplicate&&<p role="alert">{t("请为两侧选择不同的模型实例。","Choose two distinct model instances.","請選擇兩個不同的模型實例。","서로 다른 모델 인스턴스를 선택하세요.","異なるモデルインスタンスを選んでください。")}</p>}
          <label className={css.confirm}>
            <input type="checkbox" data-diagnostic-confirm="" disabled={!run.ready} checked={run.confirmed} onChange={e=>run.confirm(e.target.checked)}/>
            {t("已确认两侧均在本机运行，同意各发送一次这道公开题。","I verified both targets are local. Send this public task once to each.",
              "已確認兩側均在本機執行，同意各傳送一次這道公開題。","두 모델이 로컬에서 실행됨을 확인했습니다. 공개 문항을 각각 한 번 전송합니다.",
              "両方がローカルで動作することを確認しました。この公開問題を各 1 回送信します。")}
          </label>
          <button type="button" data-diagnostic-start="" className={"analysis-action "+css.primary}
            disabled={!run.ready||!run.confirmed} onClick={run.start}>{only}</button>
        </>}
      </div>}
      {busy&&<div className={pane.bar}>
        <strong role="status">{phase==="catalog"?t("正在读取目录…","Reading catalogs…","正在讀取目錄…","목록 조회 중…","一覧を取得中…"):
          t("正在核对并复测…","Checking and running…","正在核對並複測…","확인 및 재검사 중…","確認・再実行中…")}</strong>
        <button type="button" className="analysis-action" data-diagnostic-stop="" onClick={run.cancel}>{t("停止","Stop","停止","중지","停止")}</button>
      </div>}
      {(result||run.error)&&<div className={pane.flow} ref={notice} tabIndex={-1}>
        {run.error&&<p role="alert" data-diagnostic-error={run.error}>{errors[run.error]}</p>}
        {result&&<>
          <StockDiagnosticResults plan={plan} result={result}/>
          {run.counts&&<StockHandoffExport counts={run.counts}/>}
          <button type="button" className="analysis-action" data-diagnostic-reset="" onClick={run.reset}>
            {t("重新设置","Set up again","重新設定","다시 설정","再設定")}
          </button>
        </>}
      </div>}
      {!busy&&!result&&<details className={pane.divider} data-diagnostic-cli="">
        <summary>{t("预览命令 · 零请求","Preview command · zero requests","預覽指令 · 零請求","명령 미리보기 · 요청 없음","コマンドの確認 · 送信なし")}</summary>
        <code dir="ltr" data-diagnostic-command="">{command}</code>
        <p>{t("用本机名称替换占位符。预览不访问服务。实际执行需另加以下参数并使用新文件名。报告可能含答案，请留在本机。",
          "Replace placeholders locally. Preview makes no requests. To execute, append the flags below with a new filename. Keep the report private as it may contain answers.",
          "以本機名稱替換佔位符。預覽不存取服務。執行時另加以下參數並使用新檔名。報告可能含答案，請留在本機。",
          "자리표시자를 로컬 이름으로 바꾸세요. 미리보기는 요청을 보내지 않습니다. 실행 시 아래 옵션과 새 파일 이름을 추가하세요. 답변이 담길 수 있어 보고서는 로컬에 보관하세요.",
          "プレースホルダーをローカル名に置換します。プレビューは通信しません。実行時に以下の引数と新しいファイル名を追加します。回答を含む場合があるため手元で保管してください。")}</p>
        <code dir="ltr">--run --out inventory-diagnostic.json</code>
      </details>}
    </div>
  </dialog>;
}
