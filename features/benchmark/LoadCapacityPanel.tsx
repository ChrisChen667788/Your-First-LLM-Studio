"use client";

import { useMemo, useReducer, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import {
  capacityReview, goals, readTargets, targetDefaults, traceKinds,
  type CapacityLevel, type Goal, type Preference, type TraceKind, type CapacityTargets,
} from "./load-capacity";
import { localLoadSchema, type LocalLoad } from "./local-load";
import { CapacityGoalFiles } from "./CapacityGoalFiles";
import { changeGoals, initialGoals } from "./load-capacity-file";
import base from "./DeviceInsight.module.css";
import css from "./LoadCapacityPanel.module.css";

function useCapacityCopy() {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const number = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }), [locale]);
  const fmt = (v: number | null) => v === null ? "—" : v > 0 && v < 0.01 ? "<0.01" : number.format(v);
  return {
    t, fmt,
    first:t("首个可见字","First visible text","首個可見字","첫 표시 문자","最初の表示文字"),
    end:t("整答","Full answer","完整回答","응답 완료","回答完了"),
    joint:t("同时达标","All goals met","同時達標","전체 충족","全条件達成"),
    correct:t("答对","Correct","答對","정답","正解"),
    speed:t("达标题数 / 分","Qualified tasks/min","達標題數 / 分","분당 충족 문항","達成数 / 分"),
    duplicate:t("逐题记录重复","Repeated request records","逐題記錄重複","중복 요청 기록","同一の要求記録"),
    problems:{
      unplanned:t("计划外","Not scheduled","計畫外","계획 외","計画外"),
      incomplete:t("档位未完成","Incomplete level","檔位未完成","단계 미완료","未完了"),
      concurrency:t("并发未证实","Concurrency unverified","並行未確認","동시성 미확인","並行数未確認"),
      timing:t("缺关键首字计时","Missing critical first text times","缺少關鍵首字計時","필수 첫 표시 시간 누락","必要な初字時間が欠測"),
      accuracy:t("正确率不足","Accuracy below target","正確率不足","정답률 부족","正解率不足"),
      joint:t("联合达标率不足","Joint rate below target","聯合達標率不足","전체 충족률 부족","同時達成率不足"),
      volume:t("达标吞吐不足","Qualified rate too low","達標吞吐量不足","분당 처리량 부족","達成数不足"),
    },
  };
}

export function LoadCapacityPanel({ reports }: { reports: LocalLoad[] }) {
  const t = useInterfaceText();
  const [open, setOpen] = useState(false);
  if (!reports.length) return null;
  return <details className={base.row+" "+css.panel} data-load-capacity="" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{t("这台设备适合开几路？","How much concurrency fits this device?","這台裝置適合開幾路？","이 기기에 맞는 동시 요청 수","この端末に適した並列数")}</summary>
    {open && <RunPicker reports={reports}/>}
  </details>;
}

function RunPicker({reports}:{reports:LocalLoad[]}) {
  const t = useInterfaceText();
  const [mode, setMode] = useState(reports.length === 2 ? "both" : "A");
  const runs = mode === "both" ? reports : [reports[mode === "B" ? 1 : 0] ?? reports[0]];
  return <div className={css.flow}>
    {reports.length===2 && <div className={base.box}>
      <label>{t("核对范围","Reports to check","核對範圍","확인 범위","対象範囲")}
        <select data-capacity-source="" value={mode} onChange={e=>setMode(e.target.value)}>
          <option value="both">{t("A 和 B 分别达标","Require A and B to pass","A 與 B 分別達標","A와 B 각각 충족","A と B の両方で達成")}</option>
          <option value="A">A</option><option value="B">B</option>
        </select>
      </label>
    </div>}
    {runs.some(r=>r.schema!==localLoadSchema) ? <p data-capacity-legacy="">
      {t("v1 缺少发出时间和可见字计时，无法核实并发。请选择新版记录。",
        "v1 lacks dispatch and visible text times. Choose a newer report to verify concurrency.",
        "v1 缺少送出時間和可見字計時，無法核實並行。請選新版記錄。",
        "v1에는 전송 및 표시 시각이 없습니다. 최신 기록을 선택하세요.",
        "v1 には送信と文字表示の時刻がありません。新しい記録を選択してください。")}
    </p> : <Settings key={mode} reports={runs} firstLabel={mode==="B"?"B":"A"}/>}
  </div>;
}

