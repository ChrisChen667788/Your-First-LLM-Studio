"use client";

import css from "./FieldReview.module.css";
import { useRef, useState } from "react";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { Feedback, FollowUpResult } from "./follow-up";
import { fieldBreakdown, type FieldPerson } from "./field-review";
import { crosscheckTotals } from "./field-crosscheck";
import { aggregateReceipt, type BatchAudit } from "./return-audit";

type Totals = NonNullable<ReturnType<typeof aggregateReceipt>>;
type Mismatch = Awaited<ReturnType<typeof crosscheckTotals>>;
function Crosscheck({totals}: {totals: Totals}) {
  const ui = useInterfaceText();
  const seq = useRef(0);
  const [result, set] = useState<Mismatch | "pending" | "invalid">();
  const groups = {
    base:ui("首用人数与完成情况","First-use counts","首用人數及進度","첫 사용 인원과 진행","初回人数と進捗"),
    unknown:ui("缺失与排除项","Missing or excluded","缺漏與排除項","누락 및 제외","未回答・除外"),
    eligible:ui("换模与复用方式","Opportunities and reuse","換模與重用方式","교체 기회와 재사용","切替機会と再利用"),
    strict:ui("严格完成数","Verified completions","嚴格完成數","전체 조건 충족","全条件達成数"),
  };
  return <details data-peer-check="">
    <summary>{ui("核对另一份匿名汇总","Check another summary","核對另一份匿名彙總","다른 익명 요약 대조","別の匿名集計と照合")}</summary>
    <div className="mt-2 space-y-2">
      <p className="analysis-note">{ui("请另一位复核者独立检查同一批文件，只交换匿名汇总。数目一致不代表逐人一致。",
        "Review the same files independently. Exchange totals only. Matching totals do not prove individual agreement.",
        "請另一位複核者獨立檢查同一批檔案，僅交換匿名彙總。總數相同不代表逐人相符。",
        "같은 파일을 각자 검토하고 익명 합계만 교환하세요. 합계가 같아도 개인별 판단은 다를 수 있습니다.",
        "同じファイルを各自で確認し、匿名集計だけを交換してください。合計の一致は個別判断の一致を保証しません。")}</p>
      <LocalFilePicker label={ui("选择复核者的汇总","Select reviewer totals","選擇複核者的彙總","검토자 요약 선택","確認者の集計を選択")}
        onFiles={async files=>{
          const token = ++seq.current;
          set("pending");
          try {
            if (files.length !== 1) throw Error();
            const next = await crosscheckTotals(totals,files[0]);
            if (token === seq.current) set(next);
          } catch { if (token === seq.current) set("invalid"); }
        }}/>
      <p aria-live="polite" aria-busy={result === "pending"}>
        {result==="invalid" ? ui("无法核对。请选择 8 KiB 以内、计数与比例相符的 v2 匿名汇总。","Use a consistent v2 totals file up to 8 KiB.","請選擇 8 KiB 以內、數據相符的 v2 匿名彙總。","수치가 일치하는 8 KiB 이하의 v2 익명 요약을 선택하세요.","8 KiB 以内の整合する v2 匿名集計を選んでください。")
          : Array.isArray(result) ? result.length
            ? ui("请复核","Recheck","請複核","재확인","要確認")+" · "+result.map(k=>groups[k]).join(" · ")
            : ui("汇总数目一致","Totals match","彙總數目相符","합계 일치","合計が一致") : null}
      </p>
    </div>
  </details>;
}

