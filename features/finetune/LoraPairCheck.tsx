"use client";

import { useMemo, useRef, useState } from "react";
import { trainingText } from "./localized-copy";
import { compareLoraRuns, pairFlags, type PairBlocker, type PairFlag } from "./lora-pairs";
import { inspectLoraRetest, readLoraJson, type LoraRetest } from "./lora-retest";

const action="rounded-lg border border-current/30 px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-50";
const field="block w-full min-w-0 rounded-lg border border-current/25 bg-slate-950 p-2 text-sm";

export function LoraPairCheck({report,locale}:{report:LoraRetest;locale:string}) {
  const t=trainingText(locale);
  const [other,setOther]=useState<{first:LoraRetest; second:LoraRetest}>();
  const [filter,setFilter]=useState<PairFlag | "all">("all");
  const [reviewed,check]=useState(false);
  const [show,reveal]=useState(false);
  const [index,pick]=useState(0);
  const [state,setState]=useState<"idle"|"reading"|"invalid"|"large">("idle");
  const ticket=useRef(0);
  const second=other?.first===report ? other.second : undefined;
  const checkup=useMemo(()=>second ? compareLoraRuns(report,second) : null,[report,second]);
  const rows=checkup?.trace.filter(r=>filter==="all" || r.flags.includes(filter)) ?? [];
  const active=rows[index];
  const summary=checkup?.summary;

  function clear() {
    ticket.current++;
    setOther(undefined);
    setState("idle");
    check(false);
    setFilter("all");
    pick(0);
    reveal(false);
  }
  async function compare(file:File) {
    clear();
    const current=ticket.current;
    if (file.size>4*1024*1024) {setState("large");return;}
    setState("reading");
    try {
      const text=await file.text();
      if (ticket.current!==current) return;
      const replay=inspectLoraRetest(readLoraJson(text));
      setOther({first:report,second:replay});
      setState("idle");
    } catch {
      if (ticket.current===current) setState("invalid");
    }
  }
  function save() {
    if (!summary || !reviewed) return;
    const blob=new Blob([JSON.stringify({...summary,separateRunsSelfReported:true},null,2)],{type:"application/json"});
    const url=URL.createObjectURL(blob);
    const link=document.createElement("a");
    link.download="lora-two-run-counts.json";
    link.href=url;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const blockers: Record<PairBlocker,string>={
    duplicate:t("时间戳相同或逐次计时重复，请选择另一轮。","Same timestamp or repeated timings. Choose another run.","時間戳相同或逐次計時重複，請選擇另一輪。","시각이나 개별 시간이 같습니다. 다른 실행을 선택하세요.","実行日時か各計測時間が同じです。別の実行を選んでください。"),
    legacy:t("两份 v2 原始回执都需包含有效日期、时间和时区，以及版本、解码和回滚明细。","Both v2 receipts need a valid date, time and time zone, plus version, decoding and rollback details.","兩份 v2 原始記錄都須包含有效日期、時間和時區，以及版本、解碼和復原明細。","두 v2 원본 모두 유효한 날짜, 시간, 시간대와 버전, 디코딩, 복원 내역이 필요합니다.","両方の v2 原本に有効な日時とタイムゾーン、版、デコード、復元の詳細が必要です。"),
    base:t("基座权重、修订或量化不同","Different base weights, revision or quantization","基座權重、修訂或量化不同","기본 가중치, 버전 또는 양자화 불일치","ベースの重み、版、量子化が異なります"),
    adapter:t("适配器、检查点或挂载张量数不同","Adapter, checkpoint or mounted tensor count differs","轉接器、檢查點或掛載張量數不同","어댑터, 체크포인트 또는 적용 텐서 수 불일치","アダプター、チェックポイント、適用テンソル数が異なります"),
    training:t("训练材料、种子或选题方式不同","Training data, seed or task selection differs","訓練材料、種子或選題方式不同","학습 자료, 시드 또는 선정 방식 불일치","学習データ、シード、選定方法が異なります"),
    runtime:t("复测脚本、模板或运行环境不同","Runner, template or runtime differs","複測指令碼、範本或執行環境不同","실행 스크립트, 템플릿 또는 환경 불일치","実行スクリプト、テンプレート、環境が異なります"),
    tasks:t("题单、输入、来源或参考值不同","Task set, inputs, sources or references differ","題組、輸入、來源或參考值不同","문항, 입력, 출처 또는 기준값 불일치","課題、入力、出典、参照値が異なります"),
    sampling:t("种子集合、温度或输出上限不同","Seed set, temperature or token limit differs","種子集合、溫度或輸出上限不同","시드 집합, 온도 또는 출력 한도 불일치","シードの集合、温度、出力上限が異なります"),
    restoration:t("基座、输入摘要或固定检查题未通过回滚核验","Rollback check failed for weights, inputs or sentinel","基座、輸入摘要或固定檢查題未通過復原核驗","기본 가중치, 입력 또는 고정 문항 복원 확인 실패","重み、入力、固定問題の復元を確認できません"),
    sentinel:t("固定检查题的基座回答在两轮间发生变化，请核对运行环境后复测。","The base model answered the control question differently across runs. Check the runtime and repeat the test.","固定檢查題的基座回答在兩輪間發生變化，請核對執行環境後複測。","두 실행에서 고정 문항에 대한 기본 모델의 답변이 다릅니다. 실행 환경을 확인하고 다시 측정하세요.","固定の確認問題でベースモデルの回答が実行間で異なります。実行環境を確認して再測定してください。"),
  };
  const names: Record<PairFlag,string>={
    missing:t("缺答或解码差异","Missing or mismatched decoding","缺答或解碼差異","누락 또는 디코딩 차이","欠落・デコード差異"),
    overlap:t("训练来源重合","Training overlap","訓練來源重合","학습 출처 중복","学習との重複"),
    rollback:t("卸载待查","Check rollback","卸載待查","해제 확인","解除を確認"),
    baseChanged:t("基座原答变化","Base answer changed","基座原答變化","기본 응답 변경","ベース回答が変化"),
    answerChanged:t("挂载后原答变化","Adapted answer changed","掛載後原答變化","적용 응답 변경","適用後の回答が変化"),
    gainBoth:t("两轮均改对","Corrected twice","兩輪均改對","두 번 모두 개선","両方で改善"),
    gainOnce:t("仅一轮改对","Corrected once","僅一輪改對","한 번만 개선","一度のみ改善"),
    lossBoth:t("两轮均改错","Regressed twice","兩輪均改錯","두 번 모두 악화","両方で悪化"),
    lossOnce:t("仅一轮改错","Regressed once","僅一輪改錯","한 번만 악화","一度のみ悪化"),
    complianceBoth:t("两轮均恢复合规","Compliance recovered twice","兩輪均恢復合規","두 번 모두 규칙 충족으로 복구","両方で要件を回復"),
    complianceOnce:t("仅一轮恢复合规","Compliance recovered once","僅一輪恢復合規","한 번만 규칙 충족으로 복구","一度のみ要件を回復"),
    complianceLost:t("两轮均失去合规","Compliance lost twice","兩輪均失去合規","두 번 모두 규칙 미충족","両方で要件を満たさなくなった"),
    complianceLostOnce:t("仅一轮失去合规","Compliance lost once","僅一輪失去合規","한 번만 규칙 미충족","一度だけ要件を満たさなくなった"),
    unknown:t("值不可比","Values unavailable","值不可比","값 비교 불가","値を比較不可"),
  };
  const title=t("核对另一次 LoRA 运行","Cross-check another LoRA run","核對另一次 LoRA 執行","다른 LoRA 실행 대조","別の LoRA 実行と照合");
  return <details data-lora-pairs className="min-w-0 space-y-3 rounded-lg border border-current/20 p-3 text-sm"
    onToggle={e=>{if (!e.currentTarget.open) clear();}}>
    <summary className="cursor-pointer font-medium">{title}</summary>
    <p className="text-xs leading-5">{t(
      "选择同一检查点、题单和采样设置的另一份完整 v2 回执。只在此页读取，收起即清空第二份记录。不启动推理。",
      "Select another full v2 receipt for the same checkpoint, tasks and sampling. Read on this page only. Closing clears the second file. No inference starts.",
      "選擇同一檢查點、題組和取樣設定的另一份完整 v2 記錄。只在此頁讀取，收起即清空第二份記錄。不啟動推論。",
      "동일한 체크포인트, 문항, 샘플링 설정의 다른 전체 v2 원본을 선택하세요. 이 페이지에서만 읽고 닫을 때 두 번째 기록을 지웁니다. 추론은 실행하지 않습니다.",
      "同じチェックポイント、課題、サンプリング設定の別の v2 原本を選択します。このページ内でのみ読み取り、閉じると2件目を消去します。推論は行いません。")}</p>
    <div className="flex flex-wrap items-center gap-2">
      <label className={action+" relative cursor-pointer focus-within:ring-2"}>
        {t("选择第二份记录","Choose second receipt","選擇第二份記錄","두 번째 파일 선택","2件目を選択")}
        <input type="file" accept=".json,application/json" className="absolute inset-0 w-full cursor-pointer opacity-0"
          onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(file) void compare(file);}}/>
      </label>
      {(other || state!=="idle") && <button type="button" className={action} data-pair-clear onClick={clear}>
        {t("清空第二份记录","Clear second receipt","清空第二份記錄","두 번째 기록 지우기","2件目を消去")}
      </button>}
    </div>
    {state==="reading" && <p role="status">{t("核对中…","Checking…","核對中…","확인 중…","確認中…")}</p>}
    {state==="invalid" && <p role="alert">{t("需要含原答的 LoRA 回执，匿名计数无法逐题配对。","Choose a LoRA receipt with answers. Anonymous counts cannot be paired.","需要含原答的 LoRA 記錄，匿名計數無法逐題配對。","원문이 포함된 LoRA 기록을 선택하세요. 익명 집계는 대조할 수 없습니다.","原文を含む LoRA 記録を指定してください。匿名集計では照合できません。")}</p>}
    {state==="large" && <p role="alert">{t("文件过大","File too large","檔案過大","파일이 너무 큽니다","ファイルが大きすぎます")} · 4 MiB</p>}
    {!!checkup?.issues.length && <ul role="alert" className="list-inside list-disc text-sm">
      {checkup.issues.map(reason=><li key={reason} data-pair-issue={reason}>{blockers[reason]}</li>)}
    </ul>}
    {summary && second && <>
      <p className="text-xs leading-5">{t("只核对同题、同种子且基座原答未变的有效配对。两轮都可判值才计改对或改错。合规恢复不能证明内容提升。各项可能重叠。",
        "Compare only valid pairs with the same task, seed and base answer. Corrections and regressions require known values in both runs. Compliance alone does not prove better content. Flags can overlap.",
        "只核對同題、同種子且基座原答未變的有效配對。兩輪都可判值才計改對或改錯。合規恢復無法證明內容提升。各項可能重疊。",
        "문항, 시드, 기본 응답이 같은 유효한 쌍만 대조합니다. 값 개선과 악화는 두 번 모두 확인된 경우만 계산합니다. 규칙 충족만으로 내용 개선을 입증할 수 없습니다. 항목은 겹칠 수 있습니다.",
        "課題、シード、ベース回答が同じ有効なペアだけを比較します。改善・悪化は両方の値が判定可能な場合のみ集計します。要件の回復だけでは内容の向上を示せません。項目は重複します。")}</p>
      <p role="status" className="tabular-nums">
        {t("有效配对","Eligible pairs","有效配對","유효한 쌍","有効なペア")} {summary.eligible}/{summary.planned} ·{" "}
        {t("可比业务值","Comparable values","可比業務值","비교 가능한 값","比較可能な値")} {summary.comparable}/{summary.planned} ·{" "}
        {t("来源","Sources","來源","출처","出典")} {summary.sources}
      </p>
      {(summary.anyReportGaps || summary.incomplete) && <p className="text-xs leading-5">
        {t("有缺项或自选题待核实，保留诊断计数。","Missing evidence or custom tasks need review. Counts are diagnostic.","有缺項或自選題待核實，保留診斷計數。","근거나 자체 문항 확인이 필요합니다. 집계는 진단용입니다.","不足や独自課題の確認が必要です。集計は診断用です。")}
      </p>}
      <div className="flex flex-wrap gap-2">
        {pairFlags.map(f=><button key={f} type="button" className={action+" aria-pressed:ring-2"} data-pair-flag={f}
          aria-pressed={filter===f} disabled={!summary.counts[f]}
          onClick={()=>{setFilter(filter===f ? "all" : f);pick(0);reveal(false);}}>
          {names[f]} · {summary.counts[f]}
        </button>)}
      </div>
      {active && <>
        <label className="block min-w-0">
          {t("对应原题序号","Original task position","對應原題序號","원문 문항 번호","元の課題番号")} · {rows.length}
          <select value={index} className={field} onChange={e=>{pick(Number(e.target.value));reveal(false);}}>
            {rows.map((row,i)=><option key={i} value={i}>
              #{Math.floor(row.first/report.data.seeds.length)+1} · {t("种子","Seed","種子","시드","シード")} {report.planned[row.first].seed}
            </option>)}
          </select>
        </label>
        <button type="button" data-pair-reveal aria-expanded={show} className={action} onClick={()=>reveal(!show)}>
          {show ? t("隐藏原答","Hide answers","隱藏原答","응답 숨기기","回答を隠す") :
            t("查看两轮原答","Inspect both runs","查看兩輪原答","두 실행의 응답 보기","両方の回答を確認")}
        </button>
        {show && <div data-pair-trace className="min-w-0 space-y-2 text-xs leading-5">
          <p dir="auto" className="whitespace-pre-wrap break-all">{report.planned[active.first].task.material}</p>
          <div className="grid gap-2 sm:grid-cols-2">
          {[report.planned[active.first],second.planned[active.second]].map((cell,i)=>
            <div key={i} className="min-w-0 space-y-2 rounded-lg bg-white/5 p-3">
              <strong>{t("记录","Receipt","記錄","기록","記録")} {i+1}</strong>
              {(["baseline","candidate","rollback"] as const).map((side,j)=><div key={side}>
                <b>{[t("基座","Base","基座","기본","ベース"),t("挂载后","With LoRA","掛載後","적용 후","適用後"),t("卸载后","After unload","卸載後","해제 후","解除後")][j]}</b>
                <p dir="auto" className="whitespace-pre-wrap break-all">{cell.raw?.[side]?.text || "—"}</p>
              </div>)}
            </div>)}
          </div>
        </div>}
      </>}
      <label className="flex gap-2 text-xs leading-5">
        <input type="checkbox" className="shrink-0" checked={reviewed} onChange={e=>check(e.target.checked)}/>
        {t("我确认分别执行了两轮。此声明不能证明操作者或设备独立。",
          "I confirm two separate runs. This does not verify independent operators or devices.",
          "我確認分別執行了兩輪。此聲明無法證明操作者或裝置獨立。",
          "두 번 따로 실행했음을 확인합니다. 운영자나 기기가 서로 독립적임을 입증하지는 않습니다.",
          "2回別々に実行したことを確認します。操作者や端末の独立性は証明できません。")}
      </label>
      <button type="button" data-pair-save className={action} onClick={save} disabled={!reviewed}>
        {t("仅导出两轮计数","Export two-run counts only","僅匯出兩輪計數","두 실행 집계만 내보내기","2回分の集計のみ書き出す")}
      </button>
    </>}
  </details>;
}
