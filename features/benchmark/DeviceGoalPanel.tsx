"use client";

import { useDeviceReportText } from "./device-report-copy";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import type { DeviceLanguage } from "./device-tasks";
import { useState } from "react";
import dynamic from "next/dynamic";
import { sizeLoad, standardLoad } from "./device-sizing";
import { evalDeviceGoals, isDeviceGoals, type DeviceGoals } from "./device-goals";

const DeviceMemory = dynamic(() => import("./DeviceMemory").then(m => m.DeviceMemory));
const DeviceSizing = dynamic(() => import("./DeviceSizing").then(m => m.DeviceSizing));

type DeviceReceipt = Parameters<typeof evalDeviceGoals>[0];

const labels = { pass: "达标", fail: "未达标", unknown: "待核实" };

export function RunGoals({ report }: { report: DeviceReceipt & {recipe: {deadlineMs: number}} }) {
  const { locale, t, message } = useDeviceReportText();
  const ms = (value: number | null) => value === null ? t("未测") : value.toLocaleString(locale, { maximumFractionDigits: 3 }) + " ms";
  const { goals, deadlineMs } = report.recipe;
  if (!goals) return <p className="px-1 text-sm text-slate-600">{t("这次运行没有预设目标，可以查看实测值。要判断负载档位，请新建目标后再测。")}</p>;
  const result = evalDeviceGoals(report);
  // Every window uses the same linear scale, including the user target.
  const maxThroughput = result.levels.reduce(
    (peak, level) => level.windows.reduce((current, w) => Math.max(current, w.goodput ?? 0), peak),
    Math.max(1, goals.minGoodput),
  );
  return <section className="run-windows space-y-3 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
    <div>
      <div className="window-legend">
        <span><StudioIcon name="bars" size={16}/>  {t("逐窗核验 · 仅固定在途")}</span>
        <span><i aria-hidden="true" />{t("有效吞吐（项/分）")}<i aria-hidden="true"/>{t("目标")} {goals.minGoodput}</span>
      </div>
      <h2 className="mt-1 text-xl font-semibold">{result.highestLevel === null ? message(result.summary) : t(
        report.recipe.windows >= 5 && report.recipe.requests >= 24 ? "本次加长测试连续达标至 {0} 个在途请求。" : "本次短测连续达标至 {0} 个在途请求。",
        result.highestLevel,
      )}</h2>
      <p className="mt-1 text-sm leading-6 text-slate-600">
        {t("每题 {0} 秒内答对 · 每分钟至少 {1} 项 · 允许未达标 {2}%", deadlineMs / 1000, goals.minGoodput, goals.maxMissPct)} ·
        {goals.firstP50Ms === null ? t(" 不限首字等待") : t(" 首字 P50 ≤ ") + ms(goals.firstP50Ms)}
      </p>
      {result.reasons.length > 0 && <p className="mt-2 text-sm text-amber-900">{result.reasons.map(message).join(" ")}</p>}
    </div>
    {result.levels.map(level => <div key={level.level} className="window-band" data-status={level.status}>
      <div className="space-y-1">
        <h3><strong>{level.level}</strong>  {t("个在途 ·")} {message(labels[level.status])}</h3>
        {level.status === "unknown" && <p className="text-xs text-slate-600">{level.reasons.map(message).join(" · ")}</p>}
      </div>
      <div className="window-samples">
        {level.windows.map(w => <div key={w.window} data-status={w.status} className="window-value">
          <div className="flex flex-wrap justify-between gap-2"><span>{t("第 {0} 窗", w.window)}</span><strong><StudioIcon name={w.status === "pass" ? "check" : w.status === "fail" ? "alert" : "info"} size={14}/>{message(labels[w.status])}</strong></div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <strong className="text-base">{w.goodput?.toFixed(1) ?? "—"} {t("项/分")}</strong><span>{t("首字")} {ms(w.firstP50Ms)}</span>
          </div>
          {w.goodput != null && <div aria-hidden="true" className="window-scale">
            <i style={{width:(w.goodput / maxThroughput * 100)+"%"}} />
            <span style={{insetInlineStart:(goals.minGoodput / maxThroughput * 100)+"%"}} />
          </div>}
          {w.reasons.length > 0 && <p className="mt-1">{w.reasons.map(message).join(" · ")}{w.missPct ? t(" · 未达标 ") + w.missPct.toFixed(1) + "%" : ""}</p>}
        </div>)}
      </div>
    </div>)}
    <p className="text-xs leading-5 text-slate-600">{result.highestLevel && report.pressure && t("从不超过 {0} 个在途请求开始复测。", result.highestLevel) + " "}{!report.pressure && t("旧摘要未记录内存压力，仅回看历史结果。")}{" "}{t("每档至少 3 窗，逐窗都达标才计入连续通过的档位。超时、未派发和答错均占计划分母。窗口折算量只适用于本次收据任务，无法推断长期容量。")}</p>
  </section>;
}

