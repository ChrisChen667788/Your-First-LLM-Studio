"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { type LocalLoad, type LoadOutcome, type LoadRow, localLoadSchema } from "./local-load";
import {
  checkLoadPairs, clocks, loadClocks, makeReviewCard, maxReviewBytes, readReviewCard, taskRevision,
  type PairClock, type PairKind, type PublicId,
} from "./load-pairs";
import styles from "./DeviceInsight.module.css";
import css from "./LoadPairPanel.module.css";

type Props = { first:LocalLoad; second?:LocalLoad; deadline:number|null; labels:Record<LoadOutcome,string> };
type Check = ReturnType<typeof checkLoadPairs>;
const numbers = (list: number[]) => list.map(n=>"#"+n).join(" · ") || "—";

export function LoadPairPanel(props:Props) {
  const t = useInterfaceText();
  const [open, setOpen] = useState(false);
  return <details className={styles.pane+" "+styles.row+" "+css.panel} data-load-pairs=""
    onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{props.second ?
      t("跨报告同题核对","Match tasks across reports","跨報告同題核對","보고서 간 동일 문항 대조","レポート間で同じ問題を照合") :
      t("持续错题与复查卡","Recurring errors and review card","持續錯題與複查卡","반복 오류와 검토 카드","繰り返す誤りと確認カード")}</summary>
    {open && <SelectLevel {...props}/>}
  </details>;
}

function SelectLevel(props:Props) {
  const t = useInterfaceText();
  const {first,second} = props;
  const widths = [...new Set([...first.plan.widths,...(second?.plan.widths ?? [])])].sort((a,b)=>a-b);
  const [width,setWidth] = useState(first.plan.widths[0]);
  if (first.schema!==localLoadSchema || (second && second.schema!==localLoadSchema)) {
    return <p>{t("v1 未记录题组修订，请使用 v2。","v1 has no task revision. Choose v2.","v1 未記錄題組修訂，請用 v2。","v1에는 문항 버전이 없습니다. v2를 선택하세요.","v1 は問題の版が不明です。v2 を選んでください。")}</p>;
  }
  return <>
    <p>{second ? t("同一档位按题号和轮次对齐 A、B。与单份报告的首轮复跑分开统计。",
      "Match A and B by level, task and round. Within-report repeats are counted separately.",
      "同一層級按題號與輪次對齊 A、B。單份報告的首輪複測另計。",
      "같은 단계의 A와 B를 문항과 회차로 대조합니다. 한 보고서 안의 반복은 따로 셉니다.",
      "同じ並列数の A と B を問題と回ごとに照合します。各レポート内の再実行とは別集計です。") :
      t("检查同一档位各轮的正误。再导入 B 可按相同轮次核对等待时间。",
        "Check results by round at this level. Import B to compare waits in matching rounds.",
        "檢查同一層級各輪正誤。再匯入 B 可按相同輪次核對等待時間。",
        "단계별 정오를 확인합니다. B를 가져오면 같은 회차의 대기 시간을 대조합니다.",
        "並列数ごとに各回の正誤を確認します。B を読み込むと同じ回の待ち時間を比較できます。")}</p>
    <div className={styles.box}>
      <label>{t("复查并发档位","Level to review","複查並行層級","검토할 동시 요청 수","確認する並列数")}
        <select data-pair-level="" value={width} onChange={e=>setWidth(Number(e.target.value))}>
          {widths.map(n=><option key={n} value={n}>×{n}</option>)}
        </select>
      </label>
    </div>
    <Level key={width} {...props} width={width}/>
  </>;
}

