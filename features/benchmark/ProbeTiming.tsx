"use client";

import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { ProbeReport } from "./json-probe";
import { acrossTimings, orderEffects, withinTimings, type Arm } from "./probe-timing";
import { ProbeBudget } from "./probe-timing-budget";
import ui from "./DeviceInsight.module.css";
import css from "./probe-timing.module.css";

type Props={first:ProbeReport;second?:ProbeReport};

function useNames() {
  const t=useInterfaceText();
  return {
    t,
    prompt:t("仅提示","Prompt only","僅提示","프롬프트만","指示のみ"),
    schema:t("加约束","With schema","加上約束","스키마 추가","スキーマあり"),
    lead:t("先发","First","先發","먼저","先行"),
    follow:t("后发","Second","後發","나중","後続"),
    round:t("轮","Round","輪","회차","ラウンド"),
  };
}

export function ProbeTiming({first,second}:Props) {
  const t=useInterfaceText();
  const [open,expand]=useState(false);
  return <details className={ui.row+" "+css.panel} data-probe-timing="" data-timing-dual={!!second} onToggle={e=>expand(e.currentTarget.open)}>
    <summary>{t("先后顺序、等待和复测预算","Order, wait times and retest budget","先後次序、等待與複測預算","요청 순서, 대기 시간 및 재시험 예산","送信順・待ち時間・再測定の予算")}</summary>
    {open && <div className={css.flow}>
      <TimingView first={first} second={second}/>
      <ProbeBudget report={first} second={second}/>
    </div>}
  </details>;
}

function TimingView({first,second}:Props) {
  const names=useNames();
  const {t,prompt,schema}=names;
  const [view,change]=useState<"A"|"B"|Arm>("A");
  const choice=second ? view : "A";
  const selected=choice==="B" && second ? second : first;
  const across=choice==="prompt" || choice==="schema";
  const pairs=second && (choice==="prompt" || choice==="schema")
    ? acrossTimings(first,second,choice) : withinTimings(selected);
  const delta=(n:number|null)=>n===null?"—":(n>0?"+":"")+n+" ms";
  return <>
    {second && <div className={ui.box}><label>
      {t("等待时间对照","Compare waits","等待時間對照","대기 시간 비교","待ち時間の比較")}
      <select data-timing-source="" value={choice} onChange={e=>change(e.target.value as typeof view)}>
        <option value="A">A · {schema} − {prompt}</option>
        <option value="B">B · {schema} − {prompt}</option>
        <option value="prompt">{prompt} · B − A</option>
        <option value="schema">{schema} · B − A</option>
      </select>
    </label></div>}
    {!across && <ByOrder key={choice} report={selected}/>}
    <section className={css.section} data-timing-pairs="">
      <strong>{t("配对等待差的中位数","Median of paired wait differences","配對等待差的中位數","쌍별 대기 시간 차이의 중앙값","対応する待ち時間差の中央値")}
        {" · "}{across?"B − A":schema+" − "+prompt}</strong>
      <p>{across?
        t("同题、同轮、同方式和同先后位。只描述两次记录，文件不能证明模型与硬件相同。",
          "Match task, round, method and position. The files cannot establish identical models or hardware.",
          "同題、同輪、同方式及相同先後位置。檔案無法證明模型與硬體相同。",
          "문항, 회차, 방식, 순서를 맞춥니다. 같은 모델이나 기기인지는 파일로 확인할 수 없습니다.",
          "設問・回・方式・順序を揃えます。同じモデルや機器であることは記録から確認できません。"):
        t("相邻两轮为一组，同题先发对先发、后发对后发。正数表示加约束后等待更久。",
          "Pair adjacent rounds by task and position. Positive values mean a longer wait with the schema.",
          "相鄰兩輪一組，同題先發對先發、後發對後發。正值代表加上約束後等待較久。",
          "연속 두 회차에서 같은 문항과 순서를 맞춥니다. 양수는 스키마 사용 시 더 긴 대기를 뜻합니다.",
          "隣接する 2 回で同じ設問と順序を照合。正の値はスキーマありの方が長いことを示します。")}</p>
      {!pairs.eligible ? <p data-timing-held="">
        {t("请用完整、顺序均衡、模型名已回传且思考模式无冲突的记录核对等待差。",
          "Differences require complete, balanced runs with model echoes and consistent reported thinking modes.",
          "請用完整、順序平衡、已回傳模型名稱且思考模式無衝突的紀錄核對等待差。",
          "차이 계산에는 순서가 균형 잡힌 전체 기록, 모델명 회신 및 일관된 사고 모드가 필요합니다.",
          "差の計算には順序の偏りがなく、モデル名の応答と整合する思考モードがある完全な記録が必要です。")}
      </p> : <>
        <div className={css.grid} role="status">
          {pairs.stats.map(s=><div className={css.card} key={s.position} data-timing-position={s.position}>
            <span>{names[s.position]} · {t("均答对 / 计划配对","Both correct / planned","皆答對 / 計畫配對","둘 다 정답 / 계획","両方正解 / 予定")} {s.count} / {s.planned}</span>
            <strong>{delta(s.median)}</strong>
          </div>)}
        </div>
        <details className={css.section} data-timing-slots="">
          <summary>{t("逐题核对等待差","Inspect each pair","逐題核對等待差","문항별 대기 차이","設問別の差を見る")}</summary>
          <p>{t("仅双方均答对时计算，时长包含请求前的模型目录核对。",
            "Differences use pairs with two correct answers. Waits include the model catalog check.",
            "僅雙方均答對才計算，時間包含請求前的模型目錄核對。",
            "두 답이 모두 정답인 경우만 계산합니다. 모델 목록 확인 시간을 포함합니다.",
            "両方正解した場合のみ計算します。モデル一覧の確認時間を含みます。")}</p>
          <ol className={css.trace} tabIndex={0} aria-label={t("等待差","Wait differences","等待差","대기 차이","待ち時間差")}>
            {pairs.rows.map(({task,position,left,right,delta:d})=><li key={left.index}>
              <span>#{task} · {names[position]}</span>
              <span>{across?"B":schema} ({names.round} {right.round}) {right.ms??"—"} ms − {across?"A":prompt} ({names.round} {left.round}) {left.ms??"—"} ms</span>
              <strong>{delta(d)}</strong>
            </li>)}
          </ol>
        </details>
      </>}
      <p className="analysis-note" data-timing-limits="">
        {t("每种顺序最多 8 对，未达到显示 P95（20 条）或 P99（100 条）的样本量。不做尾延时排名。",
          "At most 8 pairs per position. P95 needs 20 samples and P99 needs 100. Tail rankings are unavailable.",
          "每種順序最多 8 對，未達 P95（20 筆）或 P99（100 筆）所需數量。不做尾端延遲排名。",
          "순서별 최대 8쌍입니다. P95에는 20건, P99에는 100건이 필요해 꼬리 지연 순위를 표시하지 않습니다.",
          "順序ごとに最大 8 組です。P95 に 20 件、P99 に 100 件必要なため、末尾遅延の順位は出しません。")}
      </p>
    </section>
  </>;
}

