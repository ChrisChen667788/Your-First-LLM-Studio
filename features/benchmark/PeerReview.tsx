"use client";
import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { UpgradeChoice, UpgradePair } from "./upgrade-report";
import { canonicalChoice, peerAgreement, peerGroups, type PeerGroup, type DisplayChoice } from "./peer-review";

type Phase = "first" | "handoff" | "second" | "result";
type Session = {
  group: PeerGroup;
  first: UpgradeChoice[];
  second: UpgradeChoice[];
  reversed: boolean[];
  phase: Phase;
};

function displayOrder(n: number) {
  const sides = new Uint8Array(n);
  for (let offset=0;offset<n;offset+=65536) crypto.getRandomValues(sides.subarray(offset,offset+65536));
  return Array.from(sides, b=>!!(b & 1));
}

function save(value: NonNullable<ReturnType<typeof peerAgreement>>["summary"]) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value,null,2)], {type:"application/json"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "paired-review-counts.json";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function PeerReview({ pairs, locale, rubric, guide }: {
  pairs: UpgradePair[];
  locale: AppLocale;
  rubric: (group: PeerGroup) => string;
  guide: (group: PeerGroup) => string;
}) {
  const t = interfaceText(locale);
  const groups = useMemo(()=>peerGroups(pairs),[pairs]);
  const [selected,pick] = useState(0);
  const [session,set] = useState<Session>();
  const [confirm,ask] = useState(false);
  const [choice,choose] = useState<DisplayChoice>();
  const [attest,sign] = useState(false);
  const root = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const title = useId();
  const group = groups[selected] ?? groups[0];
  const active = session?.phase === "first" || session?.phase === "second" ? session.phase : null;
  const index = session && active ? session[active].length : 0;
  const pair = session?.group.items[index]?.pair;
  const reversed = !!session?.reversed[index];
  const result = session?.phase === "result" ? peerAgreement(session.group,session.first,session.second) : null;
  const stats = result?.summary;

  function reset() {
    root.current?.close();
    set(undefined);
    ask(false);
    choose(undefined);
    sign(false);
  }
  // Changing runs remounts this panel. Changes to assignments or answers within
  // a run also invalidate it. The original model vote is never read or written.
  useEffect(()=>{
    if (!session) return;
    if (session.group !== group) {
      const a = session.group, b = group;
      if (!b || a.ineligible !== b.ineligible || a.duplicateSources !== b.duplicateSources ||
          a.items.length !== b.items.length || a.items.some(({pair:p,number},i)=>{
            const q = b.items[i].pair;
            return p.id!==q.id || p.sourceGroupId!==q.sourceGroupId || p.prompt!==q.prompt ||
              number!==b.items[i].number || p.holdout!==q.holdout || JSON.stringify(p.language)!==JSON.stringify(q.language) ||
              p.baseline?.outputText!==q.baseline?.outputText || p.candidate?.outputText!==q.candidate?.outputText;
          })) {
        reset();
        return;
      }
    }
    if (root.current && !root.current.open) root.current.showModal();
    heading.current?.focus();
    if (root.current) root.current.scrollTop = 0;
  }, [session, group, confirm]);

  if (!group) return null;
  const name = t("双人盲评","Two-person blind review","雙人盲評","2인 익명 평가","2人で匿名評価");
  const cancel = t("结束并清空","End and clear","結束並清空","종료하고 지우기","終了して消去");
  const label = (g: PeerGroup) => [
    g.meta.input+" → "+g.meta.answer,
    rubric(g),
    g.meta.locale,
    g.meta.format==="regional" ? t("地区格式","Regional format","地區格式","지역 형식","地域書式") : g.meta.format==="iso" ? "ISO" : "",
    g.holdout ? t("留出","Holdout","留出","검증","検証") : t("开发","Development","開發","개발","開発"),
  ].filter(Boolean).join(" · ");
  const answers: Record<DisplayChoice,string> = {
    a: t("A 更好","Prefer A","A 較好","A 선호","A が良い"),
    b: t("B 更好","Prefer B","B 較好","B 선호","B が良い"),
    tie: t("两者相当","Tie","兩者相當","동등","同等"),
    "both-bad": t("都不合格","Both fail","都不合格","모두 미달","両方不合格"),
    skip: t("无法核实","Cannot verify","無法核實","확인 불가","確認できない"),
  };
  function submit() {
    if (!session || !active || !choice) return;
    const votes = [...session[active], canonicalChoice(choice,reversed)];
    const phase = votes.length < session.group.items.length ? active : active==="first" ? "handoff" : "result";
    set({...session,[active]:votes, phase});
    choose(undefined);
    sign(false);
  }
  const action="rounded-lg border border-current/30 px-3 py-2 text-sm disabled:opacity-50";
  return <details className="analysis-pane space-y-3" data-peer-review>
    <summary className="analysis-title cursor-pointer">{name}</summary>
    <p className="analysis-note">{t(
      "两人依次使用这台设备，先交卷再交接。每个来源只看第一组可用回答，排除已见材料和跨组重合。仅在本页核对，不改原评。",
      "Take turns on this device. Use the first eligible pair per source, excluding seen and overlapping material. This page never changes saved reviews.",
      "兩人依次使用這台裝置，先交卷再交接。每個來源只看第一組可用回答，排除已見材料和跨組重合。只在本頁核對，不改原評。",
      "두 사람이 같은 기기를 번갈아 사용합니다. 기존 자료와 중복 자료를 제외하고 출처당 첫 유효 응답 쌍만 사용합니다. 기존 평가는 변경되지 않습니다.",
      "この端末を交代で使います。既出や重複の資料を除き、各出典で最初に有効な回答ペアを採用します。保存した評価は変更しません。")}</p>
    <div className="audit-tools">
      <label>{t("选择评审组","Review group","選擇評審組","평가 그룹","評価グループ")}
        <select disabled={!!session} value={groups.indexOf(group)} onChange={e=>pick(Number(e.target.value))}>
          {groups.map((g,i)=><option key={i} value={i}>{label(g)} · {g.items.length}</option>)}
        </select>
      </label>
      <button type="button" className={action} data-peer-start disabled={!group.items.length || !!session}
        onClick={()=>set({group,first:[],second:[],phase:"first",reversed:displayOrder(group.items.length)})}>
        {t("开始双人盲评","Start paired review","開始雙人盲評","2인 평가 시작","2人で評価を開始")}
      </button>
    </div>
    <p className="analysis-note">{t("来源","Sources","來源","출처","出典")} {group.items.length} ·{" "}
      {t("同源跳过","Repeated sources omitted","同源略過","동일 출처 제외","同じ出典を除外")} {group.duplicateSources} ·{" "}
      {t("不符合条件","Ineligible","不符合條件","대상 아님","対象外")} {group.ineligible}</p>
    <dialog ref={root} aria-labelledby={title} data-peer-dialog
      className="m-auto max-h-[90dvh] w-[min(46rem,94vw)] min-w-0 space-y-3 overflow-auto rounded-xl border p-4 shadow-xl backdrop:bg-slate-950"
      style={{background:"var(--paper)",color:"var(--ink)",borderColor:"var(--hairline)",overflowWrap:"anywhere"}}
      onCancel={e=>{e.preventDefault(); if (session?.phase==="result") reset(); else ask(!confirm);}}>
      <h3 id={title} ref={heading} tabIndex={-1} className="text-base font-semibold">
        {confirm ? cancel : active ? (active==="first" ? t("评审一","Reviewer 1","評審一","평가자 1","評価者 1") : t("评审二","Reviewer 2","評審二","평가자 2","評価者 2")) +
          " · "+(index+1)+" / "+group.items.length : name}
      </h3>
      {confirm ? <>
        <p>{t("清空后无法恢复本次盲评。","This review cannot be restored after clearing.","清空後無法復原本次盲評。","지우면 이번 평가를 복원할 수 없습니다.","消去後はこの評価を復元できません。")}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={action} onClick={()=>ask(false)}>{t("继续评审","Continue review","繼續評審","평가 계속","評価を続ける")}</button>
          <button type="button" className={action} onClick={reset}>{cancel}</button>
        </div>
      </> : session && <>
        <p className="text-sm"><bdi>{label(session.group)}</bdi></p>
        {active && pair && <>
          <p className="text-sm font-medium">{guide(session.group)}</p>
          <p dir="auto" className="whitespace-pre-wrap text-sm">{pair.prompt}</p>
          <div className="grid min-w-0 gap-2 sm:grid-cols-2">
            {[pair[reversed ? "candidate":"baseline"],pair[reversed ? "baseline":"candidate"]].map((sample,i)=>
              <section key={i} className="blind-answer min-w-0 rounded-lg p-3 text-sm" style={{background:"var(--rail)"}}>
                <strong>{i?"B":"A"}</strong>
                <p dir="auto" className="whitespace-pre-wrap">{sample?.outputText}</p>
              </section>)}
          </div>
          <fieldset className="flex min-w-0 flex-wrap gap-2">
            <legend className="mb-2 text-sm">{t("提交后不能改选","Selections lock on submission","送出後不能更改","제출 후 변경 불가","提出後の変更はできません")}</legend>
            {(Object.keys(answers) as DisplayChoice[]).map(c=>
              <label key={c} className={action+" inline-flex cursor-pointer items-center gap-2"}>
                <input type="radio" name={title} value={c} checked={choice===c} onChange={()=>choose(c)}/>{answers[c]}
              </label>)}
          </fieldset>
          <button type="button" className={action} data-peer-submit disabled={!choice} onClick={submit}>
            {t("提交本题","Submit choice","送出本題","선택 제출","この回答を提出")}
          </button>
        </>}
        {session.phase==="handoff" && <>
          <p>{t("第一轮已锁定，请交给另一位评审。每题会重新随机排列。","First round locked. Hand the device to the second reviewer. Each pair will be shuffled again.","第一輪已鎖定，請交給另一位評審。每題會重新隨機排列。","첫 평가가 잠겼습니다. 다른 평가자에게 기기를 전달하세요. 답변 순서는 다시 무작위로 정합니다.","最初の評価は確定しました。別の評価者に端末を渡してください。回答の順番を改めて無作為に決めます。")}</p>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={attest} onChange={e=>sign(e.target.checked)}/>
            {t("我是另一位评审，未看过先前选择或模型归属。","I am a different reviewer and have not seen prior choices or model identities.","我是另一位評審，未看過先前選擇或模型歸屬。","저는 이전 선택이나 모델 정보를 보지 않은 다른 평가자입니다.","私は前の選択やモデルの情報を見ていない別の評価者です。")}
          </label>
          <button type="button" className={action} disabled={!attest} data-peer-next onClick={()=>{
            if (attest) set({...session, phase:"second",reversed:displayOrder(group.items.length)});
          }}>{t("开始第二轮","Start second round","開始第二輪","두 번째 평가 시작","2回目を開始")}</button>
        </>}
        {result && stats && <>
          <div role="status" className="space-y-2 text-sm">
            <p>{t("两人选择一致","Matching choices","兩人選擇一致","선택 일치","選択の一致")} <b>{stats.matched} / {stats.comparable || "—"}</b> ·{" "}
              {t("都判相当","Both tied","都判相當","모두 동등","両者が同等と判定")} {stats.tied} ·{" "}
              {t("都判不合格","Both rejected","都判不合格","모두 미달","両者が不合格と判定")} {stats.bothBad}</p>
            <p>{t("分歧题号","Disputed pairs","分歧題號","불일치 번호","不一致の番号")} {result.disagreements.join(", ")||"—"} ·{" "}
              {t("选择相反","Opposite preferences","選擇相反","반대 선호","選択が逆")} {stats.opposed}</p>
            <p>{t("跳过题号","Skipped pairs","略過題號","건너뛴 번호","保留の番号")} {result.skipped.join(", ")||"—"}</p>
            <p>{stats.interval ? "Wilson 95% · "+stats.interval.low+"–"+stats.interval.high+"%" :
              t("有跳过项或不足两个可比来源，不显示区间。","No interval with skips or fewer than two comparable sources.","有略過項或不足兩個可比來源，不顯示區間。","건너뛴 항목이 있거나 출처가 2개 미만이면 구간을 표시하지 않습니다.","保留があるか比較可能な出典が2件未満の場合は区間を表示しません。")}</p>
          </div>
          <p className="analysis-note">{t("只描述本组一致程度，未核验评审身份或答复正确性。","Agreement for this group only. Reviewer identity and correctness are unverified.","只描述本組一致程度，未核驗評審身分或答覆正確性。","해당 그룹의 일치 정도만 표시합니다. 신원과 정답 여부는 미확인입니다.","このグループの一致度のみです。本人確認や正誤の検証はしていません。")}</p>
          <button type="button" className={action} data-peer-save onClick={()=>save(stats)}>
            {t("保存匿名计数","Save anonymous counts","儲存匿名計數","익명 집계 저장","匿名集計を保存")}
          </button>
        </>}
        <button type="button" className={action+" ml-1"} data-peer-clear onClick={()=>session.phase==="result"?reset():ask(true)}>{cancel}</button>
      </>}
    </dialog>
  </details>;
}
