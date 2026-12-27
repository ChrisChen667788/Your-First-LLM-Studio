import { useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import type { LoadBatch, LoadOutcome, LoadRow } from "./local-load";
import { lateCorrect, loadRepeats, type RepeatKind } from "./load-repeat";
import styles from "./DeviceInsight.module.css";
import css from "./LocalLoadPanel.module.css";

type Props = {
  batch: LoadBatch;
  rounds: number;
  deadline: number;
  labels: Record<LoadOutcome, string>;
};

export function LoadRepeatPanel({ batch, rounds, deadline, labels }: Props) {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const [task, setTask] = useState("all");
  const [filter, setFilter] = useState("all");
  const data = loadRepeats(batch, rounds, deadline);
  const kinds: Record<RepeatKind, string> = {
    unequal: t("两次答对，批量不同", "Correct, unequal group sizes", "兩次答對，批量不同", "둘 다 정답, 묶음 크기 다름", "両方正解、一括要求数が異なる"),
    fixed: t("由错转对", "Corrected", "由錯轉對", "정답으로 변경", "正解に改善"),
    lost: t("由对转错", "Regressed", "由對轉錯", "오답으로 변경", "誤答に悪化"),
    earlier: t("迟到转按时", "Now on time", "逾時轉準時", "기한 내로 개선", "期限内に改善"),
    later: t("按时转迟到", "Now late", "準時轉逾時", "기한 초과로 악화", "期限超過に悪化"),
    steady: t("两次答对，时限状态不变", "Correct, same deadline status", "兩次答對，時限狀態不變", "정답 및 기한 충족 여부 유지", "両方正解、期限判定は同じ"),
    wrong: t("两次都错", "Both incorrect", "兩次都錯", "둘 다 오답", "どちらも誤答"),
    failure: t("请求失败", "Request failed", "請求失敗", "요청 실패", "要求失敗"),
    missing: t("未发送", "Unsent", "未傳送", "미전송", "未送信"),
  };
  const delta = ({ n, median }: typeof data.end) => median === null ? "—" :
    median.toLocaleString(locale, { signDisplay: "exceptZero" }) + " ms · n=" + n;
  const status = (row?: LoadRow) => !row ? kinds.missing :
    labels[row.outcome] + (lateCorrect(row, deadline) ? " · "+t("迟到","Late","逾時","지연","遅延") : "") +
    " · " + row.ms.toLocaleString(locale) + " ms";
  const filtered = data.pairs.filter(p => (task === "all" || p.slot === Number(task)) &&
    (filter === "all" || p.kind === filter));
  const all = t("全部", "All", "全部", "전체", "すべて");
  return <details className={styles.row} data-load-repeat="">
    <summary>{t("同题复跑", "Repeated tasks", "同題複測", "같은 문제 재실행", "同じ問題の再実行")} · {rounds} × 4</summary>
    {rounds === 1 ? <p>{t("仅一轮。准备命令时选择至少两轮。","One round only. Select at least two rounds in the command preview.","僅一輪。準備指令時請選擇至少兩輪。","한 번만 실행했습니다. 명령 미리 보기에서 2회 이상 선택하세요.","1 回のみです。コマンドの準備で 2 回以上を選んでください。")}</p> : <>
      <p>{t("本档每次复跑对照首轮同一题。首轮可能已预热，耗时变化不能证明缓存命中。",
        "Each repeat uses this level’s first round as reference. It may already be warm. Timing alone cannot identify cache hits.",
        "每次複測對照本組首輪同一題。首輪可能已預熱，耗時變化無法證明快取命中。",
        "이 단계의 첫 회와 비교합니다. 첫 회도 예열된 상태일 수 있습니다. 시간 차이만으로 캐시 적중을 알 수 없습니다.",
        "この段階の初回と比較します。初回も予熱済みの可能性があり、時間差だけではキャッシュの使用を判定できません。")}</p>
      <dl className={styles.box+" "+css.pairGrid} data-pair-counts="">
        <div><dt>{t("可判分 / 计划配对","Scored / planned pairs","可評分 / 計畫配對","채점 가능 / 계획 쌍","採点可能 / 計画ペア")}</dt><dd>{data.compared} / {data.pairs.length}</dd></div>
        <div><dt>{kinds.failure} / {kinds.missing}</dt><dd>{data.failure} / {data.missing}</dd></div>
        <div><dt>{kinds.fixed} / {kinds.lost}</dt><dd>{data.fixed} / {data.lost}</dd></div>
        <div><dt>{kinds.earlier} / {kinds.later}</dt><dd data-on-time="">{data.earlier} / {data.later}</dd></div>
      </dl>
      <p>{t("正误有变化的题数","Tasks with mixed results","正誤有變化的題數","정오가 달라진 문제 수","正誤が変わった問題数")} · <strong>{data.unstable}</strong></p>
      <p>{t("两次都答对时的差值中位数（复跑 − 首轮）","Median paired change for correct answers (repeat − first)","兩次都答對時的差值中位數（複測 − 首輪）","둘 다 정답인 쌍의 시간 차이 중앙값(재실행 − 첫 회)","両方正解したペアの時間差の中央値（再実行 − 初回）")}</p>
      <dl className={styles.box}>
        <div><dt>{t("首个可见字","First visible text","首個可見字","첫 표시 텍스트","最初の可視テキスト")}</dt><dd>{delta(data.visible)}</dd></div>
        <div><dt>{t("端到端","End to end","端到端","종단 간","エンドツーエンド")}</dt><dd>{delta(data.end)}</dd></div>
      </dl>
      {data.differentWidth > 0 && <p>{t("同批请求数不同，耗时不比较的配对","Timing excluded due to unequal group sizes","同批請求數不同，不比較耗時的配對","동시 요청 묶음의 크기 차이로 시간 비교 제외","一括要求数の違いにより時間比較から除外")} · {data.differentWidth}</p>}
      <div className={styles.box}>
        <label>{t("题号","Task","題號","문제","問題")}
          <select value={task} onChange={e => setTask(e.target.value)}>
            <option value="all">{all}</option>
            {[0,1,2,3].map(i => <option key={i} value={i}>{i+1}</option>)}
          </select>
        </label>
        <label>{t("变化","Change","變化","변화","変化")}
          <select value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="all">{all}</option>
            {Object.entries(kinds).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>
      <p role="status">{t("符合条件的配对","Matching pairs","符合條件的配對","조건에 맞는 쌍","該当ペア")} · {filtered.length}</p>
      {!!filtered.length && <ul className={css.rows} tabIndex={0}>{filtered.map(p =>
        <li key={p.index} className={css.pair}>
          <strong>#{p.slot+1} → #{p.index+1} · {kinds[p.kind]}</strong>
          <span>{status(p.first)} → {status(p.later)}</span>
        </li>
      )}</ul>}
    </>}
  </details>;
}
