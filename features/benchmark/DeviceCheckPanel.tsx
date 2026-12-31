"use client";

import dynamic from "next/dynamic";
import { runCoverage } from "./device-insights";
import { useDeviceReportText } from "./device-report-copy";
import { InventoryEntry, inventoryPath, useInventoryLink } from "./inventory-entry";

import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { useEffect, useRef, useState } from "react";
import { deviceLanguages, workloadOf, type DeviceLanguage } from "./device-tasks";
import { DeviceInterference } from "./DeviceInterference";
import { blocksQuickRetry } from "./pressure-recheck";
import { DeviceLaunch } from "./DeviceLaunch";
import { DeviceWindowGrid } from "./DeviceWindowGrid";
import { DeviceTimeline } from "./DeviceTimeline";
import { DeviceComparison, TransferCommand } from "./DeviceComparison";
import type { DeviceOrigin } from "./device-comparison";
import { GoalSetup, RunGoals, goalArgs } from "./DeviceGoalPanel";
import { parseDeviceReceipt, portableRecipe, stageFailures, type Receipt, type Stage } from "./device-receipt";
export { parseDeviceReceipt, comparisonBlockers } from "./device-receipt";

const ReceiptMigration = dynamic(() => import("./ReceiptMigration").then(m => m.ReceiptMigration));
const PressureRecheck = dynamic(() => import("./PressureRecheck").then(m => m.PressureRecheck));
const LocalLoadPanel = dynamic(() => import("./LocalLoadPanel").then(m => m.LocalLoadPanel));
const VllmCapacity = dynamic(() => import("./VllmCapacity").then(m => m.VllmCapacity));

function ServeDisclosure() {
  const ui = useInterfaceText();
  const [visited, setVisited] = useState(false);
  const disclosure = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    // Safari may dispatch the first native toggle before React hydrates.
    const reveal = () => {
      if (!disclosure.current) return;
      if (window.location.hash === "#vllm") disclosure.current.open = true;
      if (disclosure.current.open) setVisited(true);
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);
  return <details ref={disclosure} className="analysis-pane" data-load="vllm" id="vllm" onToggle={e => { if (e.currentTarget.open) setVisited(true); }}>
    <summary className="cursor-pointer font-semibold">{ui("导入 vLLM 压测结果，复核排队和延迟", "Import vLLM results and review queueing and latency", "匯入 vLLM 壓測結果，複核排隊與延遲", "vLLM 결과 가져오기 및 대기와 지연 확인", "vLLM の結果を読み込み、待機と遅延を確認")}</summary>
    {visited && <VllmCapacity />}
  </details>;
}

const DeviceInsights = dynamic(() => import("./DeviceInsights").then(m => m.DeviceInsights));

const feedback = "https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/new?template=device-feedback.yml";
const num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

function command(r?: Receipt["recipe"], language: DeviceLanguage = "zh") {
  const model = r?.api === "openai" ? "--api openai --base http://127.0.0.1:1234/v1 --model MODEL_ID" : r ? "--model MODEL_ID" : "--model qwen3.5:0.8b";
  const inputLanguage = r ? r.inputLanguage ?? "zh" : language;
  const languageArgs = inputLanguage === "zh" ? "" : "--language " + inputLanguage + " ";
  const args = !r ? "" : [
    "--levels " + r.levels.join(","), "--requests " + r.requests, "--windows " + r.windows,
    r.rate && "--rate " + r.rate, r.queue !== 2 && "--queue " + r.queue,
    r.deadlineMs !== 5000 && "--deadline-ms " + r.deadlineMs,
    r.timeoutMs !== 30000 && "--timeout-ms " + r.timeoutMs,
    r.maxSeconds !== 180 && "--max-seconds " + r.maxSeconds,
    workloadOf(r.id) === "control" && "--workload control",
    workloadOf(r.id) === "mixed" && "--workload mixed",
    r.pressureLimit && "--pressure-limit " + r.pressureLimit,
    r.timing === "buffered" && "--timing buffered", goalArgs(r.goals),
  ].filter(Boolean).join(" ") + " ";
  return "node scripts/local-device-check.mjs " + model + " " + languageArgs + args +
    (r?.api === "openai" ? "" : "--verify-artifact ") + "--out summary.json";
}

const total = (rows: Stage[], key: keyof Stage) => rows.reduce((n, row) => n + Number(row[key]), 0);
function goodput(rows: Stage[]) {
  const duration = total(rows, "durationMs");
  return !duration || rows.some(s => s.incomplete) ? null : total(rows, "correctTimely") * 60000 / duration;
}
function ms(n: number | null) {
  return n === null ? "—" : Math.round(n).toLocaleString("zh-CN") + " ms";
}
function range(rows: Stage[], key: "firstVisibleP50Ms" | "p50Ms") {
  if (rows.some(s => s.incomplete)) return "—";
  const values = rows.map(s => s[key]);
  if (!values.every(num) || (key === "firstVisibleP50Ms" && rows.some(s => s.firstVisibleCount !== s.succeeded))) return "—";
  const low = Math.round(Math.min(...values));
  const high = Math.round(Math.max(...values));
  return low === high ? ms(low) : low + "–" + high + " ms";
}