type Props = {
  audit: BatchAudit;
  checked: readonly number[];
  confirmed: boolean;
  labels: Record<FollowUpResult,string>;
  feedback: Record<Feedback,string>;
  focusFile: (index:number)=>void;
};
export function FieldReview({audit, checked, confirmed, labels, feedback, focusFile}: Props) {
  const ui = useInterfaceText();
  const [filter, select] = useState("all");
  const people = audit.people;
  const totals = confirmed ? aggregateReceipt(audit,true) : null;
  const {buckets, sensitivity, reasons} = fieldBreakdown(people);
  const stages:Record<FieldPerson["stage"],string> = {
    unaided:ui("独立且无受阻","Unaided, no blocker","獨立且無受阻","도움과 막힘 없음","補助・問題なし"),
    helped:ui("曾请求帮助","Asked for help","曾請求協助","도움 요청","補助を依頼"),
    blocked:ui("受阻后自行完成","Completed after a blocker","受阻後自行完成","막힌 뒤 스스로 완료","問題を自力で解決"),
    unfinished:ui("首比未完成","First comparison incomplete","首比未完成","첫 비교 미완료","初回比較未完了"),
  };
  const states:Record<FieldPerson["status"],string> = {
    ...labels, unfinished:stages.unfinished,
    pending:ui("待复访","Awaiting reply","待回訪","답변 대기","回答待ち"),
    origin:ui("有两次记录，待确认是否主动","Ask who initiated the return","已有兩次記錄，待確認是否主動","재방문 계기 미확인","再利用のきっかけを確認"),
    noProof:ui("自述主动，未附运行记录","Voluntary, no run receipt","自述主動，未附執行記錄","자발적 재사용, 증빙 없음","自主的・実行記録なし"),
    legacy:ui("旧版凭据无覆盖记录","Legacy receipt without coverage","舊版憑據缺乏覆蓋記錄","이전 증빙에 범위 없음","旧形式で範囲不明"),
    missing:ui("待补旧错","Retests missing","待補舊錯","오답 재검사 누락","誤答の再検証漏れ"),
    decision:ui("决定未关联","No linked decision","決定未關聯","결정 미연결","判断未連携"),
    complete:ui("满足严格完成条件","Meets completion criteria","符合嚴格完成條件","전체 조건 충족","全条件を達成"),
  };
  const filters = {
    all:ui("全部首用","All first trials","全部首用","첫 사용 전체","初回すべて"),
    waiting:ui("待逐份核实","To verify","待逐份核實","확인 대기","未確認"),
    unknown:ui("复访信息不全","Awaiting details","回訪資料不全","재방문 정보 누락","再訪情報不足"),
    proof:ui("主动复用但凭据不全","Self-report gaps","主動重用但憑據不全","자발적 재사용 증빙 부족","自主的・記録不足"),
    impact:ui("旧错影响待核","Impact to verify","舊錯影響待核","오답 영향 미확인","誤答の影響を確認"),
    excluded:ui("不计入换模机会","Excluded","不計入換模機會","교체 기회에서 제외","切替機会の対象外"),
  };
  const matches = people.filter(p => {
    switch (filter) {
      case "waiting": return !!p.replyFile && !checked.includes(p.replyFile);
      case "unknown": return p.unresolved;
      case "proof": return p.eligible && p.result === "self" && p.status !== "complete";
      case "impact": return p.checkImpact;
      case "excluded": return !p.eligible;
      default: return true;
    }
  });
  const percent = (ratio:number) => (ratio*100).toFixed(1)+"%";
  return <div className={css.root+" analysis-pane min-w-0 space-y-2"} data-field-review="">
    <details>
      <summary>{ui("按参与者追溯","Review by participant","按參與者追溯","참여자별 검토","参加者別に確認")} · {people.length}</summary>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select className="analysis-action max-w-full" value={filter} onChange={e => select(e.target.value)}
          aria-label={ui("筛选复核事项","Review filter","篩選複核事項","검토 필터","確認項目を絞り込む")}>
          {Object.entries(filters).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        <span aria-live="polite">{matches.length} / {people.length}</span>
      </div>
      {filter === "proof" && <p className="analysis-note mt-2">
        {ui("仅列自述主动复用但未满足严格完成条件的人。","Only voluntary returns without full completion evidence.","僅列自述主動重用但未滿足嚴格完成條件者。","자발적 재사용 중 완료 증빙이 부족한 경우만 표시합니다.","自主的再利用の申告があり、完了条件を満たさない場合のみ表示します。")}
      </p>}
      <p className="analysis-note my-2">{ui("同一行的文件使用同一匿名编号，重复文件已忽略。点击序号可前往核实。","Files on each row share an anonymous ID. Duplicates omitted. Select a file number to verify.","同列檔案共用匿名編號，已忽略重複檔案。點選序號前往核實。","같은 줄은 동일한 익명 ID입니다. 중복은 제외됩니다. 번호를 눌러 확인하세요.","各行は同じ匿名 ID のファイルです。重複を除いています。番号から確認に進めます。")}</p>
      {!matches.length && <p className="analysis-note">
        {ui("没有符合条件的记录","No matching entries","沒有符合條件的記錄","해당하는 기록 없음","該当する記録はありません")}
      </p>}
      <ol className="max-h-64 overflow-auto px-1" tabIndex={matches.length>5 ? 0 : undefined}>
        {matches.map(p=><li key={p.files[0]} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="break-words">{p.files.map(i=>"#"+i).join(" · ")} · {states[p.status]}{p.status==="missing" && " · "+p.missing}</span>
          {p.replyFile && <button type="button" className="analysis-action" onClick={()=>focusFile(p.replyFile!)}>
            {checked.includes(p.replyFile) ? ui("已核实","Verified","已核實","확인됨","確認済み") : ui("去核实","Verify","前往核實","확인","確認")} #{p.replyFile}
          </button>}
        </li>)}
      </ol>
    </details>
    <details>
      <summary>{ui("首用经历与下一次选择","First use and later switches","首用歷程與再次選擇","첫 사용과 다음 선택","初回体験と次の選択")}</summary>
      <dl className={css.tiles}>
        {buckets.map(b => <div key={b.stage}>
          <dt className="font-medium">{stages[b.stage]} · {b.total}</dt>
          <dd className="text-xs leading-5">
            {ui("找到原答","Found answers","找到原答","원문 확인","元の回答を確認")} {b.found} · {ui("能说明依据","Explained","能說明依據","근거 설명","根拠を説明")} {b.explained}
            {b.stage !== "unfinished" && <> · {filters.unknown} {b.unresolved} · {ui("报告换模机会","Reported opportunities","自報換模機會","보고된 교체 기회","申告された機会")} {b.eligible}
              {totals && <> · {labels.self} {b.self} · {states.complete} {b.strict}</>}</>}
          </dd>
        </div>)}
      </dl>
      <p className="analysis-note">{ui("初测未完成单列。完成者中，求助与受阻同时出现时归入求助。各组只展示人数，未提供因果证据。",
        "Unfinished trials are separate. Help takes precedence over blockers. Counts cannot establish causality.",
        "初測未完成單列。求助與受阻同時出現時列為求助。人數無法證明因果。",
        "미완료는 따로 집계하며 도움 요청과 막힘이 겹치면 도움으로 분류합니다. 인과관계는 알 수 없습니다.",
        "未完了は別集計し、補助と問題が重なる場合は補助を優先します。人数から因果関係は判断できません。")}</p>
      {totals && sensitivity && <div data-missing-range="" className={css.sensitivity}>
        <strong>{ui("未回复的影响","Missing replies","未回覆的影響","미응답 영향","未回答の影響")} · {percent(sensitivity.low)}–{percent(sensitivity.high)}</strong>
        <p className="analysis-note">{ui("假设复访信息不全的首比完成者均有机会，分别按无人或全部主动复用估算。仅作边界分析。",
          "Assume all unresolved users who completed a first comparison had a chance to switch. Bounds use none or all returning voluntarily.",
          "假設回訪資料不全的初次比較完成者都有機會，分別以無人或全部主動重用估算。僅供界線分析。",
          "첫 비교 후 결과가 불명인 모두에게 교체 기회가 있었다고 가정합니다. 자발적 재사용이 없거나 전원인 경우의 범위입니다.",
          "初回比較を完了し結果が不明な全員に機会があったと仮定。自主的再利用がゼロまたは全員の場合の範囲です。")}
          {" "}{filters.unknown} {sensitivity.unknown} · {ui("假设总数","Hypothetical total","假設總數","가정한 합계","仮の合計")} {sensitivity.total}</p>
        {sensitivity.flips && <p>{ui("缺失回答可能改变是否达到一半的判断。","Missing replies could change whether half returned.","缺漏可能改變是否達到一半的判斷。","미응답에 따라 절반 도달 여부가 바뀔 수 있습니다.","未回答によって半数に達したかの判断が変わり得ます。")}</p>}
      </div>}
    </details>
    {reasons.length > 0 && <details>
      <summary>{ui("按复用方式查看原因","Reasons by return type","按重用方式查看原因","재사용 방식별 이유","再利用方法別の理由")}</summary>
      <dl className={css.tiles}>
        {reasons.map(r=><div key={r.result}>
          <dt className="font-medium">{labels[r.result]} · {r.total}</dt>
          <dd className="text-xs leading-5">{r.counts.map(([key,n]) => feedback[key]+" "+n).join(" · ")}
            {r.missing > 0 && <p>{ui("未选填原因或影响","No optional feedback","未選填原因或影響","추가 의견 없음","理由・影響の記入なし")} {r.missing}</p>}
            {r.unverified > 0 && <p>{filters.impact} {r.unverified} · {ui("没有对应的已覆盖旧错凭据。","No receipt for a covered failure.","沒有對應的已涵蓋舊錯憑據。","재검사한 오답 증빙이 없습니다.","再検証済みの誤答記録がありません。")}</p>}
          </dd>
        </div>)}
      </dl>
    </details>}
    {totals && <Crosscheck totals={totals}/>}
  </div>;
}
