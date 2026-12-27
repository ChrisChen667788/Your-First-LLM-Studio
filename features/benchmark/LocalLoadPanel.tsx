"use client";

import { useEffect, useRef, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { batchMetrics, failedLoad, loadDifferences, sameObservations, localLoadSchema, replayDeadline, type LocalLoad, type LoadOutcome } from "./local-load";
import { LoadRecoveryPanel } from "./LoadRecoveryPanel";
import { conflictingModes } from "./load-observations";
import { PersonalJsonCheck } from "./PersonalJsonCheck";
import { ExtractionProbe } from "./ExtractionProbe";
import { JsonProbe } from "./JsonProbe";
import { LoadServiceCheck, LoadEnvironment } from "./LoadServiceCheck";
import { LoadFieldCheck } from "./LoadFieldCheck";
import { LoadCountShare } from "./LoadCountShare";
import { LoadPlanHandoff } from "./LoadPlanHandoff";
import { LoadPairPanel } from "./LoadPairPanel";
import type { RetryMode } from "./load-handoff";
import { LoadRepeatPanel } from "./LoadRepeatPanel";
import { LoadCapacityPanel } from "./LoadCapacityPanel";
import { ResponseTrace } from "./ResponseTrace";
import { maxLoadBytes, parseLoadFile } from "./local-load-import";
import styles from "./DeviceInsight.module.css";
import css from "./LocalLoadPanel.module.css";

const serviceNames = { "lm-studio":"LM Studio", ollama:"Ollama", vllm:"vLLM*" };
const noValue = "—";

function PlanPreview() {
  const t = useInterfaceText();
  const [service,setService] = useState("ollama");
  const [widths,setWidths] = useState("1,2");
  const [compatible,setCompatible] = useState(false);
  const [rounds,setRounds] = useState(1);
  const [work,setWork] = useState("arithmetic");
  const calls = 1 + rounds * 4 * widths.split(",").length;
  const cmd = "node_modules/.bin/tsx scripts/measure-local-load.ts " + service +
    " MODEL_ID --widths " + widths + " --rounds " + rounds + " --workload " + work + (compatible ? " --format v2" : "");
  return <details className={styles.row}>
    <summary>{t("准备本机测试命令","Prepare a local command","準備本機測試命令","로컬 테스트 명령 준비","ローカルテストの準備")}</summary>
    <div className={styles.box}>
      <label>{t("本机服务","Local service","本機服務","로컬 서비스","ローカルサービス")}
        <select value={service} onChange={e=>setService(e.target.value)}>
          {Object.entries(serviceNames).map(([key,label])=><option value={key} key={key}>{label}</option>)}
        </select>
      </label>
      <label>{t("任务","Task","任務","작업","タスク")}
        <select value={work} onChange={e=>setWork(e.target.value)}>
          <option value="arithmetic">{t("纯数字","Number only","純數字","숫자만","数値のみ")}</option><option value="json">JSON</option>
        </select>
      </label>
      <label>{t("并发档位","Concurrency levels","並行層級","동시 요청 단계","同時実行数")}
        <select value={widths} onChange={e=>setWidths(e.target.value)}>
          {["1","1,2","1,2,4"].map(w=><option key={w}>{w}</option>)}
        </select>
      </label>
      <label>{t("每档轮数","Rounds per level","每組輪數","단계별 반복","各段階の回数")}
        <select value={rounds} onChange={e=>setRounds(Number(e.target.value))}>
          {[1,2,5,25].map(n=><option key={n}>{n}</option>)}
        </select>
      </label>
    </div>
    <p role="status">{t("最多调用次数（含一次预热）","Max calls including one warm-up","最多呼叫次數（含一次預熱）","최대 호출 횟수(예열 1회 포함)","最大呼び出し数（予備実行 1 回を含む）")} · <strong>{calls}</strong></p>
    <p>{t("在源码目录替换 MODEL_ID。先预览，确认资源充足后再执行下方第二条命令。输出另存为 JSON。",
      "Replace MODEL_ID in the source directory. Preview first. Run the second command only with enough resources and save the output as JSON.",
      "在原始碼目錄替換 MODEL_ID。先預覽，確認資源充足再執行第二條指令。輸出另存為 JSON。",
      "소스 폴더에서 MODEL_ID를 바꾸세요. 먼저 미리 보고, 자원이 충분하면 두 번째 명령을 실행해 결과를 JSON으로 저장하세요.",
      "ソースフォルダで MODEL_ID を指定。最初にプレビューし、余裕があれば 2 番目のコマンドを実行して JSON に保存します。")}</p>
    <label className={css.checkLine}>
      <input type="checkbox" data-compatible-report="" checked={compatible} onChange={e=>setCompatible(e.target.checked)}/>
      {t("使用旧格式 v2，省略 v3 响应诊断","Use v2 without v3 response diagnostics","使用舊格式 v2，省略 v3 回應診斷","이전 v2 형식 사용, v3 응답 진단 제외","旧形式 v2 を使用し、v3 の応答診断を省略")}
    </label>
    <code className={css.command} tabIndex={0}>{cmd} --dry-run</code>
    <code className={css.command} tabIndex={0}>{cmd}</code>
  </details>;
}

function useOutcomes(): Record<LoadOutcome,string> {
  const t = useInterfaceText();
  return {
    correct:t("符合要求","Exact","符合要求","일치","一致"),
    value:t("数值错误","Wrong value","數值錯誤","값 오류","値の誤り"),
    format:t("格式不符","Invalid format","格式不符","형식 오류","形式の誤り"),
    empty:t("空答","Empty","空答","빈 답변","空の回答"),
    truncated:t("输出截断","Truncated","輸出截斷","출력 잘림","出力打ち切り"),
    filtered:t("被过滤","Filtered","遭篩除","필터링됨","フィルタ済み"),
    unknown:t("未匹配，原因未知","Mismatch, cause unknown","未符合，原因不明","불일치, 원인 미상","不一致、原因不明"),
    timeout:t("单请求超时","Request timeout","單次請求逾時","요청 시간 초과","要求タイムアウト"),
    cancelled:t("已取消","Cancelled","已取消","취소됨","キャンセル"),
    budget:t("超出总时限","Time budget reached","超過總時限","전체 시간 초과","全体の制限時間に到達"),
    identity:t("模型信息变化","Model identity changed","模型資訊改變","모델 정보 변경","モデル情報が変化"),
    memory:t("内存不足","Out of memory","記憶體不足","메모리 부족","メモリ不足"),
    busy:t("服务繁忙","Service busy","服務忙碌","서비스 사용량 초과","サービス混雑"),
    transport:t("请求或响应异常","Request or response error","請求或回應異常","요청 또는 응답 오류","要求または応答エラー"),
  };
}

function Inspection({ report, deadline, onPreview }: {
  report: LocalLoad; deadline: number | null; onPreview: (mode: RetryMode) => void;
}) {
  const t = useInterfaceText();
  const {locale} = useLocale();
  const labels = useOutcomes();
  const [width,setWidth] = useState(report.batches[0]?.width);
  const [filter,setFilter] = useState("issues");
  const batch = report.batches.find(b=>b.width===width);
  const metrics = batch && batchMetrics(batch,report.plan,deadline);
  const legacy = report.schema !== localLoadSchema;
  const statuses = {
    complete:t("请求已完成","Requests complete","請求已完成","요청 완료","要求完了"),
    failed:t("请求失败，已停止","Stopped on failure","請求失敗，已停止","실패 후 중지","要求失敗で停止"),
    budget:labels.budget, cancelled:labels.cancelled,
  };
  const issue = report.warmup.find(failedLoad) ?? report.warmup.find(row => row.outcome !== "correct");
  const rate = (n: number|null) => n === null ? noValue : n.toLocaleString(locale,{maximumFractionDigits:2});
  const late = batch && deadline !== null ? replayDeadline(batch,deadline) : [];
  const visible = batch?.rows.filter(r => filter === "all" || (filter === "late" ? late.includes(r.index)
    : r.outcome !== "correct" || late.includes(r.index))) ?? [];
  const notStarted = report.plan.widths.filter(w => !report.batches.some(b=>b.width===w));
  return <div className={css.sheet}>
    <strong>{serviceNames[report.service]} · {statuses[report.status]}</strong>
    <p>{new Date(report.measuredAt).toLocaleString(locale)} · {report.platform} / {report.arch} · {report.memoryGiB ?? noValue} GiB · Node {report.node}</p>
    <p>{t("目录量化","Catalog quantization","目錄量化","목록 양자화","カタログ量子化")} {report.quantization ?? noValue} · {t("已加载上下文","Loaded context","已載入上下文","로드된 컨텍스트","読み込み済みコンテキスト")} {report.loadedContext ?? noValue}</p>
    <p>{report.plan.workload === "json" ? "JSON" : t("纯数字","Numbers","純數字","숫자","数値")} · {t("预热","Warm-up","預熱","예열","予備実行")} {report.warmup.length}/{report.plan.warmups}
      {issue && " · " + labels[issue.outcome]} · {t("原时限","Original deadline","原時限","원래 제한 시간","元の制限時間")} {legacy ? noValue : report.plan.deadlineMs + " ms"}</p>
    {legacy && <p>{t("v1 缺少来源与时限，不参与差值计算。","v1 lacks provenance and deadline. No deltas.","v1 缺少來源與時限，不計算差值。","v1에는 출처와 제한 시간이 없어 차이를 계산하지 않습니다.","v1 は出所と期限がないため差分を計算しません。")}</p>}
    <LoadRecoveryPanel report={report} labels={labels} onPreview={onPreview}/>
    {!!notStarted.length && <p>{t("未启动档位","Unstarted levels","未開始的層級","미시작 단계","未開始の段階")} · {notStarted.join(", ")}</p>}
    {batch && metrics && <>
      <div className={styles.box}>
        <label>{t("请求并发","Requested concurrency","請求並行數","동시 요청","指定同時実行数")}
          <select value={width} data-width="" onChange={e=>setWidth(Number(e.target.value))}>
            {report.batches.map(b=><option key={b.width}>{b.width}</option>)}
          </select>
        </label>
        <dl><dt>{t("实测在途峰值","Peak in flight","實測在途峰值","최대 동시 요청","同時処理の観測ピーク")}</dt><dd>{metrics.peak ?? noValue}</dd></dl>
      </div>
      <dl className={styles.box}>
        <div><dt>{t("已完成 / 计划","Completed / planned","已完成 / 計畫","완료 / 계획","完了 / 計画")}</dt><dd>{metrics.completed} / {metrics.planned}</dd></div>
        <div><dt>{t("失败 / 未发送","Failed / unsent","失敗 / 未傳送","실패 / 미전송","失敗 / 未送信")}</dt><dd>{metrics.failed} / {metrics.unsent}</dd></div>
        <div><dt>{t("按时正确 / 全部正确","On time / all correct","準時正確 / 全部正確","기한 내 정답 / 전체 정답","時間内の正解 / 全正解")}</dt><dd data-timely="">{metrics.timely ?? noValue} / {metrics.correct}</dd></div>
        <div><dt>{t("每分钟按时正确","Timely correct / min","每分鐘準時正確","분당 기한 내 정답","時間内正解 / 分")}</dt><dd>{rate(metrics.goodPerMinute)}</dd></div>
        <div><dt>{t("每分钟完成","Completed / min","每分鐘完成","분당 완료","完了 / 分")}</dt><dd>{rate(metrics.deliveredPerMinute)}</dd></div>
        <div><dt>{t("整档耗时","Level duration","整組耗時","단계 소요 시간","段階の所要時間")}</dt><dd>{batch.wallMs.toLocaleString(locale)} ms</dd></div>
      </dl>
      <dl className={styles.row}>
        {([
          [t("首次输出","First output","首次輸出","첫 출력","最初の出力"),metrics.first],
          [t("首个可见字","First visible text","首個可見字","첫 표시 텍스트","最初の可視テキスト"),metrics.visible],
          [t("端到端","End to end","端到端","종단 간","エンドツーエンド"),metrics.end],
        ] as const).map(([name,stats])=><div key={name} className={css.clock}>
          <dt>{name} · n={stats.n}</dt>
          <dd>P50 {stats.p50 ?? noValue} · P95 {stats.p95 ?? noValue} · P99 {stats.p99 ?? noValue} ms</dd>
        </div>)}
      </dl>
      {!legacy && deadline !== null && <LoadRepeatPanel key={width} batch={batch}
        rounds={report.plan.rounds} labels={labels} deadline={deadline}/>}
      <details className={styles.row} data-load-rows="">
        <summary>{t("按题位检查","Inspect requests","按題位檢查","요청별 확인","要求ごとに確認")}</summary>
        <label className={styles.box}>{t("筛选结果","Filter results","篩選結果","결과 필터","結果を絞り込む")}
          <select value={filter} onChange={e=>setFilter(e.target.value)}>
            <option value="issues">{t("错误或迟到","Errors or late","錯誤或遲到","오류 또는 지연","誤りまたは遅延")}</option>
            {deadline !== null && <option value="late">{t("仅迟到的正确答案","Only late correct answers","只看遲到的正確答案","늦은 정답만","遅れた正解のみ")}</option>}
            <option value="all">{t("全部已发送","All sent","全部已傳送","전송 전체","送信済みすべて")}</option>
          </select>
        </label>
        {visible.length ? <ul tabIndex={0} className={css.rows}>{visible.map(r=><li className={css.clock} key={r.index}>
          <span>#{r.index+1} · {labels[r.outcome]}{late.includes(r.index) && " · "+t("迟到","Late","遲到","지연","遅延")}</span>
          <span>{r.ms.toLocaleString(locale)} ms</span>
        </li>)}</ul> : <p>{t("无匹配请求","No matching requests","無相符請求","일치하는 요청 없음","該当する要求なし")}</p>}
      </details>
    </>}
  </div>;
}

function CompareLoads({ first, second, override }: { first:LocalLoad;second:LocalLoad;override:number|null }) {
  const t = useInterfaceText();
  const reasons = loadDifferences(first,second);
  const labels = {
    legacy:"v1",
    partial:t("未完成","Partial run","未完成","미완료","未完了"),
    service:t("服务协议","Service protocol","服務協定","서비스 프로토콜","サービス規約"),
    model:t("模型标识","Model key","模型識別碼","모델 식별자","モデル識別子"),
    artifact:t("制品或量化","Artifact or quantization","製品或量化","모델 파일 또는 양자화","モデルファイルまたは量子化"),
    context:t("加载上下文","Loaded context","載入上下文","로드된 컨텍스트","読み込み済みコンテキスト"),
    machine:t("系统环境","System","系統環境","시스템 환경","システム環境"),
    plan:t("测量条件","Test plan","測量條件","측정 조건","測定条件"),
    duplicate:t("观测重复","Duplicate observations","觀測重複","관측 중복","重複した観測"),
    overlap:t("并发未核实","Unverified concurrency","並行數未核實","동시 요청 미확인","同時実行未確認"),
  };
  return <div className={styles.row} role="status" data-comparison="">
    {reasons.length ? <p>{t("条件不同或证据不足，仅并列展示。","Different or missing evidence. Side by side only.","條件不同或證據不足，僅並列展示。","조건이 다르거나 근거가 부족해 나란히 표시합니다.","条件不一致または証拠不足のため並列表示のみ。")} {reasons.map(r=>labels[r]).join(" · ")}</p> : <>
      <p>{t("每分钟按时正确数变化（B − A），仅描述两次观测。","Change in timely correct answers/min (B − A). Two observations only.","每分鐘準時正確數變化（B − A），僅描述兩次觀測。","분당 기한 내 정답 변화(B − A), 두 관측값만 반영합니다.","時間内の正解数/分の変化（B − A）。2 回の観測のみ。")}</p>
      {first.batches.map((a,i)=>{
        if (sameObservations(a,second.batches[i])) return <p key={a.width}>×{a.width} · {labels.duplicate}</p>;
        const x = batchMetrics(a,first.plan,override ?? first.plan.deadlineMs).goodPerMinute;
        const y = batchMetrics(second.batches[i],second.plan,override ?? second.plan.deadlineMs).goodPerMinute;
        return <p key={a.width}>×{a.width} · {x === null || y === null ? noValue : (y-x).toFixed(2)}</p>;
      })}
    </>}
  </div>;
}

export function LocalLoadPanel() {
  const t = useInterfaceText();
  const labels = useOutcomes();
  // Keep the exact UTF-8 source beside its parsed receipt for sidecar verification.
  const [files,setFiles] = useState<({source:string} & ReturnType<typeof parseLoadFile>)[]>([]);
  const reports = files.map(f => f.report);
  const mixedModes = conflictingModes(files.flatMap(f=>f.diagnostics?.observations ?? []));
  const [previews,setPreviews] = useState<Partial<Record<number,RetryMode>>>({});
  const [revision,setRevision] = useState(0);
  const [state,setState] = useState<"loading"|"invalid"|"size"|"ready">("ready");
  const [deadline,setDeadline] = useState("");
  const ticket = useRef(0);
  const firstButton = useRef<HTMLButtonElement>(null);
  useEffect(()=>()=>{ticket.current++;},[]);
  const valid = !deadline || (/^[1-9]\d{0,5}$/.test(deadline) && Number(deadline)<=300000);
  const override = deadline && valid ? Number(deadline) : null;
  const busy = state === "loading";
  async function read(file:File,slot:number) {
    const id = ++ticket.current;
    if (file.size > maxLoadBytes || !file.size) { setState("size");return; }
    setState("loading");
    try {
      const source = new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(await file.arrayBuffer());
      const parsed = parseLoadFile(source);
      if (ticket.current !== id) return;
      const next = {source,...parsed};
      setFiles(prev=>slot === 0 ? [next] : [prev[0],next]);
      setPreviews({});
      setDeadline("");
      setRevision(r=>r+1);
      setState("ready");
    } catch {
      if (ticket.current === id) setState("invalid");
    }
  }
  return <div className={styles.group+" "+styles.pane}>
    <p>{t("导入 measure-local-load 的 JSON。仅在本页读取，收起即清空。* vLLM 仅表示选择了兼容协议。",
      "Open measure-local-load JSON in this tab. Closing clears it. * vLLM denotes a selected compatible protocol only.",
      "匯入 measure-local-load 的 JSON。僅在本頁讀取，收合即清空。* vLLM 僅代表選擇了相容協定。",
      "measure-local-load JSON을 이 탭에서만 읽고 닫으면 지웁니다. * vLLM은 호환 프로토콜 선택만 나타냅니다.",
      "measure-local-load の JSON をこのページだけで読み込み、閉じると消去します。* vLLM は互換プロトコルの指定のみです。")}</p>
    <PlanPreview />
    <LoadServiceCheck />
    <JsonProbe labels={labels} />
    <ExtractionProbe />
    <PersonalJsonCheck />
    <LoadPlanHandoff />
    <div className={styles.flex}>
      {[0,1].slice(0,reports.length ? 2 : 1).map(i=>{
        const action = reports[i] ? t("替换","Replace","替換","교체","差し替え") : t("导入","Import","匯入","가져오기","読み込む");
        const label = action + " " + (i === 0 ? "A" : "B");
        return <div key={i}>
          <button type="button" className={css.button} ref={i===0?firstButton:undefined} disabled={busy}
            onClick={e=>(e.currentTarget.nextElementSibling as HTMLInputElement).click()}>{label}</button>
          <input hidden aria-label={label} data-slot={i} type="file" accept=".json,application/json" disabled={busy}
            onChange={e=>{
              const file=e.currentTarget.files?.[0];
              e.currentTarget.value="";
              if(file) void read(file,i);
            }}/>
        </div>;
      })}
      {(!!reports.length || state !== "ready") && <button type="button" className={css.button} data-clear=""
        onClick={()=>{
          ticket.current++;
          setFiles([]);setPreviews({});setRevision(r=>r+1);setDeadline("");setState("ready");
          requestAnimationFrame(()=>firstButton.current?.focus());
        }}>{t("清空","Clear","清空","지우기","消去")}</button>}
    </div>
    {busy && <p role="status">{t("正在校验…","Checking…","正在驗證…","검증 중…","確認中…")}</p>}
    {state === "invalid" && <p role="alert">{t("无法核对格式、时序或计数，请选择未修改的 v1、v2 或 v3 原始报告。",
      "Could not verify format, timing or totals. Choose the original v1, v2 or v3 report.",
      "無法核對格式、時序或計數，請選取未修改的 v1、v2 或 v3 原始報告。",
      "형식, 시간 또는 합계를 확인할 수 없습니다. v1, v2 또는 v3 원본 보고서를 선택하세요.",
      "形式、時間または件数を確認できません。元の v1、v2 または v3 のレポートを選択してください。")}</p>}
    {state === "size" && <p role="alert">{t("请选择非空文件，最大 512 KiB。","Choose a nonempty file up to 512 KiB.","請選擇非空檔案，最大 512 KiB。","비어 있지 않은 512 KiB 이하 파일을 선택하세요.","空でない 512 KiB 以下のファイルを指定してください。")}</p>}
    {!!reports.length && <>
      <div className={styles.box}>
        <label>{t("重算时限（毫秒，留空沿用原值）","Replay deadline in ms (blank for original)","重算時限（毫秒，留空沿用原值）","기한 재계산(ms, 비우면 원래 값)","期限を再計算（ミリ秒、空欄で元の値）")}
          <input data-deadline="" value={deadline} aria-invalid={!valid} inputMode="numeric" maxLength={7}
            onChange={e=>setDeadline(e.target.value)}/>
        </label>
      </div>
      {!valid && <p role="alert">{t("请输入 1–300000 的整数。","Enter an integer from 1 to 300000.","請輸入 1–300000 的整數。","1~300000 정수를 입력하세요.","1～300000 の整数を入力してください。")}</p>}
      <p>{t("时延只统计已完成请求。P95 至少 20 个观测，P99 至少 100 个。重复的四道合成题不能代表业务容量。重算不会重新调用模型。",
        "Latency covers completed requests only. P95 needs 20 observations, P99 needs 100. Four repeated synthetic tasks cannot establish production capacity. Replay sends no requests.",
        "延遲僅統計已完成請求。P95 至少 20 次觀測，P99 至少 100 次。重複四道合成題無法代表業務容量。重算不會呼叫模型。",
        "완료한 요청만 지연 시간에 반영합니다. P95는 20개, P99는 100개가 필요합니다. 합성 문제 4개 반복은 운영 용량을 보장하지 않습니다. 재계산 시 요청을 보내지 않습니다.",
        "遅延は完了した要求のみ。P95 は 20 件、P99 は 100 件以上が必要です。合成問題 4 問の反復では実用上の容量はわかりません。再計算は送信しません。")}</p>
      {valid && mixedModes && <p role="status" data-mixed-modes="">{t(
        "检测到不同思考模式。保留原始结果，暂停并发选档和差值比较。请固定模式后重新测量。",
        "Thinking modes differ. Review individual results or retest in one mode before comparing or choosing a load level.",
        "偵測到不同思考模式。保留原始結果，暫停並行選檔和差值比較。請固定模式後重新測量。",
        "사고 모드가 다릅니다. 개별 결과를 확인하고 모드를 통일한 뒤 재측정하세요.",
        "思考モードが異なるため、並列度の選択と差分比較を停止しました。モードを揃えて再測定してください。")}</p>}
      {valid && !mixedModes && <LoadCapacityPanel key={"capacity-"+revision} reports={reports}/>}
      {valid && !mixedModes && reports.length === 2 && <CompareLoads first={reports[0]} second={reports[1]} override={override}/>}
      {valid && <div className={css.grid}>{reports.map((report,i)=><div key={revision+"-"+i} data-report={i}>
        <strong>{i===0?"A":"B"}</strong>
        <Inspection report={report} onPreview={mode=>setPreviews(current=>({...current,[i]:mode}))} deadline={override ?? (report.schema===localLoadSchema ? report.plan.deadlineMs : null)}/>
        {report.schema === localLoadSchema && <>
          {files[i].diagnostics && <ResponseTrace report={report} diagnostics={files[i].diagnostics} labels={labels}/>}
          <LoadEnvironment source={files[i].source} report={report}/>
          <LoadCountShare report={report}/>
        </>}
      </div>)}</div>}
      {valid && !mixedModes && <LoadPairPanel key={revision} first={reports[0]} second={reports[1]} deadline={override} labels={labels}/>}
    </>}
    <LoadFieldCheck key={"field-"+revision} reports={reports} previews={previews} />
  </div>;
}