const card = "rounded-2xl border border-slate-200 bg-white p-5 sm:p-6";
const hint = "text-sm leading-6 text-slate-600";

const ModelMetrics = ["bars","check","test","clock"] as const;

function Results({ report, protocol, second, pairKey }: { report: Receipt; protocol: boolean; second?: Receipt; pairKey: number }) {
  const { locale, t, message } = useDeviceReportText();
  const label = (s: Stage) => s.mode === "closed" ? t("{0} 个在途", s.level) : t("{0} 次/秒", s.rate);
  const { controller, recipe, stages, stopped } = report;
  const grouped = new Map<string, Stage[]>();
  for (const s of stages) {
    const key = label(s);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(s);
  }
  const groups = Array.from(grouped.values());
  const max = Math.max(1, ...groups.map(g => g.length === recipe.windows ? goodput(g) ?? 0 : 0));
  const os = ({ darwin: "macOS", win32: "Windows", linux: "Linux" } as Record<string, string>)[controller.platform] ?? controller.platform;
  const local = report.execution.source === "user-declared-local";
  const remote = report.execution.source === "user-declared-remote";
  const last = stages.at(-1);
  const cause = last?.failure;
  const paused = cause?.httpStatus === 429 || cause?.httpStatus === 503;
  const stop = stopped === "warmup-failed" && report.warmup.status === "timeout"
    ? t("预热在 {0} 秒时超时。正式请求尚未开始。请先检查模型是否已加载，再决定是否延长超时。", recipe.timeoutMs / 1000)
    : stopped && ({ "unsafe-escalation": t("压力读数缺失或出现内存警告，未升档"),
    "pressure-unavailable": t("内存压力读数中断，已停止派发"),
    "window-below-target": recipe.goals ? t("当前窗口未满足升档目标，未再加压") : t("未设目标，只有全部按时答对才会继续升档"),
    "memory-pressure": t("控制机内存压力超限，已停止新请求"), "artifact-mismatch": t("本机模型摘要、量化或引擎版本不符或缺失，未发起推理"), budget: t("时间预算用尽"), cancelled: t("手动停止"), "stage-failed": t("窗口异常"), "warmup-failed": t("预热失败") } as Record<string, string>)[stopped];
  return <>
    <section className="device-result">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2><StudioIcon name="device" size={20}/>{controller.chip ?? t("未知芯片")} · {controller.memoryGiB.toFixed(0)} GiB</h2>
        <span className="device-origin"><StudioIcon name="info" size={15}/>
          {local ? t("用户声明在本机推理") : remote ? t("用户声明在远端推理 · 仅识别控制机") : t("仅识别控制机 · 执行端未知")}
        </span>
      </div>
      <p className="device-os">{os} {controller.arch}　·　Node {controller.node}　·　{recipe.api === "ollama" ? "Ollama" : t("OpenAI 兼容接口")}　·　{new Date(report.startedAt).toLocaleString(locale, { hour12: false })}</p>
      <dl className="device-metrics">
        {[
          [t("计划请求"), runCoverage(report).timed], [t("成功完成"), total(stages, "succeeded")],
          [t("按时且正确"), total(stages, "correctTimely")], [t("超时 / 未派发"), total(stages, "timeouts") + " / " + total(stages, "unsent")],
        ].map(([key, value], index) => <div key={key}>
          <dt><StudioIcon name={ModelMetrics[index]} size={15}/>{key}</dt>
          <dd>{value}</dd>
        </div>)}
      </dl>
      {stop && <p className="mt-4 text-amber-200">{stop} {t("· 计划数含未开始的窗口，超时和未派发只计已开窗口。中止窗口不计算吞吐量。")}</p>}
      {last && cause && <p className="mt-2 text-amber-200">
        {label(last)} · {t("第 {0} 窗第 {1} 题", last.window, cause.index + 1)} · {message(stageFailures[cause.status])}
        {cause.httpStatus && ` (HTTP ${cause.httpStatus})`} · {t("已停止派发，未派发 {0} 项。", last.unsent)}{" "}
        {paused ? t("请先确认服务已恢复，再用单请求复测。") : t("请先核对模型和服务状态，再用原配方重测。")}
      </p>}
    </section>
    {!protocol && stopped && <PressureRecheck report={report} />}
    {!protocol && <DeviceInsights key={"DeviceInsights-" + report.runId} report={report} second={second} pairKey={pairKey} />}
    {!protocol && <RunGoals report={report} />}
    {!protocol && <DeviceTimeline key={"DeviceTimeline-" + report.runId} report={report} />}
    {stages.length > 0 && <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="device-goal-title text-lg font-semibold"><StudioIcon name="bars" size={18}/>{t("负载表现")}</h2>
        <p className={hint}>{t("每窗 {0} 次 · 时限 {1} 秒", recipe.requests, recipe.deadlineMs / 1000)} · {t("题目语言")} {new Intl.DisplayNames([locale], {type: "language"}).of(recipe.inputLanguage ?? "zh")} · {t("单独预热")} {ms(report.warmup.elapsedMs)}</p>
      </div>
      <p className={"mt-1 " + hint}>{workloadOf(recipe.id) === "control" ? t("同一笔实付金额，分别加入 1 或 24 条带编号或标价的作废记录。") : workloadOf(recipe.id) === "mixed" ? t("长短收据交替，长题包含 24 条已作废记录。") : t("短收据抽取。")}{" "}{t("仅输出含正确数字金额的单字段 JSON，且从计划到达到返回满足时限，才计入有效吞吐。")}</p>
      <div className="mt-4 overflow-x-auto" role="region" tabIndex={0} aria-label={t("各档负载表现")}>
        <table className="w-full min-w-[710px] text-right text-sm tabular-nums">
          <caption className="sr-only">{t("按负载档位比较等待时间和有效吞吐")}</caption>
          <thead className="bg-slate-50 text-slate-600"><tr>
            <th className="p-3 text-left font-medium">{t("负载档")}</th>
            {[t("窗口"), t("按时且正确"), t("首字 P50"), t("总耗时 P50")].map(c => <th key={c} className="px-2 font-medium">{c}</th>)}
            <th className="w-[30%] px-3 font-medium">{t("有效吞吐 · 项/分钟")}</th>
          </tr></thead>
          <tbody>{groups.map(rows => {
            const s = rows[0], whole = rows.length === recipe.windows && rows.every(row => !row.incomplete);
            const value = whole ? goodput(rows) : null;
            return <tr className="border-b border-slate-100" key={label(s)}>
              <th scope="row" className="p-3 text-left font-semibold">{label(s)}{s.mode === "rate" && <span className="ml-2 text-xs font-normal text-slate-500">{t("定时")}</span>}</th>
              <td className="px-2">{rows.filter(row => !row.incomplete).length} / {recipe.windows}</td><td className="px-2">{whole ? total(rows, "correctTimely") + " / " + total(rows, "planned") : "—"}</td>
              <td className="px-2">{whole ? range(rows, "firstVisibleP50Ms") : "—"}</td><td className="px-2">{whole ? range(rows, "p50Ms") : "—"}</td>
              <td className="p-3"><div className="flex items-center gap-3">
                <div className="h-2 flex-1 rounded-full bg-slate-100" aria-hidden="true"><div style={{ width: ((value ?? 0) / max * 100) + "%" }} className={"h-full rounded-full " + (s.mode === "closed" ? "bg-teal-600" : "bg-sky-500")} /></div>
                <span className="w-14 font-semibold">{value?.toFixed(1) ?? "—"}</span>
              </div></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <p className="mt-4 text-xs leading-5 text-slate-500">{t("区间为各窗口中位数的最小值至最大值，首字以客户端观测为准。按各档总时长含排空折算，定时档受投递速率限制。在途数不代表并行解码数或用户容量。")}</p>
      <DeviceWindowGrid key={"DeviceWindowGrid-" + report.runId} stages={stages} />
    </section>}
    <p className="break-words px-1 text-xs leading-5 text-slate-500">
      {t("配方")} {recipe.id} · {report.recipeSha256.slice(0, 12)}　{t("/ 模型名摘要")} {report.modelHash.slice(0, 12)}　{t("/ 运行")} {report.runId.slice(0, 8)} · {" "}
      {report.artifact?.status === "catalog-match"
        ? `Ollama ${report.artifact.version} · ${report.artifact.quantization} · ${t("运行前后目录摘要一致")} ${report.artifact.digest.slice(0,12)} · ${t("未核实实际加载的权重和设备来源。")}`
        : report.artifact?.status === "changed" ? t("运行前后目录记录有变化，请重新测试。") : t("未验证制品身份和设备来源。")}
    </p>
  </>;
}

export function DeviceCheckPanel() {
  const [showLocalLoad, setShowLocalLoad] = useState(false);
  const { disclosure: localDisclosure, request, follow, reset } = useInventoryLink();
  useEffect(() => { if (localDisclosure.current?.open) setShowLocalLoad(true); }, [localDisclosure]);
  const ui = useInterfaceText();
  const { locale } = useLocale();
  const [trialBusy, setTrialBusy] = useState(false);
  const [language, setLanguage] = useState<DeviceLanguage>("zh");
  const [report, setReport] = useState<Receipt>();
  const [origin, setOrigin] = useState<DeviceOrigin>("unspecified");
  const [second, setSecond] = useState<Receipt>();
  const [error, setError] = useState(false);
  const [reading, setReading] = useState(false);
  const [revision, setRevision] = useState({ primary: 0, pair: 0 });
  const [copied, setCopied] = useState("");
  const loadId = useRef(0);
  const cmd = command(report?.recipe, language);
  const withheld = report && blocksQuickRetry(report);
  const mixed = report && workloadOf(report.recipe.id)==="mixed" ? report :
    second && workloadOf(second.recipe.id)==="mixed" ? second : undefined;
  const control = report && workloadOf(report.recipe.id)==="control" ? report :
    second && workloadOf(second.recipe.id)==="control" ? second : undefined;
  async function read(file: File, compare = false) {
    const current = ++loadId.current;
    setReading(true);
    setCopied("");
    setError(false);

    try {
      const data = await parseDeviceReceipt(file);
      if (current === loadId.current) {
        setOrigin("unspecified");
        // Reimporting an edited file under the same run ID must also detach stale private rows.
        setRevision(prev => ({ primary: compare ? prev.primary : current, pair: current }));
        if (compare) setSecond(data);
        else { setReport(data); setSecond(undefined); }
      }
    } catch {
      if (current === loadId.current) setError(true);
    } finally {
      if (current === loadId.current) setReading(false);
    }
  }
  return <main lang={locale} className="load-check device-check mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-7">
    <header className="device-header flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 className="device-title">{ui("设备与并发测试", "Device & load check", "裝置與並行測試", "기기 및 부하 테스트", "デバイスと負荷のテスト")}</h1>
        <p>{report ? ui("摘要仅在浏览器读取。导入另一份摘要可核对两次运行的条件。", "Summaries stay in your browser. Import a second one to compare conditions.", "摘要僅在瀏覽器讀取。匯入另一份摘要可核對兩次執行的條件。", "요약은 브라우저에서만 읽습니다. 다른 요약을 가져와 두 실행의 조건을 비교하세요.", "概要はブラウザ内だけで読み込みます。もう1件読み込むと実行条件を比較できます。") : ui("按等待时间和答对数量，找出这台设备适合的并发数。", "Find how many requests this device can handle within your time and accuracy limits.", "按等待時間和答對數量，找出這台裝置適合的並行數。", "대기 시간과 정답 수로 이 기기에 적합한 동시 요청 수를 찾습니다.", "待ち時間と正答数から、このデバイスに適した同時リクエスト数を調べます。")}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
      <a className="device-repeat-link" data-inventory-link="" href={inventoryPath} onClick={follow}>
        <StudioIcon name="file" size={16}/>
        {ui("库存报告与补测", "Inventory reports & retries", "庫存報告與補測", "재고 보고서 및 재검사", "在庫レポートと再テスト")}
      </a>
      {report && <a className="device-repeat-link" href="#device-quick"><StudioIcon name="restore" size={16}/>{ui("复用配方", "Repeat test", "復用配方", "설정 재사용", "設定を再利用")}</a>}
      {!report && <a className="text-sm text-teal-800 hover:underline" href="#device-quick">{ui("快速测试", "Quick test", "快速測試", "빠른 테스트", "クイックテスト")} <StudioIcon name="arrowDown" size={15}/></a>}
      {report && <label className="device-import">
        {second ? ui("更换对照", "Replace comparison", "更換對照", "비교 대상 변경", "比較対象を変更") : ui("导入第二份对照", "Import second summary", "匯入第二份對照", "비교할 요약 가져오기", "比較用の概要を読み込む")}
        <input type="file" className="sr-only" accept=".json,application/json" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void read(file, true);
        }} />
      </label>}
      <label className="device-import primary" aria-disabled={trialBusy}>
        <StudioIcon name="restore" size={17}/>
        {report ? ui("更换摘要", "Replace summary", "更換摘要", "요약 교체", "概要を差し替え") : ui("导入自测摘要", "Import test summary", "匯入自測摘要", "테스트 요약 가져오기", "テストの概要を読み込む")}
        <input disabled={trialBusy} type="file" className="sr-only" accept=".json,application/json" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void read(file);
        }} />
      </label>
      </div>
    </header>
    <ServeDisclosure />
    <details ref={localDisclosure} className="analysis-pane" data-load="local-capacity" onToggle={e=>{
      if (e.target !== e.currentTarget) return;
      setShowLocalLoad(e.currentTarget.open);
      if (!e.currentTarget.open) reset();
    }}>
      <summary className="cursor-pointer font-semibold">{ui("本机并发测试 · 复核耗时与答案", "Local concurrency · Review latency and answers",
        "本機並行測試 · 複核耗時與答案", "로컬 동시 요청 · 지연 시간 및 답변 검토", "ローカル同時実行 · 遅延と回答を確認")}</summary>
      {showLocalLoad && <InventoryEntry.Provider value={request}><LocalLoadPanel /></InventoryEntry.Provider>}
    </details>
    {reading && <p role="status" className={hint}>{ui("正在本机校验摘要…", "Checking the summary on this device…", "正在本機驗證摘要…", "기기에서 요약 확인 중…", "デバイスで概要を検証中…")}</p>}
    {error && <p role="alert" className="rounded-lg bg-amber-50 p-4 text-amber-900">{ui("无法校验结果。", "Could not verify the results. ", "無法驗證結果。", "결과를 확인할 수 없습니다.", "結果を確認できません。")}{report && ui("当前结果已保留。", "Your previous results are still here. ", "當前結果已保留。", "기존 결과는 유지됩니다.", "現在の結果は保持されます。")}{ui("请在本机或 HTTPS 页面导入原始摘要，检查是否误选了配方或逐题明细。", "Use a local or HTTPS page and choose the original summary JSON. Recipe and per-task files cannot be imported here.", "請在本機或 HTTPS 頁面匯入原始摘要，檢查是否誤選了配方或逐題明細。", "로컬 또는 HTTPS 페이지에서 원본 요약을 가져오세요. 설정이나 문제별 기록을 선택하지 않았는지 확인하세요.", "ローカルまたは HTTPS ページで元の概要を読み込んでください。設定や設問別の記録を選んでいないか確認してください。")}</p>}
    {!report && <fieldset className="device-language">
      <legend className="sr-only">{ui("测试语言", "Test language", "測試語言", "테스트 언어", "テスト言語")}</legend>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="text-sm font-semibold">{ui("收据语言", "Receipt language", "收據語言", "영수증 언어", "レシートの言語")}</span>
        {(Object.keys(deviceLanguages) as DeviceLanguage[]).map(code =>
          <label key={code} className="flex cursor-pointer items-center gap-1.5 py-1 text-sm">
            <input type="radio" className="accent-teal-700" name="workload-language" disabled={trialBusy} checked={language===code}
              onChange={() => { setLanguage(code); setCopied(""); }} />
            <span lang={code}>{deviceLanguages[code]}</span>
          </label>)}
      </div>
      <p>{ui("语言决定下方收据题的输入。跨设备对照请使用同一种语言。", "This sets the language of the receipt tasks below. Use the same language on both devices.", "語言決定下方收據題的輸入。跨裝置對照請使用同一種語言。", "아래 영수증 문제에 사용할 언어입니다. 기기 간 비교에는 같은 언어를 사용하세요.", "以下のレシート問題で使用する言語です。デバイス間で比較する場合は同じ言語を選択してください。")}</p>
    </fieldset>}
    {!report && <DeviceLaunch key={language} lock={setTrialBusy} reading={reading} language={language} loaded={data=>{loadId.current++; setReading(false); setOrigin("unspecified"); setReport(data); setError(false);setCopied("");}} />}
    {!report && <div className="device-goals"><GoalSetup language={language} /></div>}
    {!report && <details className={card}>
      <summary className="cursor-pointer font-medium">{ui("专项测试 · 作废金额干扰", "Targeted test · Voided receipts", "專項測試 · 作廢金額干擾", "추가 테스트 · 취소 금액의 영향", "個別テスト · 取消金額の影響")}</summary>
      <p className={"my-3 " + hint}>{ui("对同一张收据，分别加入 1 条或 24 条作废记录，再把标价替换为货架编号。单并发，每轮 4 笔实付金额，共 16 次请求。先确认 Ollama 使用本地模型，再在项目目录运行。在本页导入 control.json 查看结果。", "Compare receipts with 1 or 24 voided items, then replace prices with shelf IDs. This makes 16 sequential requests with 4 amounts per round. Check that Ollama runs locally. Run the command from the project folder and import control.json here.", "對同一張收據，分別加入 1 條或 24 條作廢記錄，再把標價替換為貨架編號。單並行，每輪 4 筆實付金額，共 16 次請求。先確認 Ollama 使用本地模型，再在項目目錄執行。在本頁匯入 control.json 檢視結果。", "같은 영수증에 취소 항목을 1개 또는 24개 추가한 후 가격을 선반 번호로 바꿉니다. 회당 결제액 4개로 총 16회 순차 요청합니다. Ollama의 로컬 추론을 확인하고 프로젝트 폴더에서 실행한 후 control.json을 가져오세요.", "同じレシートに取消記録を1件または24件追加し、値札を棚番号に置き換えます。各回4つの支払額で合計16回、順番に送信します。Ollama がローカルで動作することを確認してプロジェクト内で実行し、control.json を読み込んでください。")}</p>
      <code className="block break-all rounded-lg bg-slate-100 p-3 text-sm">node scripts/local-device-check.mjs --model qwen3.5:0.8b{language !== "zh" ? " --language " + language : ""} --workload control --levels 1 --requests 16 --local-execution --verify-artifact --out control.json</code>
    </details>}
    {report && second && <div className="device-section-links">
      <a href="#device-run-a"><StudioIcon name="bars" size={16}/>{ui("运行 A 详情", "Run A details", "執行 A 詳情", "실행 A 세부 정보", "実行 A の詳細")}</a>
      <button type="button" className="text-sm font-medium text-teal-800 underline underline-offset-4" onClick={() => {
        loadId.current++; setRevision({primary:loadId.current, pair:loadId.current}); setReading(false); setReport(second); setSecond(report); setCopied(""); setError(false);
      }}><StudioIcon name="refresh" size={15}/>{ui("交换 A / B", "Swap A / B", "交換 A / B", "A / B 교환", "A / B を入れ替え")}</button>
      <button className="text-sm text-teal-800 underline underline-offset-4" onClick={() => { loadId.current++; setReading(false); setSecond(undefined); setOrigin("unspecified"); setError(false); }}><StudioIcon name="close" size={15}/>{ui("移除对照", "Remove comparison", "移除對照", "비교 대상 제거", "比較対象を削除")}</button>
    </div>}
    {mixed && <DeviceInterference key={mixed.runId+(control?.runId??"")} mixed={mixed} control={control} />}
    {report && second && !(mixed && control) && <DeviceComparison key={"DeviceComparison-" + revision.pair} first={report} second={second} origin={origin} setOrigin={setOrigin} />}
    {report && second && <h2 id="device-run-a" tabIndex={-1} className="text-lg font-semibold">{ui("运行 A 详情", "Run A details", "執行 A 詳情", "실행 A 세부 정보", "実行 A の詳細")}</h2>}
    {report && <Results key={"Results-" + revision.primary} report={report} protocol={origin === "protocol"} second={second} pairKey={revision.pair} />}
    {report && <ReceiptMigration key={"ReceiptMigration-" + revision.primary} report={report} />}
    <section className={card} id="device-quick" tabIndex={-1}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{report ? ui("复用本次配方", "Repeat this test", "復用本次配方", "같은 설정으로 반복", "同じ設定で再実行") : ui("快速测试 · 最多 12 次请求", "Quick test · Up to 12 requests", "快速測試 · 最多 12 次請求", "빠른 테스트 · 최대 12회 요청", "クイックテスト · 最大12リクエスト")}</h2>
        {report && <button className="text-sm font-medium text-teal-800 underline underline-offset-4" type="button"
          onClick={() => { loadId.current++; setReading(false); setReport(undefined); setSecond(undefined); setOrigin("unspecified"); setError(false); setCopied(""); window.scrollTo(0, 0); }}>
          {ui("返回设置新目标", "Set new goals", "返回設定新目標", "새 목표 설정", "新しい目標を設定")}
        </button>}
        {report && <button type="button" className="text-sm text-teal-800 underline underline-offset-4" onClick={()=>{
          const link=document.createElement("a");
          link.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
          link.download="device-summary-"+report.runId+".json";
          link.click();
          setTimeout(()=>URL.revokeObjectURL(link.href),1000);
        }}>{ui("保存自测摘要", "Save summary", "儲存自測摘要", "테스트 요약 저장", "テストの概要を保存")}</button>}
        {report && report.stopped !== "artifact-mismatch" && <button type="button"
          className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-medium text-white" onClick={() => {
            const body = new Blob([JSON.stringify(portableRecipe(report), null, 2)], { type: "application/json" });
            const link = document.createElement("a");
            link.href = URL.createObjectURL(body);
            link.download = "device-recipe.json";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
          }}>{ui("下载公开配方", "Download public recipe", "下載公開配方", "공개 설정 다운로드", "公開設定をダウンロード")}</button>}
        {!withheld && <button type="button" className="text-sm font-medium text-teal-800 underline underline-offset-4" onClick={async () => {
          try { await navigator.clipboard.writeText(cmd); setCopied("done"); }
          catch { setCopied("manual"); }
        }}><span role="status">{copied === "done" ? ui("已复制", "Copied", "已複製", "복사됨", "コピーしました") : copied === "manual" ? ui("请手动复制", "Copy manually", "請手動複製", "직접 복사하세요", "手動でコピー") : ui("复制命令", "Copy command", "複製命令", "명령어 복사", "コマンドをコピー")}</span></button>}
      </div>
      {withheld ? <p className={"mt-2 " + hint}>{ui(
        "已隐藏直接重试命令。请先核对中止原因，必要时在目标设备检查内存与模型版本。",
        "Direct retry commands are hidden. Check the interruption, memory and model version on the target device.",
        "已隱藏直接重試指令。請先核對中斷原因，並在目標裝置確認記憶體與模型版本。",
        "바로 재시도하는 명령은 숨겼습니다. 대상 기기에서 중단 사유, 메모리 및 모델 버전을 확인하세요.",
        "再試行コマンドは非表示です。対象端末で中断理由、メモリ、モデルのバージョンを確認してください。"
      )}</p> : <>
      <p className={"mt-2 " + hint}>{ui("在目标设备安装 Node 22，启动本地推理服务，进入项目根目录。", "Install Node 22 on the test device, start the local inference server and open the project folder. ", "在目標裝置安裝 Node 22，啓動本地推理服務，進入項目根目錄。", "테스트 기기에 Node 22를 설치하고 로컬 추론 서버를 시작한 후 프로젝트 폴더를 여세요. ", "対象デバイスに Node 22 をインストールし、ローカル推論サービスを起動してプロジェクトのルートを開きます。")}{report ? ui("为保护隐私，摘要不含明文模型名。请将 MODEL_ID 和端口替换为实际值，确认量化和引擎版本一致。", "The summary omits the model name. Replace MODEL_ID and the port, then check that quantization and engine versions match. ", "為保護隱私，摘要不含明文模型名。請將 MODEL_ID 和端口替換為實際值，確認量化和引擎版本一致。", "요약에는 모델 이름이 없습니다. MODEL_ID와 포트를 바꾸고 양자화와 엔진 버전이 일치하는지 확인하세요. ", "プライバシーのため概要にモデル名は含まれません。MODEL_ID とポートを置き換え、量子化とエンジンのバージョンが一致するか確認します。") : ui("将示例模型和端口换成实际值。", "Replace the example model and port with your own. ", "將示例模型和端口換成實際值。", "예시 모델과 포트를 실제 값으로 바꾸세요. ", "モデルとポートを実際の値に置き換えます。")}{ui("确保输出文件不存在。仅在确认模型运行于本机时添加 ", "Choose a new output filename. Only if you have confirmed local inference, add ", "確保輸出檔案不存在。僅在確認模型執行於本機時添加 ", "새 출력 파일 이름을 사용하세요. 로컬 추론이 확인된 경우에만 다음 옵션을 추가하세요. ", "新規出力ファイル名を指定し、ローカル推論を確認できた場合のみ次のオプションを追加してください。")}<code>--local-execution</code>{ui("。", ".", "。", ".", "。")}</p>
      <pre className="mt-3 whitespace-pre-wrap break-all rounded-xl bg-slate-100 p-4 text-sm text-slate-800"><code>{cmd}</code></pre>
      {report && report.stopped !== "artifact-mismatch" && <details className="mt-3 rounded-xl bg-teal-50 px-4 py-3 text-sm text-teal-950">
        <summary className="cursor-pointer font-medium">{ui("带到另一台设备，或中断后重新测试", "Repeat on another device or restart an interrupted test", "帶到另一台裝置，或中斷後重新測試", "다른 기기에서 실행하거나 중단 후 다시 테스트", "別のデバイスで実行、または中断後に再テスト")}</summary>
        <p className="mt-2 leading-6">{ui("复制本项目的 scripts/local-device-check.mjs 和下载的 device-recipe.json 到新目录，保留 scripts 子目录。配方仅携带公开题、运行参数、来源编号和可用的制品核对信息。目标机器需重新指定模型。已核验的配方要求目录摘要、量化与引擎版本一致。", "Copy scripts/local-device-check.mjs and device-recipe.json into a new folder, keeping the scripts subfolder. Recipes contain public tasks, settings, source IDs and available verification metadata. Choose a model on the new device. For verified recipes, the catalog digest, quantization and engine version must match.", "複製本項目的 scripts/local-device-check.mjs 和下載的 device-recipe.json 到新目錄，保留 scripts 子目錄。配方僅攜帶公開題、執行參數、來源編號和可用的製品核對資訊。目標機器需重新指定模型。已核驗的配方要求目錄摘要、量化與引擎版本一致。", "scripts 폴더를 유지한 채 scripts/local-device-check.mjs와 내려받은 device-recipe.json을 새 폴더로 복사합니다. 공개 문제, 설정, 출처 ID와 검증 정보만 포함됩니다. 새 기기에서 모델을 지정하세요. 검증된 설정은 목록 해시, 양자화, 엔진 버전이 일치해야 합니다.", "scripts フォルダーを保ったまま scripts/local-device-check.mjs と取得した device-recipe.json を新しいフォルダーにコピーします。公開課題、実行設定、出典 ID、照合情報のみ含まれます。移行先でモデルを指定してください。検証済み設定では一覧のハッシュ、量子化、エンジン版が一致する必要があります。")}</p>
        <TransferCommand key={report.runId} data={report} />
        <p className="mt-2 leading-6">{ui("仅在上一轮已经结束后启动复测。每次从预热和第 1 窗重新开始，原结果保留。完成后选择「导入第二份对照」，打开 repeat.json。", "Wait for the current run to finish. Each repeat starts with a warmup and the first window. Previous results are kept. Select Import second summary and open repeat.json.", "僅在上一輪已經結束後啓動復測。每次從預熱和第 1 窗重新開始，原結果保留。完成後選擇「匯入第二份對照」，打開 repeat.json。", "이전 실행이 끝난 후 재실행하세요. 예열과 첫 구간부터 다시 시작하며 이전 결과는 보존됩니다. 완료 후 비교할 요약 가져오기에서 repeat.json을 여세요.", "前の実行が終わってから再テストしてください。毎回ウォームアップと最初の区間から開始し、以前の結果は残ります。完了後に「比較用の概要を読み込む」で repeat.json を開きます。")}</p>
      </details>}
      </>}
      <p className={"mt-2 " + hint}>{ui("如需对照两份摘要，请在两端均确认本机执行。Ollama 的 ", "Confirm local inference on both devices before comparing summaries. For Ollama, ", "如需對照兩份摘要，請在兩端均確認本機執行。Ollama 的 ", "요약을 비교할 때 두 기기 모두 로컬 추론인지 확인하세요. Ollama에서 ", "概要を比較する場合は双方でローカル実行を確認してください。Ollama の ")}<code>--verify-artifact</code>{ui(" 会在测试前后读取本机模型目录和版本，只保留所选模型的摘要、量化和引擎版本。旧摘要和其他接口仍可单独查看。", " checks the local catalog and version before and after the test. Only the model digest, quantization and engine version are kept. Older summaries and other APIs can still be reviewed individually.", " 會在測試前後讀取本機模型目錄和版本，只保留所選模型的摘要、量化和引擎版本。舊摘要和其他接口仍可單獨檢視。", " 옵션은 테스트 전후에 목록과 버전을 확인하며 모델 해시, 양자화와 엔진 버전만 보관합니다. 이전 요약과 다른 API 결과는 개별 검토할 수 있습니다.", " はテスト前後にモデル一覧とバージョンを読み取り、対象のハッシュ、量子化、エンジン版のみを保持します。古い概要や別の API も個別に確認できます。")}</p>
      {!report && <p className={"mt-2 " + hint}>{ui("导入第一份摘要后，选择「导入第二份对照」。请在两端核对模型并确认本机执行。", "Once you import the first summary, select Import second summary. Verify the model and local execution on both devices.", "匯入第一份摘要後，選擇「匯入第二份對照」。請在兩端核對模型並確認本機執行。", "첫 요약을 가져온 후 비교할 요약 가져오기를 선택하세요. 두 기기의 모델과 로컬 실행 여부를 확인하세요.", "1件目の読み込み後に「比較用の概要を読み込む」を選択してください。双方でモデルとローカル実行を確認します。")}</p>}
      <p className={"mt-3 " + hint}>{ui("页面只在浏览器内读取文件，不会上传。反馈前请检查设备信息和模型名摘要，隐藏个人资料、目录、凭据与原答。 ", "Files stay in your browser. Before sharing feedback, check device details and model fingerprints. Remove personal information, paths, credentials and original answers.", "頁面只在瀏覽器內讀取檔案，不會上傳。反饋前請檢查裝置資訊和模型名摘要，隱藏個人資料、目錄、憑據與原答。 ", "파일은 브라우저에서만 읽습니다. 의견을 보내기 전에 기기 정보와 모델 식별자를 확인하고 개인 정보, 경로, 인증 정보와 원본 답변을 제거하세요.", "ファイルはブラウザ内でのみ読み取り、送信しません。共有前にデバイス情報とモデル識別子を確認し、個人情報、パス、認証情報、元の回答を削除してください。")}</p>
      <a href={feedback} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-medium text-teal-800 underline underline-offset-4">{ui("向项目反馈设备与环境差异 ↗", "Report device or environment differences ↗", "向項目反饋裝置與環境差異 ↗", "기기 및 환경 차이 보고 ↗", "デバイスや環境による違いを報告 ↗")}</a>
    </section>
  </main>;
}