function ByOrder({report}:{report:ProbeReport}) {
  const names=useNames();
  const {t,lead,follow}=names;
  const {first,sides,seen}=orderEffects(report);
  const rate=(r:typeof sides[number]["total"])=>r.correct+" / "+r.planned+" · "+(r.rate===null?"—":+r.rate.toFixed(1)+"%");
  return <section className={css.section} data-timing-order="">
    <strong>{t("每道题谁先回答","Which method went first?","每題的回答次序","문항별 응답 순서","各設問の回答順")}</strong>
    <p>{t("答对数 / 计划数。失败和未执行的位置也计入计划，不据此断定先后顺序是原因。",
      "Correct / planned. Failures and unattempted slots stay in the denominator. Order alone cannot explain differences.",
      "答對數 / 計畫數。失敗和未執行仍計入計畫，無法據此判定次序為原因。",
      "정답 수 / 계획 수. 실패와 미실행을 포함합니다. 순서가 원인이라고 단정할 수 없습니다.",
      "正解数 / 計画数。失敗や未実行も分母に含め、順序が原因とは断定しません。")}</p>
    <div className={css.grid}>
      {sides.map(side=><div className={css.card} key={side.arm} data-timing-arm={side.arm}>
        <strong>{names[side.arm]}</strong>
        <span>{lead} · {rate(side.lead)}</span>
        <span>{follow} · {rate(side.follow)}</span>
      </div>)}
    </div>
    <div className={css.card} data-timing-first="">
      <strong>{t("首条约束请求","First schema attempt","首個約束請求","첫 스키마 요청","最初のスキーマ要求")} · {first.ms!==null?first.ms+" ms":
        first.failureMs!==null?t("失败前等待","Wait until failure","失敗前等待","실패 전 대기","失敗までの時間")+" "+first.failureMs+" ms":
        t("未尝试","Not attempted","未嘗試","시도하지 않음","未実施")}</strong>
      {first.ms!==null && <span>
        {t("其余已完成约束请求的中位数","Median of subsequent schema completions","其他已完成約束請求的中位數","이후 완료된 스키마 요청 중앙값","以降の完了したスキーマ要求の中央値")}
        {" · "}{sides[1].laterMs??"—"} ms (n={sides[1].laterCount})
      </span>}
      <span>{t("包含目录核对及错答。无法由首条等待推断冷启动开销。",
        "Waits include catalog checks and incorrect answers. They cannot isolate cold-start cost.",
        "包含目錄核對與錯答，首條等待無法推估冷啟動成本。",
        "목록 확인과 오답이 포함됩니다. 첫 요청만으로 초기 로딩 비용을 알 수 없습니다.",
        "一覧確認と誤答を含みます。初回だけでコールドスタートの負荷は推定できません。")}</span>
    </div>
    {seen && <details className={css.section} data-timing-preview="">
      <summary>{t("试算去掉首对后的分母","Preview without the first pair","試算移除首對後的分母","첫 쌍 제외 시 분모 미리보기","最初の組を除いた分母を見る")}</summary>
      <p>{t("两种方式同时去掉第 1 轮第 1 题。只看分母变化，原始判分和等待对照不变。",
        "Remove task 1 of round 1 on both sides for this preview. Scores and timing pairs remain unchanged.",
        "兩種方式一併移除第 1 輪第 1 題。僅供試算，不改原判或等待對照。",
        "두 방식 모두 1회차 1번을 제외한 미리보기입니다. 원래 채점과 시간 비교는 유지됩니다.",
        "両方式とも初回の設問 1 を除いた試算です。元の採点や時間比較は変わりません。")}</p>
      {sides.map(r=><p key={r.arm}>{names[r.arm]} · {rate(r.total)} → {rate(r.preview!)}</p>)}
    </details>}
  </section>;
}