function Settings({reports,firstLabel}:{reports:LocalLoad[];firstLabel:string}) {
  const {t,first,end}=useCapacityCopy();
  const [state,dispatch]=useReducer(changeGoals, reports[0], report=>
    initialGoals({fields:targetDefaults(report),preference:"near"}));
  const {fields,preference:pref}=state.selected;
  const edit=(choice:typeof state.selected)=>dispatch({type:"edit",choice});
  const { targets, invalid, reversed } = readTargets(fields);
  const names:Record<Goal,string>={
    visible:first+" (ms)", answer:end+" (ms)",
    accuracy:t("最低正确率 (%)","Min. accuracy (%)","最低正確率 (%)","최소 정답률 (%)","最低正解率 (%)"),
    joint:t("最低联合达标率 (%)","Min. joint rate (%)","最低聯合達標率 (%)","최소 전체 충족률 (%)","最低同時達成率 (%)"),
    perMinute:t("每分钟至少达标题数","Min. qualified tasks/min","每分鐘至少達標題數","분당 최소 충족 문항","毎分の最低達成数"),
  };
  const policy=t("选档偏好","Selection preference","選檔偏好","선택 기준","選択基準");
  const preferences={
    near:t("保留峰值 90% 的最低档","Lowest at 90% of best rate","保留峰值 90% 的最低檔","최고 처리량 90% 이상 중 최저","最高効率の 90% 以上で最小"),
    least:t("最低达标档","Lowest passing level","最低達標檔","충족하는 최저 단계","達成した最小並列数"),
    fastest:t("每分钟达标最多","Most qualified tasks/min","每分鐘達標最多","분당 충족 문항 최대","毎分の達成数が最大"),
  };
  return <>
    <p>{t("按同一请求的正确性、首字和整答一起判断。首字或每分钟题数留空可取消该限制。本页试算不改报告。",
      "A request must be correct and meet both time limits. Leave first text or tasks/min blank to skip that limit. Original reports stay unchanged.",
      "同一請求須答對並符合首字和整答時限。首字或每分鐘題數留空可取消該限制。試算不改原檔。",
      "같은 요청이 정답과 두 시간 조건을 충족해야 합니다. 첫 표시나 분당 문항 수를 비우면 제한이 해제됩니다. 원본은 바뀌지 않습니다.",
      "各要求で正解と両方の制限時間を確認します。初字と毎分の件数は空欄で制限を解除できます。元の記録は変更しません。")}</p>
    <div className={base.box}>
      {goals.map(k=><label key={k}>{names[k]}
        <input data-goal={k} inputMode="numeric" autoComplete="off" value={fields[k]} aria-invalid={invalid.includes(k)}
          onChange={e=>edit({fields:{...fields,[k]:e.target.value},preference:pref})}/>
      </label>)}
    </div>
    <div className={css.preferences}>
      <label>{policy}
        <select data-capacity-policy="" value={pref} onChange={e=>edit({fields,preference:e.target.value as Preference})}>
          <option value="near">{preferences.near}</option>
          <option value="least">{preferences.least}</option>
          <option value="fastest">{preferences.fastest}</option>
        </select>
      </label>
      <button type="button" className="analysis-action" data-capacity-reset="" onClick={()=>edit({fields:targetDefaults(reports[0]),preference:"near"})}>
        {t("重置目标","Reset goals","重設目標","목표 재설정","目標をリセット")}
      </button>
    </div>
    <CapacityGoalFiles state={state} dispatch={dispatch} names={{...names,preference:policy}} preferences={preferences}/>
    {!targets ? <p role="alert">{reversed ?
      t("首字时限不能超过整答时限。","First text must not exceed the full answer limit.","首字時限不可超過整答時限。","첫 표시 한도가 전체 응답 한도를 초과합니다.","初字の制限時間を回答完了以下にしてください。") :
      t("请填整数。时限 1–300000 ms，比例 1–100%，每分钟 1–60000 题。","Enter integers. Times 1–300000 ms, percentages 1–100, tasks/min 1–60000.",
        "請填整數。時限 1–300000 ms，比例 1–100%，每分鐘 1–60000 題。",
        "정수로 입력하세요. 1–300000 ms, 1–100%, 분당 1–60000문항입니다.",
        "整数で入力してください。時間は 1–300000 ms、割合は 1–100%、毎分 1–60000 件です。")}</p> :
      <Decision reports={reports} targets={targets} preference={pref} firstLabel={firstLabel}/>}
  </>;
}