export function CommonLevel({ first, second }: { first: DeviceReceipt; second: DeviceReceipt }) {
  const { t } = useDeviceReportText();
  if (!first.recipe.goals || !second.recipe.goals) return null;
  const a = evalDeviceGoals(first).highestLevel;
  const b = evalDeviceGoals(second).highestLevel;
  const text = (n: number | null) => n === null ? t("未确认") : t("{0} 档", n);
  return <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-teal-50 px-4 py-3 text-teal-950">
    <strong>{a && b ? t("两次均连续达标至 {0} 个在途请求", Math.min(a, b)) : t("没有可确认的共同达标档位")}</strong>
    <span className="text-sm">A · {text(a)}　B · {text(b)}</span>
  </div>;
}

export function goalArgs(g?: DeviceGoals) {
  if (!g) return "";
  return "--min-goodput " + g.minGoodput + " --max-miss-pct " + g.maxMissPct +
    (g.firstP50Ms === null ? "" : " --first-p50-ms " + g.firstP50Ms);
}

const inputStyle = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base tabular-nums text-slate-950 focus:border-teal-700";
export function GoalSetup({ language = "zh" }: { language?: DeviceLanguage }) {
  const ui = useInterfaceText();
  const [values, setValues] = useState({ model: "qwen3.5:0.8b", deadline: "5000", min: "80", miss: "0", first: "250" });
  const [single, setSingle] = useState(false);
  const [local, setLocal] = useState(false);
  const [mixed, setMixed] = useState(false);
  const [scheduled, setScheduled] = useState(false);
  const [load, setLoad] = useState(standardLoad);
  const extended = load.windows === 5 && load.requests === 24;
  const [privateLog, setPrivateLog] = useState(false);
  const [cautious, setCautious] = useState(false);
  const [copied, setCopied] = useState("");
  const goals = { minGoodput: Number(values.min), maxMissPct: Number(values.miss), firstP50Ms: values.first === "" ? null : Number(values.first) };
  const deadline = Number(values.deadline);
  const valid = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,255}$/.test(values.model)
    && isDeviceGoals(goals) && !!values.miss && Number.isInteger(deadline) && deadline > 0 && deadline <= 300000;
  const plan = sizeLoad(load, single, scheduled, deadline, goals.maxMissPct, goals.minGoodput);
  const { count, budgetSeconds, plannedSeconds, levels } = plan;
  const { requests, windows } = load;
  const cmd = valid && !plan.scheduleCannotFit ? "node scripts/local-device-check.mjs --model " + values.model + " --levels " + levels.join(",") +
    " --requests " + requests + " --windows " + windows + " --deadline-ms " + deadline + " " + goalArgs(goals) +
    (deadline > 30000 ? " --timeout-ms " + deadline : "") +
    (budgetSeconds > 180 ? " --max-seconds " + budgetSeconds : "") +
    (language === "zh" ? "" : " --language " + language) +
    (mixed ? " --workload mixed" : "") + plan.extras +
    (cautious ? " --pressure-limit warning" : "") +
    (privateLog ? " --details private.json --failure-answers" : "") +
    (local ? " --local-execution" : "") + " --verify-artifact --out goals.json" : "";
  const field = (k: keyof typeof values, title: string, min?: number, max?: number) =>
    <label className="block text-sm font-medium text-slate-700">{title}
      <input className={inputStyle} value={values[k]} type={k === "model" ? "text" : "number"} min={min} max={max}
        placeholder={k === "first" ? ui("留空即不限", "Optional", "留空即不限", "비워 두면 제한 없음", "空欄で無制限") : undefined}
        onChange={e => setValues({ ...values, [k]: e.target.value })}/>
    </label>;
  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="device-goal-title text-lg font-semibold"><StudioIcon name="tune" size={18}/>{ui("为本次 Ollama 自测设定目标", "Set goals for Ollama", "為本次 Ollama 自測設定目標", "Ollama 테스트 목표 설정", "Ollama テストの目標を設定")}</h2>
      <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
        {[ui("只测单请求", "One at a time", "只測單請求", "한 번에 한 요청", "1件ずつ"), ui("依次测 1、2、4 档", "Step through 1, 2, 4", "依次測 1、2、4 檔", "1, 2, 4단계 순서로", "1、2、4件の順に実行")].map((label,i) =>
          <button type="button" key={label} aria-pressed={i === 0 ? single : !single && !load.ceiling} onClick={() => { setSingle(i === 0); if (i === 1) setLoad({...load,ceiling:false}); }}
            className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 aria-pressed:bg-white aria-pressed:text-teal-800 aria-pressed:shadow-sm">{label}</button>)}
      </div>
    </div>
    <p className="text-sm leading-6 text-slate-600">{ui("先启动本机 Ollama，按需调整下方目标。在项目根目录执行命令后，导入 goals.json。", "Start Ollama locally and adjust the goals below. Run the command in the project folder and import goals.json.", "先啓動本機 Ollama，按需調整下方目標。在項目根目錄執行命令後，匯入 goals.json。", "로컬 Ollama를 시작하고 목표를 조정하세요. 프로젝트 폴더에서 명령을 실행한 후 goals.json을 가져오세요.", "ローカルで Ollama を起動し、目標値を調整します。プロジェクトのルートでコマンドを実行し、goals.json を読み込んでください。")}</p>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {field("model",ui("Ollama 模型名", "Ollama model", "Ollama 模型名", "Ollama 모델 이름", "Ollama モデル名"))}
      {field("deadline",ui("每题最长等待（ms）", "Timeout per task (ms)", "每題最長等待（ms）", "문제당 최대 대기 시간(ms)", "1問の待ち時間上限（ms）"),1,300000)}
      {field("min",ui("每分钟至少答对（项）", "Min. correct per minute", "每分鐘至少答對（項）", "분당 최소 정답 수", "1分あたりの最低正答数"),1,60000)}
      {field("miss",ui("允许未达标（%）", "Allowed misses (%)", "允許未達標（%）", "허용 미달률(%)", "許容未達率（%）"),0,99)}
      {field("first",ui("首字 P50 上限（ms）", "Max. median TTFT (ms)", "首字 P50 上限（ms）", "첫 토큰 P50 상한(ms)", "初回応答 P50 上限（ms）"),1,300000)}
    </div>
    <div className="device-sequence">
      <div className="device-load" aria-hidden="true">
        {levels.map(level =>
          <span key={level}><span>{Array.from({ length: level },(_,i) => <i key={i}/>)}</span>×{level}</span>
        )}
      </div>
      <p>{!single && load.ceiling ? ui("1 档达标且内存读数正常后，最多升至 2 档。", "After a healthy first level, stop at two in flight.", "1 檔達標且記憶體讀數正常後，最多升至 2 檔。", "1단계 목표를 충족하고 메모리가 정상이면 2단계까지만 올립니다.", "1件で目標を達成し、メモリが正常なら2件まで増やします。") : single ? ui("每次只发一个请求，用作单请求延迟基线。", "One request at a time establishes baseline latency.", "每次只發一個請求，用作單請求延遲基線。", "기준 지연 시간을 측정하기 위해 한 번에 한 요청만 보냅니다.", "1件ずつ送信し、単一リクエストの遅延時間の基準を測ります。") :
        ui("从 1 个在途请求开始。每窗达标且内存压力读数完整、正常，才会升至 2 个、4 个。", "Start at 1, then increase to 2 and 4 only if each window meets the goals and memory pressure readings are complete and normal.", "從 1 個在途請求開始。每窗達標且記憶體壓力讀數完整、正常，才會升至 2 個、4 個。", "동시 요청 1개로 시작합니다. 모든 구간이 목표를 충족하고 메모리 측정값이 누락 없이 정상일 때만 2개, 4개로 늘립니다.", "同時リクエスト1件で開始します。全区間で目標を達成し、メモリ負荷の測定値に欠損や異常がなければ2件、4件と増やします。")}</p>
    </div>
    <div className="device-toggles grid gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
      <label><input type="checkbox" className="mr-2 accent-teal-700" checked={mixed} onChange={e=>{setMixed(e.target.checked); setLoad({...load,control:false});}}/>{ui(`长短收据交替，每窗各 ${requests / 2} 题`, `Alternate long and short receipts, ${requests / 2} of each per window`, `長短收據交替，每個區間各 ${requests / 2} 題`, `긴 영수증과 짧은 영수증을 번갈아 구간당 각각 ${requests / 2}문제`, `長短のレシートを交互に各区間${requests / 2}問ずつ`)}</label>
      <label><input type="checkbox" className="mr-2 accent-teal-700" checked={scheduled} onChange={e=>setScheduled(e.target.checked)}/>{load.rate !== 2 || load.queue !== 1 ? ui("加测定时投递","Add scheduled arrivals","加測定時投遞","예약 도착 추가","定時投入を追加") + " · " + load.rate + " /s · " + ui("队列","Queue","佇列","대기열","待機") + " " + load.queue : ui("加测每秒 2 项，允许排队 1 项", "Also test 2 arrivals per second with 1 queue slot", "加測每秒 2 項，允許排隊 1 項", "초당 2건, 대기 1건 허용 테스트 추가", "毎秒2件、待機1件までのテストを追加")}</label>
      <label><input type="checkbox" className="mr-2 accent-teal-700" checked={cautious} onChange={e=>setCautious(e.target.checked)}/>{ui("内存警告即停（默认严重时停）", "Stop at a memory warning (default is critical)", "記憶體警告即停（預設嚴重時停）", "메모리 경고 시 중지(기본값은 심각 단계)", "メモリ警告で停止（標準は重大時のみ）")}</label>
      <label><input type="checkbox" className="mr-2 accent-teal-700" checked={privateLog} onChange={e=>{setPrivateLog(e.target.checked); setLoad({...load,timingOnly:false});}}/>{ui("本机保留逐题时间线和失败原答", "Keep per-task timings and failed answers locally", "本機保留逐題時間線和失敗原答", "문제별 시간 기록과 실패한 답변을 로컬에 보관", "各問の時系列と失敗した回答をローカル保存")}</label>
      <label className="sm:col-span-2"><input type="checkbox" className="mr-2 accent-teal-700" checked={extended} onChange={e=>setLoad({...load,requests:e.target.checked?24:8,windows:e.target.checked?5:3})}/>{ui("加长测试 · 每档 5 窗，每窗 24 题", "Extended test · 5 windows per level, 24 tasks each", "加長測試 · 每檔 5 窗，每窗 24 題", "장시간 테스트 · 단계별 5구간, 구간당 24문제", "長時間テスト · 各段階5区間、1区間24問")}</label>
      {extended && <p className="text-xs leading-5 text-slate-600 sm:col-span-2">{ui("建议先跑完短测。每窗成功至少 20 次才显示 P95。长时间运行可能增加内存和散热压力。", "Run a short test first. P95 needs 20 successful responses per window. Long runs can increase memory use and heat.", "建議先跑完短測。每窗成功至少 20 次才顯示 P95。長時間執行可能增加記憶體和散熱壓力。", "짧은 테스트부터 실행하세요. P95는 구간당 20회 이상 성공해야 표시됩니다. 장시간 실행 시 메모리와 발열 부하가 늘 수 있습니다.", "まず短時間のテストを行ってください。P95 は区間ごとに20件以上成功した場合のみ表示します。長時間の実行ではメモリ負荷と発熱が増える場合があります。")}</p>}
      {valid && plannedSeconds > 1800 && <p className="text-xs leading-5 text-amber-800 sm:col-span-2">{ui("总时限为 30 分钟。按每题最长等待估算，可能无法测完。建议先只测单请求或减少测试项目。", "The test may exceed the 30-minute limit. Start with one request at a time or reduce the workload.", "總時限為 30 分鐘。按每題最長等待估算，可能無法測完。建議先只測單請求或減少測試項目。", "제한 시간은 30분입니다. 문제당 대기 시간에 따라 완료하지 못할 수 있습니다. 단일 요청부터 실행하거나 항목을 줄이세요.", "全体の制限は30分です。待ち時間の設定により完了できない可能性があります。1件ずつ試すか項目を減らしてください。")}</p>}
      {scheduled && <p className="text-xs leading-5 text-slate-600 sm:col-span-2">{ui("请先确认固定档表现稳定。定时档只观察排队与排空，不参与建议档位计算。", "Check the fixed levels first. Scheduled tests measure queueing and drain time separately and do not affect the recommended level.", "請先確認固定檔表現穩定。定時檔只觀察排隊與排空，不參與建議檔位計算。", "고정 부하가 안정적인지 먼저 확인하세요. 시간 지정 단계는 대기열 관찰에만 사용되며 권장 단계 산출에서 제외됩니다.", "先に固定負荷で安定性を確認します。定時実行は待ち行列の観測専用で、推奨段階の算出には使いません。")}</p>}
      {privateLog && <p className="text-xs leading-5 text-amber-800 sm:col-span-2">{ui("private.json 可能包含模型原答，仅供本地导入核查。不要分享此文件。", "Keep private.json on this device. It may contain original model answers.", "private.json 可能包含模型原答，僅供本地匯入核查。不要分享此檔案。", "private.json에 원본 답변이 포함될 수 있습니다. 로컬 검토 전용이며 공유하지 마세요.", "private.json には元の回答を含むことがあります。ローカル確認専用です。共有しないでください。")}</p>}
    </div>
    <DeviceMemory />
    <DeviceSizing load={load} plan={plan} scheduled={scheduled} single={single} valid={valid} change={next=>{
      if (next.control) setMixed(false);
      if (next.timingOnly) setPrivateLog(false);
      setLoad(next);
    }} />
    <label className="flex items-start gap-2 text-sm leading-6">
      <input type="checkbox" className="mt-1 size-4 accent-teal-700" checked={local} onChange={e=>setLocal(e.target.checked)}/>
      {ui("我确认模型在执行命令的设备上运行。未确认时只展示观测值。", "I confirm the model runs on this device. Without confirmation, only measurements will be shown.", "我確認模型在執行命令的裝置上執行。未確認時只展示觀測值。", "명령을 실행하는 기기에서 모델이 작동함을 확인했습니다. 미확인 시 관측값만 표시합니다.", "コマンドを実行するデバイスでモデルが動作することを確認しました。未確認の場合は観測値のみ表示します。")}
    </label>
    <div className="device-terminal rounded-xl bg-slate-950 p-4 text-white">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span role="status">{ui(
          `1 次预热 + ${count} 次计时请求 · 每档 ${windows} 窗 × ${requests} 题 · 总时限 ${valid ? budgetSeconds : "—"} 秒`,
          `1 warmup + ${count} timed requests · ${windows} windows × ${requests} tasks per level · ${valid ? budgetSeconds : "—"} s limit`,
          `1 次預熱 + ${count} 次計時請求 · 每級 ${windows} 區間 × ${requests} 題 · 總時限 ${valid ? budgetSeconds : "—"} 秒`,
          `예열 1회 + 측정 ${count}회 · 단계별 ${windows}구간 × ${requests}문제 · 제한 ${valid ? budgetSeconds : "—"}초`,
          `ウォームアップ1回 + 計測${count}回 · 各段階${windows}区間 × ${requests}問 · 制限${valid ? budgetSeconds : "—"}秒`,
        )}</span>
        <button type="button" disabled={!cmd} className="rounded-lg bg-teal-300 px-3 py-2 font-medium text-slate-950 disabled:opacity-50"
          onClick={async()=>{try {await navigator.clipboard.writeText(cmd);setCopied(cmd);}catch{setCopied("manual");}}}>
          {cmd && copied === cmd ? <StudioIcon name="check" size={16}/> :
            <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7"><rect x="8" y="7" width="12" height="14" rx="2"/><path d="M15 5V3H4v13h2"/></svg>}
          {cmd && copied === cmd ? ui("已复制", "Copied", "已複製", "복사됨", "コピーしました") : copied === "manual" ? ui("请手动复制", "Copy manually", "請手動複製", "직접 복사하세요", "手動でコピー") : ui("复制自测命令", "Copy test command", "複製自測命令", "테스트 명령어 복사", "テストコマンドをコピー")}
        </button>
      </div>
      {cmd ? <pre className="mt-3 whitespace-pre-wrap break-all text-sm leading-6 text-slate-200"><code>{cmd}</code></pre>
        : valid && plan.scheduleCannotFit ? <p role="alert" className="mt-3 text-sm text-amber-200">
          {ui("仅定时投递已耗尽预算。提高投递速率或减少题数。","Scheduled arrivals alone exhaust the budget. Raise the rate or reduce the task count.","僅定時投遞已耗盡預算。提高投遞速率或減少題數。","예약 도착만으로 예산이 소진됩니다. 속도를 높이거나 문제 수를 줄이세요.","定時投入だけで予算を使い切ります。速度を上げるか問題数を減らしてください。")}
        </p>
        : <p role="alert" className="mt-3 text-sm text-amber-200">{ui("请检查模型名和整数范围。等待 1–300000 ms，任务量 1–60000，未达标比例 0–99%。", "Check the model name and enter whole numbers. Use 1–300,000 ms for time limits, 1–60,000 for correct tasks and 0–99% for misses.", "請檢查模型名和整數範圍。等待 1–300000 ms，任務量 1–60000，未達標比例 0–99%。", "모델 이름과 정수 범위를 확인하세요. 대기 1–300000 ms, 문제 수 1–60000, 미달률 0–99%.", "モデル名と整数の範囲を確認してください。待ち時間は1〜300000 ms、課題数は1〜60000、未達率は0〜99%です。")}</p>}
    </div>
    <p className="text-xs leading-5 text-slate-600">{ui("使用已有本地模型，先确认服务不会转发到付费端点。测试前后读取所选模型的目录摘要、量化和引擎版本。目标随配方保存，改目标需重新运行。输出文件已存在时请改用新文件名。", "Use an installed model and check that requests stay local. The test reads the model digest, quantization and engine version before and after each run. Changing the saved goals requires a fresh run. Use a new output filename if the file exists.", "使用已有本地模型，先確認服務不會轉發到付費端點。測試前後讀取所選模型的目錄摘要、量化和引擎版本。目標隨配方儲存，改目標需重新執行。輸出檔案已存在時請改用新檔案名。", "이미 설치한 모델을 사용하고 유료 서비스로 전송되지 않는지 확인하세요. 테스트 전후에 모델 해시, 양자화, 엔진 버전을 확인합니다. 목표 변경 시 재실행이 필요합니다. 기존 파일과 다른 이름으로 저장하세요.", "既存のローカルモデルを使い、有料サービスに転送しないことを確認してください。前後にモデルのハッシュ、量子化、エンジン版を確認します。目標は設定に保存され、変更時は再実行が必要です。既存ファイルとは別の名前を使ってください。")}</p>
  </section>;
}
