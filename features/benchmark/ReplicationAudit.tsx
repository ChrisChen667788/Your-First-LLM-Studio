"use client";

import { useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useDeviceReportText } from "./device-report-copy";
import { auditReplicas, blank, cohortSummary, compareRepeatTasks, readCohortSummary, type Assignments, type CohortSummary } from "./replication-audit";
import type { RepeatEntry } from "./device-replication";
import type { Receipt } from "./device-receipt";
import styles from "./DeviceInsight.module.css";
import css from "./ReplicationAudit.module.css";

type Props = { base:Receipt; entries: RepeatEntry[]; direct:boolean };
type Audit = ReturnType<typeof auditReplicas>;

export function ReplicationAudit(props: Props) {
  const ui=useInterfaceText();
  const [open,setOpen]=useState(false);
  return <details className={styles.pane+" "+css.section} data-replica="audit" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{ui("核对设备与复测人员","Check devices and operators","核對裝置與複測人員","기기와 측정자 확인","端末と再測定者を確認")}</summary>
    {open && <Review {...props}/>}
  </details>;
}

function Review({base,entries,direct}:Props) {
  const ui=useInterfaceText();
  const [assignments,assign]=useState<Assignments>({});
  const [selected,select]=useState(0);
  const data=useMemo(()=>auditReplicas(base,entries,assignments,direct),[base,entries,assignments,direct]);
  const row=data.assessed.find(r=>r.slot===selected) ?? data.assessed[0];
  const labels={
    excluded:ui("先修复上方的排除原因","Resolve the exclusion above","先修正上方的排除原因","위 제외 사유 확인","上の除外理由を解消してください"),
    indirect:ui("未直接沿用 A 的完整配方","Not a direct full repeat of A","未直接沿用 A 的完整設定","A의 직접 전체 재실행이 아님","A の直接の完全な再測定ではありません"),
    unassigned:ui("人员或设备待核实","Operator or device unknown","人員或裝置待確認","측정자 또는 기기 미확인","実施者か端末が未確認です"),
    conflict:ui("同一设备的芯片或内存不符，请核对分组","Conflicting chip or memory for this device. Check groups.","同一裝置的晶片或記憶體不符，請核對分組","같은 기기의 칩 또는 메모리가 다릅니다","同じ端末でチップかメモリが異なります"),
    unknown:ui("缺少设备信息","Missing hardware details","缺少裝置資訊","기기 정보 누락","端末情報が不足"),
    sameDevice:ui("同一设备复跑","Same device","同一裝置重跑","같은 기기","同一端末"),
    sameOperator:ui("同一人换设备","Same operator, another device","同一人換裝置","같은 측정자, 다른 기기","同じ人が別の端末で測定"),
    reported:ui("自述由他人在另一台设备复测","Reported repeat by another person on another device","自述由他人在另一台裝置複測","다른 사람이 다른 기기에서 재측정했다고 보고함","別の人が別端末で再測定したとの申告"),
  };
  if(!row) return null;
  const axes={
    chip:ui("芯片","Chip","晶片","칩","チップ"),memory:ui("内存","Memory","記憶體","메모리","メモリ"),
    os:ui("系统","OS","系統","OS","OS"),arch:ui("架构","Architecture","架構","아키텍처","アーキテクチャ"),
    release:ui("系统版本","OS release","系統版本","OS 버전","OS バージョン"),
    sensor:ui("压力传感器","Pressure sensor","壓力感測器","메모리 센서","メモリセンサー"),
    warm:ui("预热前驻留","Loaded before warm-up","預熱前駐留","예열 전 로드","事前ロード"),
  };
  const field=(key:"operator"|"machine",title:string)=>
    <label>{title}<select data-group={key} value={row[key]} onChange={e=>{
      const next=Number(e.currentTarget.value);
      assign(prev=>({...prev,[row.slot]:{...(prev[row.slot]??blank),[key]:next}}));
    }}>
      <option value="0">{ui("未核实","Unconfirmed","未確認","미확인","未確認")}</option>
      <option value="1">A</option>
      {Array.from({length:8},(_,i)=><option key={i} value={i+2}>{String.fromCharCode(66+i)}</option>)}
    </select></label>;
  return <div className={css.stack}>
    <p>{ui("A 为基准。同一人或同一设备请沿用相同字母。人员和设备分开编号，收起面板即清除。",
      "A is the original. Reuse a letter for the same person or machine. The two lists are separate and clear on close.",
      "A 為基準。相同人員或裝置請沿用相同字母，兩者分開編號，收起後清除。",
      "기준은 A입니다. 같은 사람과 기기에 각각 같은 문자를 쓰세요. 닫으면 초기화됩니다.",
      "基準は A です。同じ人や端末には同じ記号を使います。人と端末は別々に指定し、閉じると消去されます。")}</p>
    <div className={styles.box}>
      <label>{ui("对照文件","Compare file","對照檔案","비교 파일","比較ファイル")}
        <select data-group="slot" value={row.slot} onChange={e=>select(Number(e.currentTarget.value))}>
          {data.assessed.map(r=><option value={r.slot} key={r.slot}>#{r.slot} · {labels[r.reason]}</option>)}
        </select>
      </label>
      {row.matching && row.direct && <>
        {field("operator",ui("操作人","Operator","操作人","측정자","実施者"))}
        {field("machine",ui("执行设备","Host device","執行裝置","실행 기기","実行端末"))}
      </>}
    </div>
    <p role="status" data-reason={row.reason}>{labels[row.reason]}</p>
    <dl className={css.metrics}>{(Object.keys(axes) as Array<keyof typeof axes>).map(key=>
      <div key={key}><dt>{axes[key]}</dt><dd>{row.diff[key]==null ? ui("未知","Unknown","未知","알 수 없음","不明") :
        row.diff[key] ? ui("相同","Same","相同","같음","同じ") : ui("不同","Differs","不同","다름","異なる")}</dd></div>)}</dl>
    <p className="analysis-note">{ui("配置相同也可能是两台设备。系统、传感器或预热条件不同，不能把速度差异归因于芯片。",
      "Matching specs do not identify a machine. OS, sensor or warm-up differences confound chip comparisons.",
      "規格相同也可能是兩台裝置。系統、感測器或預熱不同，不能將速度差歸因於晶片。",
      "사양이 같아도 다른 기기일 수 있습니다. OS, 센서, 예열이 다르면 칩 효과로 볼 수 없습니다.",
      "同じ仕様でも別端末の場合があります。OS、センサー、事前ロードが異なる場合、速度差をチップに帰属できません。")}</p>
    {row.matching && <Changes key={row.slot} base={base} other={row.run} slot={row.slot}/>}
    <Counts value={cohortSummary(data,entries.length,true)}/>
    {data.conflict && <p role="alert">{labels.conflict}</p>}
    <button type="button" className="analysis-action" onClick={()=>assign({})}>{ui("重置分组","Reset groups","重設分組","그룹 초기화","グループをリセット")}</button>
    <Exchange key={JSON.stringify(assignments)} data={data} total={entries.length}/>
  </div>;
}

function Changes({base,other,slot}:{base:Receipt;other:Receipt;slot:number}) {
  const ui=useInterfaceText();
  const {locale}=useDeviceReportText();
  const [level,setLevel]=useState(base.recipe.levels[0]);
  const [filter,choose]=useState("loss");
  const view=useMemo(()=>compareRepeatTasks(base,other,level),[base,other,level]);
  if (!view) return null;
  const n=(v:number|null)=>v==null?"—":v.toLocaleString(locale,{maximumFractionDigits:2,signDisplay:"exceptZero"});
  const filters={
    loss:ui("达标次数减少","Fewer passes","達標次數減少","통과 감소","合格数が減少"),
    gain:ui("达标次数增加","More passes","達標次數增加","통과 증가","合格数が増加"),
    missed:ui("两边均未达标","Neither ever passed","兩邊均未達標","양쪽 모두 미통과","両方とも未達"),
    unstable:ui("窗口间结果有变","Varies by window","視窗間結果有變","구간별 변동","区間ごとに変動"),
    all:ui("全部题目","All tasks","全部題目","모든 문제","全問"),
  };
  const rows=view.tasks?.filter(r=>filter==="all" || r.direction===filter || (filter==="missed" && r.missed) || (filter==="unstable" && r.unstable));
  return <details className={styles.pane+" "+css.section}>
    <summary>{ui("哪些题影响了差异","What changed by task","哪些題影響了差異","문제별 차이","課題ごとの違い")}</summary>
    <div className={styles.box}>
      <label>{ui("请求并发","In flight","同時請求","동시 요청","同時要求")}
        <select value={level} onChange={e=>setLevel(Number(e.currentTarget.value))}>{base.recipe.levels.map(v=><option key={v}>{v}</option>)}</select>
      </label>
      {view.tasks && <label>{ui("筛选","Filter","篩選","필터","絞り込み")}<select value={filter} onChange={e=>choose(e.currentTarget.value)}>
        {Object.entries(filters).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>}
    </div>
    <p>{ui("所选复测减去 A，固定并发窗口。— 表示数据不足或首字计时方式不同。",
      "Selected repeat minus A, fixed load. — means insufficient data or different first-text clocks.",
      "所選複測減去 A，固定並發視窗。— 表示資料不足或首字計時不同。",
      "고정 부하에서 선택 결과와 A의 차이입니다. — 는 자료 부족 또는 첫 글자 측정 차이입니다.",
      "固定負荷で選択した再測定から A を引いた差です。— はデータ不足か初回表示の計測方法が異なります。")}</p>
    <dl className={css.metrics}>
      <div><dt>{ui("按时正确","On-time correct","準時正確","기한 내 정답","時間内正解")}</dt><dd>{n(view.kept)}</dd></div>
      <div><dt>{ui("每分钟达标","Passes/min","每分鐘達標","분당 통과","合格数/分")}</dt><dd>{n(view.rate)}</dd></div>
      <div><dt>{ui("最慢首字 P50","Worst first P50","最慢首字 P50","최대 첫 글자 P50","最遅の初回表示 P50")}</dt><dd>{n(view.first)} ms</dd></div>
      <div><dt>{ui("最慢窗口 P95","Worst P95","最慢視窗 P95","최대 구간 P95","最遅区間 P95")}</dt><dd>{n(view.p95)} ms</dd></div>
    </dl>
    {!rows ? <p>{ui("需两轮以上并保留逐题结果。","At least two windows with per-task outcomes required.","需兩輪以上並保留逐題結果。","문제별 결과가 있는 구간이 2개 이상 필요합니다.","設問ごとの結果を含む区間が2つ以上必要です。")}</p> :
    <div className={css.list} data-drift={filter} tabIndex={0} role="region" aria-label={filters[filter as keyof typeof filters]}>
      <p>{rows.length} / {view.tasks!.length} · {ui("达标次数","Passes","達標次數","통과","合格数")} A → #{slot}</p>
      {rows.map(r=><div key={r.task} className={styles.row+" "+styles.flex}>
        <strong>#{r.task}</strong> {r.before} → {r.after} / {view.windows}
        <span>{ui("错误","Wrong","錯誤","오답","誤答")} {n(r.wrong)}</span>
        <span>{ui("正确但迟到","Correct but late","正確但逾時","지연 정답","遅延正解")} {n(r.late)}</span>
      </div>)}
    </div>}
  </details>;
}

function Counts({value:v}:{value:CohortSummary}) {
  const ui=useInterfaceText();
  return <div className={css.stack}>
    <p>{ui("按自述统计其他人使用其他设备直接复测 A 的记录。不能据此证明独立性。",
      "Self-reported direct repeats on other devices by other people. Independence is not verified.",
      "按自述統計他人使用其他裝置直接複測 A 的記錄，無法證明獨立性。",
      "다른 사람이 다른 기기에서 A를 직접 재측정했다는 자기 보고이며 독립성은 확인되지 않았습니다.",
      "別の人が別端末で A を直接再測定したとの申告です。独立性は未確認です。")}</p>
    <dl className={css.metrics} data-counts="">
      <div><dt>{ui("可比 / 导入","Comparable / imported","可比 / 匯入","비교 가능 / 가져옴","比較可能 / 読込")}</dt><dd>{v.comparable} / {v.submitted}</dd></div>
      <div><dt>{ui("自报复测","Reported","自報複測","신고된 재측정","申告された再測定")}</dt><dd>{v.reported}</dd></div>
      <div><dt>{ui("人员","Operators","人員","측정자","実施者")}</dt><dd>{v.operators}</dd></div>
      <div><dt>{ui("设备","Devices","裝置","기기","端末")}</dt><dd>{v.machines}</dd></div>
      {v.systems && <div><dt>{ui("跨系统次数","Other OS","跨系統次數","다른 OS","他 OS 回数")}</dt><dd>{v.otherOS} · {v.systems.join(" / ") || "—"}</dd></div>}
    </dl>
  </div>;
}

function Exchange({data,total}:{data:Audit;total:number}) {
  const ui=useInterfaceText();
  const [includeOS,setOS]=useState(false);
  const [received,read]=useState<CohortSummary|null>(null);
  const [failed,fail]=useState(false);
  const generation=useRef(0);
  const text=JSON.stringify(cohortSummary(data,total,includeOS),null,2);
  const title=ui("只分享分组计数","Share group counts only","只分享分組計數","그룹 수만 공유","グループ集計のみ共有");
  const save=()=>{
    const link=document.createElement("a");
    const url=URL.createObjectURL(new Blob([text],{type:"application/json"}));
    link.href=url;link.download="repeat-counts.json";link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  async function check(file:File) {
    const id=++generation.current;
    read(null);fail(false);
    try {
      if(file.size>2048)throw Error();
      const parsed=readCohortSummary(await file.text());
      if(id===generation.current)read(parsed);
    } catch { if(id===generation.current)fail(true); }
  }
  return <details className={styles.pane+" "+css.section}>
    <summary>{title}</summary>
    <label><input type="checkbox" checked={includeOS} onChange={e=>setOS(e.target.checked)}/>
      {ui("附复测系统类别和跨系统次数","Include OS families and cross-OS count","附複測系統類別和跨系統次數","OS 유형과 다른 OS 횟수 포함","OS の種類と別 OS 回数を含める")}</label>
    <textarea rows={7} aria-label={title} readOnly value={text}/>
    <div className={styles.flex}>
      <button type="button" className="analysis-action" onClick={save}>{ui("保存计数","Save counts","儲存計數","집계 저장","集計を保存")}</button>
      <label className="device-import">{ui("复核收到的计数","Check received counts","複核收到的計數","받은 집계 확인","受領した集計を確認")}
        <input type="file" className="sr-only" accept=".json" onChange={e=>{
          const file=e.target.files?.[0];e.target.value="";if(file)void check(file);
        }}/></label>
    </div>
    {failed && <p role="alert">{ui("计数格式、大小或人数关系有误。","Invalid format, size or inconsistent counts.","計數格式、大小或人數關係有誤。","형식, 크기 또는 집계 오류","形式、容量または人数の整合性に問題があります。")}</p>}
    {received && <>
      <p>{ui("收到的计数单列，不合并。","Received counts are shown separately.","收到的計數單列，不合併。","받은 집계는 합산하지 않습니다.","受領した集計は合算しません。")}</p>
      <Counts value={received}/>
    </>}
  </details>;
}