function Decision({reports,targets,preference,firstLabel}:{
  reports:LocalLoad[]; targets:CapacityTargets; preference:Preference; firstLabel:string;
}) {
  const { t, fmt, duplicate, speed, problems }=useCapacityCopy();
  const [inspect, select]=useState<number>();
  const result=capacityReview(reports,targets,preference);
  if (!result) return null;
  const {levels, pick, stopped, blocked, repeated}=result;
  const active=levels.find(l=>l.width===inspect) ?? pick ?? levels[0];
  const names=[firstLabel,"B"];
  const restrictions={
    duplicate, legacy:"v1", partial:t("中断","Interrupted","中斷","중단","中断"),
    service:t("服务","Service","服務","서비스","サービス"),
    model:t("模型","Model","模型","모델","モデル"),
    artifact:t("制品或量化","Artifact or quantization","成品或量化","모델 파일 또는 양자화","モデルファイル・量子化"),
    context:t("加载窗口","Loaded context","載入視窗","로드된 컨텍스트","ロード時の長さ"),
    machine:t("设备环境","Device environment","裝置環境","기기 환경","端末環境"),
    plan:t("测试配置","Test plan","測試設定","테스트 계획","テスト計画"),
    overlap:problems.concurrency,
  };
  return <>
    <div className={css.recommendation} data-state={pick?"pick":"hold"} role="status" aria-live="polite">
      <strong data-capacity-pick={pick?.width ?? "none"}>
        {pick ? (repeated ?
          t("两份报告的候选档位","Candidate from two reports","兩份報告的候選檔位","두 보고서에서 선택한 후보","両レポートでの候補") :
          t("单次观察，建议复测","Single observation. Retest","單次觀察，建議複測","단일 관측. 재시험 권장","単発の観測。再測定候補"))+" ×"+pick.width :
          t("暂不推荐档位","No recommendation","暫不推薦檔位","권장 단계 없음","推奨を保留")}
      </strong>
      {blocked.length>0 ? <p data-capacity-blocked="">{t("无法核对两份记录，请分别查看","Review separately. Unmatched or unverified","無法核對兩份記錄，請分別查看","개별 확인 필요 · 일치하지 않거나 미확인","個別に確認 · 不一致または未確認")} · {blocked.map(k=>restrictions[k]).join(" / ")}</p> :
        <div className={base.flex}>
          <span data-capacity-passing="">{t("达标档位","Passing levels","達標檔位","충족 단계","達成した段階")} {result.passing} / {levels.length}</span>
          {pick && <span>{speed} {fmt(pick.floor)} · {t("相对最高值","Of best rate","相對最高值","최고 대비","最高値比")} {fmt(result.retained)}%</span>}
        </div>}
      {stopped && <p>{t("测试中断。完整档位可供排查，复跑后再选。","Interrupted. Inspect completed levels and rerun before choosing.","測試中斷。完整檔位可供排查，重跑後再選。","중단되었습니다. 완료한 단계를 확인한 뒤 다시 실행하세요.","中断しました。完了した段階を確認し、再実行後に選択してください。")}</p>}
    </div>
    {repeated && <p>{t("两次都需达标。按两次中较低的达标题数选档，不合并样本。",
      "Both runs must pass. Rank by the lower qualified rate without pooling samples.",
      "兩次都須達標。依較低的達標速率選擇，不合併樣本。",
      "두 실행 모두 통과해야 합니다. 표본을 합치지 않고 낮은 충족 처리량을 씁니다.",
      "両方で達成が必要です。標本は合算せず低い方の達成速度で選びます。")}</p>}
    <p>{t("四道合成题会重复。只比较本次测到的档位，不能推断其他任务、设备或服务端的容量。",
      "The same four synthetic tasks repeat. These levels do not establish capacity for other work, devices or the server.",
      "四道合成題會重複。僅比較測得的檔位，無法推論其他任務、裝置或伺服器容量。",
      "합성 문항 4개가 반복됩니다. 다른 작업, 기기 또는 서버의 처리 한도는 알 수 없습니다.",
      "同じ合成 4 問を繰り返します。他のタスク、端末、サーバーの処理限界は推定できません。")}</p>
    <div className={css.choices}>
      {levels.map(level=><button key={level.width} type="button" aria-pressed={active===level}
        className={css.option} data-capacity-level={level.width} onClick={()=>select(level.width)}>
        <span className={css.top}>
          <strong>×{level.width}</strong>
          {level.duplicate ? duplicate : blocked.length ?
            t("分别查看","Inspect separately","分別查看","개별 확인","個別に確認") :
            level.pass ? t("达标","Pass","達標","충족","達成") :
            t("未达标或缺测","Missed or unknown","未達標或缺測","미달 또는 미측정","未達または欠測")}
        </span>
        {level.samples.map((s,i)=><span key={i} className={css.track}>
          <span>{names[i]} · {s.scheduled ? s.attained+" / "+s.planned+" · "+fmt(s.attained*100/s.planned)+"%" : problems.unplanned}</span>
          {s.scheduled && <span className={css.rail} aria-hidden="true">
            <span style={{width:100*s.attained/s.planned+"%"}}/>
            {s.unknown>0 && <span className={css.unknown} style={{width:100*s.unknown/s.planned+"%"}}/>}
            <i style={{left:targets.joint+"%"}}/>
          </span>}
          {s.scheduled && <span>{speed} {fmt(s.perMinute)}</span>}
          {s.scheduled && !!s.issues.length && <span className={css.warning}>{s.issues.map(r=>problems[r]).join(" · ")}</span>}
        </span>)}
      </button>)}
    </div>
    <p>{t("条形图按计划总数显示已确认达标数。竖线是联合目标，斜线是缺少首字计时、可能达标的请求。选一档查看原因。",
      "Bars show confirmed passes out of all planned calls. The marker is the joint target. Hatching means missing first text could affect the result. Select a level for details.",
      "長條依計畫總數顯示已確認達標數。直線為聯合目標，斜線為缺少首字計時、可能達標的請求。選一檔查看原因。",
      "막대는 전체 계획 대비 확인된 충족 수입니다. 세로선은 목표, 빗금은 첫 표시 시간 누락으로 판정이 바뀔 수 있는 요청입니다. 단계를 선택하세요.",
      "棒は計画数に対する確定達成数、縦線は目標、斜線は初字が欠測で達成の可能性がある要求です。段階を選ぶと詳細を表示します。")}</p>
    <div className={css.details} key={active.width}>
      {active.samples.map((sample,i)=><Breakdown key={i} side={names[i]} sample={sample}/>)}
    </div>
  </>;
}