function Level({first, second, width, deadline, labels}:Props & {width:number}) {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const check = useMemo(()=>checkLoadPairs(first,second,width,deadline),[first,second,width,deadline]);
  const [filter,setFilter] = useState("all");
  const [watch,setWatch] = useState<PublicId[]>([]);
  const [problem,setProblem] = useState<"invalid"|"revision"|null>(null);
  const [reading,setReading] = useState(false);
  const ticket = useRef(0);
  useEffect(()=>()=>{ticket.current++;},[]);
  const card = makeReviewCard(check, first.plan.workload);
  const kinds: Record<PairKind,string> = {
    both:t("两次均正确","Both correct","兩次均正確","두 번 모두 정답","両方正解"),
    same:t("同类错误","Same error type","同類錯誤","같은 오류 유형","同じ種類の誤り"),
    changed:t("两次均错，错因改变","Both incorrect, different errors","兩次均錯，錯因改變","서로 다른 오답 유형","両方不正解、種類が変化"),
    fixed:t("由错转对","Corrected","由錯轉對","정답으로 변경","正解に改善"),
    lost:t("新增错误","New errors","新增錯誤","새 오류","新たな誤り"),
  };
  const times: Record<PairClock,string> = {
    first:t("首段输出","First output","首段輸出","첫 출력","最初の出力"),
    visible:t("首个可见字","First visible text","首個可見字","첫 표시 문자","最初の表示文字"),
    tail:t("首字后等待","After first visible text","首字後等待","첫 표시 후 대기","表示開始後の待ち時間"),
    end:t("端到端","End to end","端到端","전체 대기","全体"),
  };
  const pending = t("已判分 / 计划","Scored / planned","已評分 / 計畫","채점 / 계획","採点済み / 予定");
  const errors = ["value","format","truncated"] as const;
  const cardLabel = t("复查卡题号","Review card tasks","複查卡題號","검토 카드 문항","確認カードの問題");
  const late = t("按时转迟到","Now late","準時轉逾時","지연으로 변경","期限超過に変化");
  const early = t("迟到转按时","Now on time","逾時轉準時","기한 내로 개선","期限内に改善");
  const slower = t("等待变长","Longer wait","等待變長","대기 증가","待ち時間が増加");
  const sides = check.right ? [check.left,check.right] : [check.left];
  const matched = (r:Check["rows"][number]) =>
    filter==="all" || r.kind===filter ||
    (filter==="watch" && watch.includes(r.task)) ||
    (filter==="persistent" && check.persistent.includes(r.task)) ||
    (filter==="late" && r.newLate) || (filter==="early" && r.newTimely) ||
    clocks.some(key=>filter===key && (r.delta(key) ?? 0)>0) ||
    (filter===r.a.outcome || filter===r.b.outcome);
  const rows = check.rows.filter(matched);
  const single = check.left.sent.filter(r=>filter==="all" || filter===r.outcome ||
    (filter==="watch" && watch.some(id=>id===r.index%4+1)) ||
    (filter==="persistent" && check.persistent.some(id=>id===r.index%4+1)));
  const traces = second ? rows : single.map(a=>({a,b:undefined,kind:undefined,task:1+a.index%4,round:1+Math.floor(a.index/4)}));
  const list = (n:number|null) => n===null ? "—" : n.toLocaleString(locale);

  function reset() {
    ticket.current++;
    setReading(false);
    setWatch([]);
    setProblem(null);
    setFilter("all");
  }
  async function read(file:File) {
    reset();
    const current = ticket.current;
    if (!file.size || file.size>maxReviewBytes) { setProblem("invalid"); return; }
    setReading(true);
    try {
      const buffer = await file.arrayBuffer();
      if (ticket.current!==current) return;
      const tasks = readReviewCard(new TextDecoder("utf-8",{fatal:true}).decode(buffer), first.plan.workload);
      setWatch(tasks);
      setFilter("watch");
    } catch (e) {
      if (ticket.current===current) setProblem(e instanceof Error && e.message==="revision" ? "revision" : "invalid");
    } finally {
      if (ticket.current===current) setReading(false);
    }
  }
  function save() {
    if (!card) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(card,null,2)],{type:"application/json"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = "public-task-review.json";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const line = (name:string,r:LoadRow) => {
    const c = loadClocks(r);
    return <div className={css.line}>
      <b>{name} #{r.index+1} · {labels[r.outcome]}</b>
      <span>{clocks.map(k=>times[k]+" "+list(c[k])).join(" · ")} ms</span>
    </div>;
  };

  return <div className={css.body}>
    <div className={css.levels}>
      {sides.map((side,i)=>!side.scheduled ?
      <div className={css.side} key={i} data-level-unplanned={i ? "B" : "A"}>
        <strong>{i ? "B" : "A"} · {t("未计划此档","Level not scheduled","未規劃此層級","계획에 없는 단계","計画にない並列数")}</strong>
      </div> : <div className={css.side} key={i}>
        <strong>{i ? "B" : "A"} · {pending} {side.scored.length} / {side.planned}</strong>
        <p>{t("失败 / 未发送","Failed / unsent","失敗 / 未傳送","실패 / 미전송","失敗 / 未送信")} {side.failures} / {side.unsent}</p>
        <p>{errors.map(k=>labels[k]+" "+side.classified(k)).join(" · ")}</p>
        <p>{labels.empty} {side.empty} · {t("缺测（首段 / 首字）","Missing clocks (first / visible)","缺測（首段 / 首字）","시간 누락(첫 출력 / 표시)","計測なし（初回出力 / 表示）")} {side.firstMissing} / {side.visibleMissing}</p>
        <p data-flips="">{t("各题正误反转次数","Correctness flips by task","各題正誤反轉次數","문항별 정오 반전 수","問題ごとの正誤反転数")} · {side.byTask.map(v=>"#"+v.task+" ×"+v.flips).join(" · ")}</p>
      </div>)}
    </div>
    <details className={styles.row}>
      <summary>{t("公开题判分规则","Public task scoring","公開題評分規則","공개 문항 채점 기준","公開問題の採点規則")}</summary>
      <p>{first.plan.workload==="json" ?
        t("仅接受一个 JSON 对象，只有 total 一个键，值为正确的十进制整数。拒绝重复键、引号数字、小数和附加说明。",
          "One JSON object, only the key total and the exact integer sum. No duplicate keys, quoted numbers, decimals or commentary.",
          "只接受單一 JSON 物件，僅含 total 鍵，值為正確的十進位整數。拒絕重複鍵、引號數字、小數和說明。",
          "JSON 객체 하나에 total 키만 허용합니다. 정확한 정수 합이어야 하며 중복 키, 문자열 숫자, 소수, 설명은 제외합니다.",
          "JSON オブジェクトは1つ、キーは total のみで正しい整数の和を指定します。重複キー、引用符付きの数、少数、説明は認めません。") :
        t("去除首尾空白后，仅接受正确的十进制整数。小数、前导零或解释均不通过。",
          "After trimming whitespace, only the exact integer sum passes. No decimals, leading zeros or explanations.",
          "去除首尾空白後，僅接受正確的十進位整數。小數、前導零或說明均不通過。",
          "양끝 공백을 제외하고 정수 합만 허용합니다. 소수, 앞자리 0, 설명은 제외합니다.",
          "前後の空白を除き、正しい整数の和だけを認めます。小数、先頭のゼロ、説明は不可です。")}</p>
      <p>{t("达到生成上限单列为截断。失败和未发送不计错。报告没有原文，同类错误不表示答复相同。",
        "Reaching the output limit counts as truncation. Failures and unsent requests are separate. Error labels cannot identify identical answers.",
        "達到生成上限列為截斷。失敗和未傳送不計錯。相同錯誤類別無法證明回答一致。",
        "출력 한도는 잘림으로 구분합니다. 실패와 미전송은 오답에서 제외합니다. 오류 유형만으로 같은 답인지 알 수 없습니다.",
        "出力上限は打ち切りとして区別します。失敗と未送信は誤答に含めません。誤りの種類が同じでも回答が同じとは限りません。")}</p>
    </details>
    {!check.ready && <p role="status" data-level-blocked="">{check.unplanned ?
      t("只有一份报告计划了此档。请使用档位计划相同的报告进行比较。",
        "Only one report scheduled this level. Compare reports with matching load plans.",
        "只有一份報告規劃了此層級。請使用層級計畫相同的報告比較。",
        "한 보고서에만 이 단계가 있습니다. 부하 계획이 같은 보고서를 비교하세요.",
        "この並列数は片方のレポートにしかありません。負荷計画が同じレポートで比較してください。") :
      check.reasons.includes("partial") ?
      t("所选档位未完整结束。保留观察计数，不能配对或生成复查卡。",
        "The selected level did not finish. Counts only. No pairing or review card.",
        "所選層級未完成。保留觀察計數，無法配對或產生複查卡。",
        "해당 단계가 끝나지 않았습니다. 관측 수만 표시하며 대조와 카드 생성은 불가합니다.",
        "選択した並列数で未完了です。観測件数のみで、照合やカード作成はできません。") :
      t("两份观测重复，或环境、计划及并发条件无法核实。仅并列显示。",
        "Duplicate observations or unverified environment, plan or concurrency. Side by side only.",
        "兩份觀察重複，或環境、計畫及並行條件無法核實。僅並列顯示。",
        "중복 관측이거나 환경, 계획 또는 동시 요청 조건을 확인할 수 없어 나란히 표시합니다.",
        "観測が重複しているか、環境・計画・並列数を確認できないため並べて表示します。")}</p>}
    {check.paired && <>
      <dl className={styles.box} data-change-counts="">
        {(Object.keys(kinds) as PairKind[]).map(k=><div key={k}><dt>{kinds[k]}</dt><dd data-result={k}>{check.counts(k)}</dd></div>)}
      </dl>
      <p>{t("轮次间既有修复也有新增错误的题","Tasks with both corrections and regressions","輪次間既修復又新增錯誤的題","회차별 개선과 악화가 모두 나타난 문항","改善と悪化の両方があった問題")} · {numbers(check.reversals)}</p>
      <strong>{t("两次均正确时的等待变化","Wait changes for correct pairs","兩次均正確時的等待變化","양쪽 모두 정답인 쌍의 대기 변화","両方正解時の待ち時間の変化")}</strong>
      <p>{t("B − A 中位数，正数表示更慢。首段可能含思考内容。首字后等待从首个可见字符算到请求结束。",
        "Median B − A. Positive means slower. First output may include reasoning. The remaining wait runs from visible text to completion.",
        "B − A 中位數，正數表示較慢。首段可能含思考內容。首字後等待從首個可見字元算到請求結束。",
        "B − A 중앙값입니다. 양수는 느려졌다는 뜻입니다. 첫 출력에는 추론이 포함될 수 있습니다. 표시 후 대기는 처음 보인 문자부터 완료까지입니다.",
        "B − A の中央値です。正なら遅く、最初の出力には推論も含まれます。表示後は最初の文字から完了までを計ります。")}</p>
      <dl className={styles.box}>
        {clocks.map(k=>{
          const m=check.clockStats(k);
          return <div key={k}><dt>{times[k]} · n={m.n}</dt><dd data-time={k}>{m.median===null ? "—" : m.median.toLocaleString(locale,{signDisplay:"exceptZero"})+" ms"}</dd></div>;
        })}
      </dl>
      <p role="status" data-pair-deadline="">{t("端到端时限","End-to-end limit","端到端時限","전체 시간 한도","全体の制限時間")} {list(check.limit)} ms · A {check.timelyA}/{check.counts("both")} · B {check.timelyB}/{check.counts("both")} · {late} {check.newLate} · {early} {check.newTimely}</p>
    </>}
    {check.ready && <div className={css.side}>
      <strong>{t("持续错题","Recurring errors","持續錯題","반복 오류","繰り返す誤り")} · {numbers(check.persistent)}</strong>
      <p>{t("同题至少两次且每次都错才入卡。卡片只含版本和公开题号，导入后仅筛选当前结果，不修改报告。",
        "Only tasks answered incorrectly every time, at least twice. Cards contain only versions and public task numbers. Import filters this view without changing the reports.",
        "同題至少兩次且每次皆錯才入卡。卡片只含版本與公開題號，匯入僅篩選本頁，不修改報告。",
        "같은 문항에 두 번 이상 모두 틀린 경우만 저장합니다. 카드에는 버전과 공개 문항 번호만 들어갑니다. 가져오면 표시만 필터링합니다.",
        "2回以上試してすべて誤答の問題だけを登録します。版と公開問題番号のみを保存し、読み込みは表示だけを絞り込みます。")}</p>
      <p className={css.revision}>{taskRevision(first.plan.workload)}</p>
      <div className={styles.flex}>
        <button type="button" className={css.button} disabled={!card} data-review-save="" onClick={save}>
          {t("下载复查卡","Save review card","下載複查卡","검토 카드 저장","確認カードを保存")}
        </button>
        <button type="button" className={css.button} data-review-open=""
          onClick={e=>(e.currentTarget.nextElementSibling as HTMLInputElement).click()}>
          {t("导入复查卡","Open review card","匯入複查卡","검토 카드 열기","確認カードを開く")}
        </button>
        <input type="file" hidden accept="application/json,.json" data-review-file="" aria-label={cardLabel}
          onChange={e=>{const file=e.currentTarget.files?.[0]; e.currentTarget.value=""; if (file) void read(file);}}/>
        {(reading || problem || !!watch.length) && <button type="button" data-review-clear="" className={css.button}
          onClick={e=>{e.currentTarget.parentElement?.querySelector<HTMLButtonElement>("[data-review-open]")?.focus();reset();}}>
          {t("移除复查卡","Remove card","移除複查卡","카드 제거","カードを外す")}
        </button>}
      </div>
      {reading && <p role="status">{t("正在核对…","Checking…","正在核對…","확인 중…","確認中…")}</p>}
      {problem && <p role="alert" data-review-error={problem}>{problem==="revision" ?
        t("题型或题目修订不一致，请选择同版卡片。","Task type or revision differs. Choose a matching card.","題型或題目修訂不一致，請選同版卡片。","문항 유형이나 버전이 다릅니다. 같은 카드를 선택하세요.","問題の種類か版が異なります。同じ版を選んでください。") :
        t("请选择有效的复查卡，最大 1 KiB。","Choose a valid review card up to 1 KiB.","請選有效複查卡，最大 1 KiB。","1 KiB 이하의 유효한 카드를 선택하세요.","1 KiB 以内の有効な確認カードを選んでください。")}</p>}
      {!!watch.length && <p role="status" data-review-active="">{cardLabel} · {numbers(watch)}</p>}
    </div>}
    {(!second || check.paired) && <>
      <div className={styles.box}>
        <label>{t("定位请求","Find requests","定位請求","요청 찾기","リクエストを探す")}
          <select value={filter} data-trace-filter="" onChange={e=>setFilter(e.target.value)}>
            <option value="all">{t("全部","All","全部","전체","すべて")}</option>
            {watch.length>0 && <option value="watch">{cardLabel}</option>}
            {card && <option value="persistent">{t("持续错题","Recurring errors","持續錯題","반복 오류","繰り返す誤り")}</option>}
            {errors.map(k=><option key={k} value={k}>{labels[k]}</option>)}
            {check.paired && <>
              {(Object.keys(kinds) as PairKind[]).map(k=><option key={k} value={k}>{kinds[k]}</option>)}
              <option value="late">{late}</option>
              <option value="early">{early}</option>
              {clocks.map(k=><option key={k} value={k}>{slower} · {times[k]}</option>)}
            </>}
          </select>
        </label>
      </div>
      <p role="status" data-trace-count="">{t("匹配明细","Matching rows","符合明細","일치 항목","該当する明細")} · {traces.length}</p>
      {!!traces.length && <ol tabIndex={0} className={css.traces} data-pair-traces="">
        {traces.map(r=><li key={r.a.index}>
          <strong>{t("题号","Task","題號","문항","問題")} {r.task} · {t("轮次","Round","輪次","회차","回")} {r.round}{r.kind && " · "+kinds[r.kind]}</strong>
          {line("A",r.a)}
          {r.b && line("B",r.b)}
        </li>)}
      </ol>}
    </>}
  </div>;
}
