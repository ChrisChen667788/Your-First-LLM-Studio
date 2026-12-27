import { useEffect,useMemo,useRef,useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { assessBatch,type BatchAnalysis,type BatchPair } from "./personal-json-batch";
import type { JsonPolicy } from "./personal-json-check";
import { BatchHistoryTable } from "./BatchHistoryTable";
import {
  compareBatchHistory,historyRule,makeBatchHistory,openBatchHistory,writeBatchHistory,
  type BatchReference,type HistoryIssue,
} from "./batch-history";
import pane from "./DecisionReturn.module.css";
import layout from "./PersonalJsonCheck.module.css";

type Props={
  pairs:BatchPair[];analysis:BatchAnalysis;rule:JsonPolicy;
  apply:(rule:JsonPolicy)=>void;undo?:()=>void;
};

export function BatchHistory(props:Props) {
  const t=useInterfaceText();
  const [open,toggle]=useState(false);
  return <details className={pane.divider} data-batch-history="" onToggle={e=>toggle(e.currentTarget.open)}>
    <summary>{t("计数摘要与规则复用","Batch summary and rule reuse","計數摘要與規則重用","집계 요약 및 규칙 재사용","集計概要とルールの再利用")}</summary>
    {open && <HistoryFiles {...props}/>}
  </details>;
}

function HistoryFiles({pairs,analysis,rule,apply,undo}:Props) {
  const t=useInterfaceText();
  const [legacy,select]=useState(false);
  const [reference,remember]=useState<BatchReference>();
  const [issue,fail]=useState<HistoryIssue|"save">();
  const [reading,wait]=useState(false);
  const ticket=useRef(0),input=useRef<HTMLInputElement>(null),trigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>()=>{ticket.current++;},[]);
  const message=useRef<HTMLDivElement>(null);
  const current=useMemo(()=>makeBatchHistory(analysis,rule),[analysis,rule]);
  const preview=useMemo(()=>writeBatchHistory(analysis,rule,legacy),[analysis,rule,legacy]);
  const trial=useMemo(()=>{
    if(!reference || !compareBatchHistory(current,reference).changedRules?.length)return;
    const proposed=historyRule(reference);
    if(proposed)return {proposed,counts:assessBatch(pairs,proposed).counts};
  },[reference,current,pairs]);
  const errors:Record<HistoryIssue|"save",string>={
    size:t("请选择 2 KiB 以内的非空摘要。","Choose a nonempty summary up to 2 KiB.","請選擇 2 KiB 以內的非空摘要。","2 KiB 이하의 빈 파일이 아닌 요약을 선택하세요.","空ではない 2 KiB 以下の概要を選んでください。"),
    encoding:t("无法读取，请选用 UTF-8 文件。","Could not read this file. Choose UTF-8.","無法讀取，請選擇 UTF-8 檔案。","UTF-8 파일을 선택하세요.","UTF-8 のファイルを選択してください。"),
    format:t("文件格式不符，请选用此处下载的摘要。","Choose an original summary downloaded here.","格式不符，請選用此處下載的摘要。","여기서 다운로드한 원본 요약을 사용하세요.","ここで保存した元の概要を選択してください。"),
    version:t("仅支持 JSONL 计数摘要 v1 和 v2。","Only v1 and v2 JSONL count summaries are supported.","僅支援 JSONL 計數摘要 v1 與 v2。","JSONL 집계 요약 v1 및 v2만 지원합니다.","JSONL 集計概要 v1 と v2 のみ対応しています。"),
    counts:t("计数不一致，请重新导出。","Inconsistent counts. Export again.","計數不一致，請重新匯出。","집계가 일치하지 않습니다. 다시 내보내세요.","件数が一致しません。再度書き出してください。"),
    save:t("下载失败，请重试。","Download failed. Try again.","下載失敗，請重試。","다운로드하지 못했습니다. 다시 시도하세요.","保存できませんでした。再試行してください。"),
  };
  function clear() {
    ticket.current++;
    wait(false);fail(undefined);remember(undefined);
    trigger.current?.focus();
  }
  async function load(file:File) {
    clear();
    const id=ticket.current;
    wait(true);
    const data=await openBatchHistory(file);
    if(id!==ticket.current)return;
    wait(false);
    if("issue" in data)fail(data.issue);else remember(data.data);
  }
  function save() {
    try {
      const url=URL.createObjectURL(new Blob([preview],{type:"application/json"}));
      try {
        const link=document.createElement("a");
        link.href=url;link.download=legacy?"json-lines-counts.json":"json-lines-counts-v2.json";link.click();
        if(issue==="save")fail(undefined);
      } finally {setTimeout(()=>URL.revokeObjectURL(url),1500);}
    } catch { fail("save"); }
  }
  const label=t("打开参考摘要","Open reference","開啟參考摘要","참조 열기","参照を開く");
  return <div className={pane.flow}>
    <p>{t("默认下载 v2，含本批计数和五条规则。旧工具请选择 v1，仅含合并计数。两版均不含题目、编号、路径或答案。小样本可能被识别。",
      "The default v2 file includes this batch’s totals and five rules. Use v1 for older tools that read combined counts only. Neither includes prompts, IDs, paths or answers. Small samples may be identifiable.",
      "預設下載 v2，含本批計數與五條規則。舊工具請選 v1，僅含合併計數。兩版均不含題目、編號、路徑或答案。小樣本可能被辨識。",
      "기본 v2에는 집계와 다섯 규칙이 포함됩니다. 이전 도구는 합계만 담은 v1을 선택하세요. 문항, ID, 경로, 답변은 없지만 적은 표본은 식별될 수 있습니다.",
      "標準の v2 は今回の集計と 5 つのルールを保存します。旧ツールには合計のみの v1 を選択してください。問題、ID、パス、回答を含みませんが、少数の標本は特定される場合があります。")}</p>
    <div className={pane.bar}>
      <button ref={trigger} className="analysis-action" type="button" data-history-open="" onClick={()=>input.current?.click()}>{label}</button>
      <input hidden type="file" ref={input} accept=".json,application/json" data-history-file="" aria-label={label} onChange={e=>{
        const file=e.currentTarget.files?.[0];
        e.currentTarget.value="";
        if(file)void load(file);
      }}/>
      {(reference||issue||reading)&&<button type="button" className="analysis-action" data-history-clear="" onClick={clear}>
        {reading?t("取消","Cancel","取消","취소","キャンセル"):t("清除参考","Clear reference","清除參考","참조 지우기","参照を消去")}
      </button>}
    </div>
    {reading&&<span role="status">{t("读取中…","Reading…","讀取中…","읽는 중…","読み込み中…")}</span>}
    {issue&&<p role="alert" data-history-error={issue}>{errors[issue]}</p>}
    <BatchHistoryTable key={reference?"compare":"single"} current={current} reference={reference}/>
    {(trial||undo)&&<div className={pane.card}>
      <div role="status" data-history-trial="" tabIndex={-1} ref={message}>{trial?<>
        {t("按参考规则试算本批通过数","Passes with reference rules","依參考規則試算本批通過數","참조 규칙으로 이번 집계 시험","参照ルールで今回の合格数を試算")} · {current.trialPassed} → {trial.counts.trialPassed} / {current.expected}
      </>:t("已应用参考规则，仅更改本批试算。","Reference rules applied only to this trial.","已套用參考規則，僅變更本批試算。","이번 시험에만 참조 규칙이 적용되었습니다.","今回の試算にのみ参照ルールを適用しました。")}</div>
      <div className={pane.bar}>
        {trial&&<button type="button" className="analysis-action" data-history-apply="" onClick={()=>{apply(trial.proposed);message.current?.focus();}}>
          {t("本批使用参考规则","Apply rules to this batch","本批使用參考規則","이번 일괄 검사에 적용","今回に参照ルールを適用")}
        </button>}
        {undo&&<button type="button" className="analysis-action" data-history-undo="" onClick={()=>{undo();trigger.current?.focus();}}>
          {t("撤销规则替换","Undo rule change","復原規則替換","규칙 변경 취소","ルールの変更を取り消す")}
        </button>}
      </div>
    </div>}
    <label className={layout.show}><input type="checkbox" data-history-v1="" checked={legacy} onChange={e=>select(e.currentTarget.checked)}/>
      {t("为旧工具导出 v1","Export v1 for older tools","為舊工具匯出 v1","이전 도구용 v1 내보내기","旧ツール用に v1 で書き出す")}
    </label>
    <details className={pane.divider} data-history-preview="">
      <summary>{t("预览本批下载内容","Preview this download","預覽本批下載內容","다운로드 미리 보기","保存内容を確認")} · {legacy?"v1":"v2"}</summary>
      <pre className={layout.path} dir="ltr">{preview}</pre>
    </details>
    <div className={pane.bar}><button type="button" className="analysis-action" data-jsonl-export="" onClick={save}>
      {t("下载本批摘要","Download current summary","下載本批摘要","이번 요약 다운로드","今回の概要を保存")} · {legacy?"v1":"v2"}
    </button></div>
  </div>;
}