function Breakdown({side,sample:s}:{side:string;sample:CapacityLevel}) {
  const {t,fmt,first,end,joint,correct,speed,problems}=useCapacityCopy();
  if (!s.scheduled) return <strong>{side} · ×{s.width} · {problems.unplanned}</strong>;
  const count=(value:number|null)=>value===null?"—":value+" / "+s.planned+" · "+fmt(value*100/s.planned)+"%";
  const timing=(d:CapacityLevel["visible"])=>[d.p50,d.p95,d.p99,d.worst].map(fmt).join(" / ");
  const attempts=[
    [correct,count(s.correct)],[first,count(s.firstMet)],[end,count(s.endMet)],[joint,count(s.attained)],
  ];
  return <div className={css.card} data-capacity-sample={side}>
    <strong>{side} · ×{s.width} · {t("按计划请求核算","Counted against the plan","按計畫請求核算","계획 요청 기준","計画した要求数が分母")}</strong>
    <p>{t("完成 / 服务失败 / 未发","Completed / failed / unsent","完成 / 服務失敗 / 未送","완료 / 실패 / 미전송","完了 / 失敗 / 未送信")} · {s.completed} / {s.failures} / {s.unsent}</p>
    <dl className={css.facts}>
      {attempts.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl>
    <p>{t("至少答对 / 同时达标","Required correct / joint","至少答對 / 同時達標","필요 정답 / 전체 충족","必要な正解数 / 同時達成数")} · {s.needCorrect} / {s.needGood}
      {s.unknown>0 && <> · {t("待确认","Uncertain","待確認","미확인","未確定")} {s.unknown}</>}</p>
    <p>{t("只超首字时限 / 只超整答时限","First text only / full answer only missed","只超首字時限 / 只超整答時限","첫 표시만 초과 / 전체만 초과","初字のみ超過 / 完了のみ超過")} · {s.onlyFirst} / {s.onlyEnd}</p>
    {s.worstRound && <p>{t("最低达标轮次","Lowest attainment round","最低達標輪次","최저 충족 회차","達成数が最少の回")} #{s.worstRound.round} · {s.worstRound.good} / 4</p>}
    <div className={css.split}>
      <strong>{t("客户端在途重叠","Client-side overlap","用戶端在途重疊","클라이언트 동시 요청","クライアントの同時実行")}</strong>
      <p>{t("全员同时在途的满批 / 计划满批","Fully overlapping waves / scheduled full waves","全員同時在途的滿批 / 計畫滿批","동시 실행 확인 / 계획된 전체 묶음","全件重複した組 / 計画した満員の組")} · {s.wave.verified} / {s.wave.expected}</p>
      <p>{t("满并发时长","Time at full concurrency","滿並行占用時間","최대 동시 실행 시간","全件同時実行時間")} · {fmt(s.wave.fullMs)} ms · {fmt(s.fullFraction===null?null:100*s.fullFraction)}%</p>
      {!!s.wave.tail && <p>{t("末批请求数，计入总分母","Last partial wave, included in total","末批請求數，計入總分母","마지막 묶음 요청 수, 분모에 포함","総数に含む最終組の要求数")} · {s.wave.tail}</p>}
    </div>
    <div className={css.split}>
      <strong>{t("预热与有效吞吐","Warm-up and qualified rates","預熱與有效吞吐量","예열과 충족 처리량","予熱と達成速度")}</strong>
      <p>{t("预热已发 / 计划","Warm-up sent / planned","預熱已送 / 計畫","예열 전송 / 계획","予熱送信数 / 計画")} · {s.warm.sent} / {s.warm.planned} · {fmt(s.warm.ms)} ms</p>
      {!!s.warm.wrong && <p className={css.warning}>{t("预热未答对","Incorrect warm-ups","預熱未答對","예열 오답","予熱の誤答")} · {s.warm.wrong}</p>}
      <p>{speed} · {fmt(s.perMinute)} → {fmt(s.withWarmup)}</p>
      <p>{t("右侧假设本档单独承担整次预热。不含环境探测。没有预热则不估算。",
        "Right side charges the entire warm-up to this level alone, excluding service probes. No estimate without a warm-up.",
        "右側假設此檔單獨負擔整次預熱。不含環境探測。無預熱則不估算。",
        "오른쪽은 환경 확인을 제외한 전체 예열 시간을 이 단계에만 적용한 추정치입니다. 예열이 없으면 계산하지 않습니다.",
        "右はこの段階だけに全予熱時間を加えた試算です。環境確認は含まず、予熱なしでは算出しません。")}</p>
      <p>{t("达标输出 token / 秒","Qualified output tokens/s","達標輸出 token / 秒","충족 출력 토큰/초","達成した出力トークン/秒")} · {fmt(s.tokensPerSecond)}
        {" · "}{t("计数覆盖","Counter coverage","計數覆蓋","집계 범위","計測数")} {s.tokensKnown} / {s.attained}</p>
    </div>
    <div className={css.split}>
      <strong>P50 / P95 / P99 / {t("最长","Max","最久","최대","最大")} · ms</strong>
      <p>{first} (n={s.visible.n}) · {timing(s.visible)}</p>
      <p>{end} (n={s.end.n}) · {timing(s.end)}</p>
      <p>{t("只计已完成且有读数的请求，包含错答。P95 至少 20 条，P99 至少 100 条。",
        "Timed completions include incorrect answers. P95 requires 20 readings, P99 requires 100.",
        "只計已完成且有讀值的請求，包含錯答。P95 至少 20 筆，P99 至少 100 筆。",
        "측정된 완료 요청에는 오답도 포함됩니다. P95는 20건, P99는 100건 이상이 필요합니다.",
        "計測済みの完了分には誤答も含みます。P95 は 20 件、P99 は 100 件から表示します。")}</p>
    </div>
    <RequestList sample={s}/>
  </div>;
}

function RequestList({sample:s}:{sample:CapacityLevel}) {
  const {t,fmt,first,end,joint}=useCapacityCopy();
  const [open,expand]=useState(false);
  const [filter,select]=useState<"all"|TraceKind>("all");
  const [slowest,sort]=useState(false);
  const labels={
    good:joint,
    wrong:t("未答对","Incorrect","未答對","오답","誤答"),
    first:t("首字超时限","Late first text","首字超時限","첫 표시 지연","初字超過"),
    end:t("整答超时限","Late answer","整答超時限","응답 지연","完了超過"),
    missing:t("首字缺测","Missing first text","首字缺測","첫 표시 누락","初字欠測"),
    failed:t("请求失败","Failed call","請求失敗","요청 실패","要求失敗"),
    unsent:t("未发送","Unsent","未傳送","미전송","未送信"),
    wave:t("同批重叠未核实","Unverified wave overlap","同批重疊未確認","동시 실행 미확인","重複未確認"),
  };
  const selected=s.rows.filter(r=>filter==="all" || r.flags.includes(filter));
  if (slowest) selected.sort((a,b)=>(b.row?.ms??-1)-(a.row?.ms??-1)||a.index-b.index);
  const title=t("逐条查看达标与缺口","Review each request","逐一查看達標與缺口","요청별 확인","要求ごとの確認");
  return <details className={css.split} data-capacity-trace="" onToggle={e=>expand(e.currentTarget.open)}>
    <summary>{title}</summary>
    {open && <>
      <div className={base.box}>
        <label>{t("按原因筛选","Filter by reason","依原因篩選","사유별 필터","理由で絞り込み")}
          <select data-capacity-filter="" value={filter} onChange={e=>select(e.target.value as typeof filter)}>
            <option value="all">{t("全部","All","全部","전체","すべて")} ({s.planned})</option>
            {traceKinds.map(key=><option key={key} value={key}>
              {labels[key]} ({s.rows.filter(r=>r.flags.includes(key)).length})
            </option>)}
          </select>
        </label>
        <label>{t("排序","Sort","排序","정렬","並び順")}
          <select data-capacity-order="" value={slowest?"slow":"sent"} onChange={e=>sort(e.target.value==="slow")}>
            <option value="sent">{t("计划顺序","Planned order","計畫順序","계획 순서","計画順")}</option>
            <option value="slow">{t("等待最长优先","Longest wait first","等待最久優先","가장 긴 대기 먼저","待ち時間が長い順")}</option>
          </select>
        </label>
      </div>
      <p role="status" data-capacity-matched="">{t("匹配数","Matches","符合筆數","일치","該当")} {selected.length} / {s.planned}
        {" · "}{t("原因可重叠","Reasons may overlap","原因可重疊","사유 중복 가능","理由の重複あり")}</p>
      {!!selected.length && <ol tabIndex={0} aria-label={title} className={css.trace}>
        {selected.map(r=><li key={r.index}>
          <strong>#{r.index+1} · {t("题","Task","題","문항","設問")} {r.task} · {t("轮","Round","輪","회차","回")} {r.round}
            {" · "}{t("批","Wave","批","묶음","組")} {Math.floor(r.index/s.width)+1}</strong>
          <span>{r.flags.map(flag=>labels[flag]).join(" · ")}</span>
          {r.row && <span>{first} {fmt(r.visible)} ms · {r.flags.includes("failed") ?
            t("失败前等待","Wait until failure","失敗前等待","실패까지 대기","失敗までの待機") : end} {fmt(r.row.ms)} ms</span>}
        </li>)}
      </ol>}
    </>}
  </details>;
}
