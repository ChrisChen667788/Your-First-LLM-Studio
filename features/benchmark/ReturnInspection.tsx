"use client";

import { useMemo, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { AuditRow, BatchAudit } from "./return-audit";
import { inspectReturnGroups, type InspectionGroup } from "./return-inspection";
import { inspectionCopy } from "./return-inspection-copy";
import css from "./DeviceInsight.module.css";

type Props={
  audit:BatchAudit;
  entries:readonly AuditRow[];
  locate:(file:number,origin:HTMLButtonElement)=>void;
  verify:(file:number)=>void;
  reset:()=>void;
};
const positions=(files:number[])=>files.map(i=>"#"+i).join(" · ");

export function ReturnInspection(props:Props){
  const t=useInterfaceText();
  const [open,setOpen]=useState(false);
  return <details className={css.pane+" min-w-0 [overflow-wrap:anywhere]"} data-return-inspection=""
    onToggle={event=>{
      const shown=event.currentTarget.open;
      setOpen(shown);
      if(!shown)props.reset();
    }}>
    <summary>{t("核对关联文件和缺项","Trace related files and gaps","核對關聯檔案和缺項","연결된 파일과 누락 확인","関連ファイルと不足項目の確認")}</summary>
    {open&&<Inspector {...props}/>}
  </details>;
}

function Inspector({audit,entries,locate,verify,reset}:Props){
  const t=useInterfaceText();
  const {filters,problem,advice}=inspectionCopy(t);
  const groups=useMemo(()=>inspectReturnGroups(entries,audit),[entries,audit]);
  const [filter,setFilter]=useState<keyof typeof filters>(audit.issues.size?"fix":"all");
  const [index,setIndex]=useState(0);
  const options=(Object.keys(filters) as (keyof typeof filters)[]).map(key=>({
    key,count:key==="all"?groups.length:groups.filter(group=>group.kind===key).length
  }));
  const filtered=filter==="all"?groups:groups.filter(group=>group.kind===filter);
  const item:InspectionGroup|undefined=filtered[index];
  function move(i:number){reset();setIndex(i);}
  return <div className="min-w-0 space-y-3">
    <p className="analysis-note">{audit.issues.size?
      t("先核对差异项。序号按选取顺序排列，任一冲突都会暂停整批统计。",
        "Check differences first. Numbers follow file selection order. A conflict pauses all totals.",
        "先核對差異項。序號依選取順序排列，任一衝突都會暫停整批統計。",
        "파일 선택 순서대로 차이를 확인하세요. 충돌이 있으면 전체 집계가 중지됩니다.",
        "選択順の番号で相違点を確認してください。矛盾があると全件の集計が止まります。"):
      t("序号按选取顺序排列。筛选只影响当前视图。仅有自报也可以核实换模机会。",
        "Numbers follow file selection order. Filters only change this view. A self-report can still be checked for a switch opportunity.",
        "序號依選取順序排列。篩選只影響目前檢視。僅有自報也可以核實換模機會。",
        "번호는 파일 선택 순서입니다. 필터는 이 화면에만 적용됩니다. 본인 답변만 있어도 교체 기회를 확인할 수 있습니다.",
        "番号は選択順です。絞り込みは表示のみ変えます。自己申告のみでも切替機会は確認できます。")}</p>
    <div className={css.box}>
      <label>{t("按核对事项筛选","Filter by action","依核對項目篩選","검토 항목 필터","確認内容で絞り込む")}
        <select data-inspect-filter="" value={filter} onChange={e=>{setFilter(e.target.value as keyof typeof filters);move(0);}}>
          {options.map(({key,count})=><option value={key} key={key}>{filters[key]} · {count}</option>)}
        </select>
      </label>
      {!!filtered.length&&<label>{t("跳至文件组","Go to file group","跳至檔案群組","파일 그룹 이동","ファイルの組に移動")}
        <select data-inspect-jump="" value={index} onChange={e=>move(Number(e.target.value))}>
          {filtered.map((group,i)=><option key={i} value={i}>
            {i+1} · {filters[group.kind]} · #{group.files[0]}{group.files.length>1?"…":""}
          </option>)}
        </select>
      </label>}
    </div>
    {!item?<p aria-live="polite" data-inspect-empty="">{t("没有匹配的文件组","No matching groups","沒有符合的檔案群組","일치하는 그룹 없음","該当する組はありません")}</p>:
      <div data-inspect-card={item.kind} className="space-y-3 rounded-xl border border-current/15 p-3">
        <div className={css.flex}>
          <button type="button" className="analysis-action" data-inspect-prev="" disabled={!index} onClick={()=>move(index-1)}>
            {t("上一组","Previous group","上一組","이전 그룹","前の組")}</button>
          <span aria-live="polite">{index+1} / {filtered.length} · {filters[item.kind]}</span>
          <button type="button" className="analysis-action" data-inspect-next="" disabled={index===filtered.length-1} onClick={()=>move(index+1)}>
            {t("下一组","Next group","下一組","다음 그룹","次の組")}</button>
        </div>
        <p className="tabular-nums">{t("关联文件","Related files","關聯檔案","관련 파일","関連ファイル")} · {positions(item.files)}</p>
        {"findings" in item?<ul className="space-y-2">
          {item.findings.map(({reason,files},i)=><li key={i} data-inspect-reason={reason} className="border-t border-current/15 pt-2">
            <p>{problem[reason]}</p>
            {item.kind==="copy"?<p>{positions(files)}</p>:<div className={css.flex}>
              {files.map(f=>audit.issues.has(f)?
                <button key={f} type="button" className="analysis-action" data-inspect-locate={f} onClick={e=>locate(f,e.currentTarget)}>
                  {t("定位","Locate","定位","찾기","移動")} #{f}</button>:<span key={f}>#{f}</span>)}
            </div>}
          </li>)}
        </ul>:<>
          <dl className={css.box}>
            <div><dt>{t("首用记录","Initial record","首用紀錄","첫 기록","初回記録")}</dt><dd>#{item.first}</dd></div>
            <div><dt>{problem.reply}</dt><dd>{item.answer?"#"+item.answer:"—"}</dd></div>
            <div><dt>{t("运行凭据","Run evidence","執行憑據","실행 기록","実行記録")}</dt><dd>{item.evidence?"#"+item.evidence:"—"}</dd></div>
          </dl>
          <p data-inspect-advice={item.advice}>{advice[item.advice]}{item.advice==="missing"&&item.coverage?" · "+(item.coverage.required-item.coverage.covered):""}</p>
          {item.coverage&&<p data-inspect-coverage="">
            {t("共用私题","Shared personal tasks","共用私題","공통 개인 문항","共通の個人課題")} {item.coverage.privateCommon} ·{" "}
            {item.coverage.required?
              t("旧错已测 / 应测","Failures retested / required","舊錯已測 / 應測","재시험한 오답 / 필수","誤答の再試験済み / 必要数")+" "+item.coverage.covered+" / "+item.coverage.required:
              t("没有应复测的旧错","No failures required a retest","沒有應複測的舊錯","다시 확인할 오답 없음","再試験が必要な誤答なし")}
          </p>}
          {item.verify!==undefined&&<button type="button" className="analysis-action" data-inspect-verify={item.verify} onClick={()=>verify(item.verify!)}>
            {t("定位核实项","Locate verification","定位核實項","확인 항목 찾기","照合欄に移動")} #{item.verify}
          </button>}
        </>}
      </div>}
  </div>;
}
