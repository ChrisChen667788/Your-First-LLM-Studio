import { useState } from "react";
import { crossCopy, fmt, plans, risks } from "./crossover-copy";
import { assign, summary } from "./crossover-decision";
import { compareWeek, type Outlook, type Removal } from "./crossover-math";
import type { Week, Plan } from "./crossover-types";
import ui from "./Crossover.module.css";
import css from "./Continuation.module.css";
type Props = {
  locale: string;
  week: Week;
  result: Outlook;
  candidate: string;
  sample: boolean;
  locate: (id?: string) => void;
  next: () => void;
};
export function CrossoverReport({ locale, week: w, candidate, sample, result: r, locate, next }: Props) {
  const c = crossCopy(locale),
    t = c.t;
  const name = (id?: string) => w.tasks.find((x) => x.id === id)?.name;
  const [pick, choose] = useState<"all" | "some">(w.tasks.length === 1 && !w.partialOnly ? "all" : "some");
  const s = r.plans.some;
  const out = (v: Parameters<typeof fmt>[0], time = true) => fmt(v, locale, time);
  const gap = r.plans[pick].net;
  const missing = r.plans[pick].issues.find((i) => i.reason === "switch") ?? r.plans[pick].issues[0];
  const remove = (arr: Removal[], day = false) =>
    arr.map((row) => (
      <p key={row.id}>
        <bdi>{day ? row.id : name(row.id)}</bdi> → {c.plan[row.choice]}{" "}
        {row.changed && <strong> · {row.reason ? c.reasons[row.reason] : c.unknown}</strong>}
      </p>
    ));
  const sole = w.tasks.length === 1;
  const focusPlan =
    r.choice === "some" || r.choice === "all"
      ? r.choice
      : r.plans[pick].state !== "blocked"
        ? pick
        : pick === "some"
          ? "all"
          : "some";
  const other = r.plans[focusPlan];
  const current = r.plans.keep;
  // Reconcile displayed exact totals only. For ranges the paired calculation
  // deliberately cancels shared work and cannot be recovered by subtracting the two ranges.
  const exact = (x?: [number, number]) => (x && x[0] === x[1] ? x[0] : undefined);
  const waitA = exact(current.wait),
    waitB = exact(other.wait),
    checkA = exact(current.review),
    checkB = exact(other.review);
  const extraA = exact(current.extra),
    extraB = exact(other.extra),
    net = exact(other.net);
  const balance =
    (r.choice === "keep" || r.choice === focusPlan) &&
    current.state === "ok" &&
    other.state === "ok" &&
    (focusPlan === "some" ? !sole || w.partialOnly : !w.partialOnly) &&
    waitA !== undefined &&
    waitB !== undefined &&
    checkA !== undefined &&
    checkB !== undefined &&
    extraA !== undefined &&
    extraB !== undefined &&
    net !== undefined
      ? { work: (waitA - waitB + checkA - checkB) * w.weeks, cost: (extraB - extraA) * w.weeks + w.setup, net }
      : undefined;
  function download() {
    const focus = r.choice === "unknown" || r.choice === "none" ? pick : r.choice;
    const data = summary(
      w,
      focus,
      r.plans[focus].net,
      sample,
      r.choice === "unknown" || r.choice === "none" || r.plans[focus].projected,
    );
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.download = "workload-counts.json";
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className={css.study} data-cross-report="">
      <header className={ui.feature} data-decision={r.choice}>
        <small>
          {sample
            ? c.sample
            : t(
                "依据当前输入试算",
                "Based on these inputs",
                "依目前輸入試算",
                "입력 기반 시나리오",
                "現在の入力で試算",
              )}{" "}
          · {w.weeks} {t("周", w.weeks === 1 ? "week" : "weeks", "週", "주", "週間")}
        </small>
        <h3>
          {c.plan[r.choice]}
          {r.choice === "some" && " · " + name(w.selected)}
        </h3>
        {balance && (
          <div data-cross-balance={focusPlan} className={ui.split}>
            <strong>
              {c.plan[focusPlan]} ·{" "}
              {t("整个使用期", "Over the full period", "整個使用期", "전체 사용 기간", "全期間")}
            </strong>
            <div className={ui.kv}>
              <span>
                {t(
                  "等待与复核节省",
                  "Wait and review saved",
                  "等待與複核節省",
                  "대기 및 검토 절약",
                  "待機と確認の短縮",
                )}
              </span>
              <b>{out(balance.work)}</b>
            </div>
            <div className={ui.kv}>
              <span>
                {t(
                  "切换与准备增量",
                  "Extra switching and setup",
                  "切換與準備增量",
                  "전환 및 준비 증감",
                  "切替と準備の増減",
                )}
              </span>
              <b>{out(balance.cost)}</b>
            </div>
            <div className={ui.kv}>
              <span>{t("净省时间", "Net time saved", "淨省時間", "순 절약 시간", "正味の短縮時間")}</span>
              <b>{out(balance.net)}</b>
            </div>
          </div>
        )}
        {r.choice !== "none" && r.choice !== "unknown" && (
          <span>
            {r.robust
              ? t(
                  "给定范围内结论一致",
                  "Consistent within these bounds",
                  "指定範圍內結論一致",
                  "입력 범위에서 일치",
                  "指定範囲で結論が一致",
                )
              : t(
                  "结果依赖当前假设",
                  "Sensitive to assumptions",
                  "結果依賴目前假設",
                  "가정에 따라 달라짐",
                  "仮定に依存",
                )}
          </span>
        )}
        {r.context.length > 0 && (
          <p>
            {r.context.map(name).join(" · ")} · {c.context}
          </p>
        )}
        {r.disallowed.length > 0 && (
          <strong className={ui.bad}>
            {c.plan.none} · {r.disallowed.map(name).join(" / ")}
          </strong>
        )}
        {r.choice === "unknown" && missing && (
          <p>
            {name(missing.id)} {c.reasons[missing.reason]}
          </p>
        )}
      </header>
      <div className={ui.cards} data-cross-plans="">
        {plans
          .filter((k) => (w.partialOnly ? k !== "all" : !(k === "some" && sole)))
          .map((k) => {
            const x = r.plans[k];
            const blocked = x.state === "blocked";
            return (
              <section key={k} className={ui.card} data-best={k === r.choice} data-result={k} data-state={x.state}>
                <strong>{c.plan[k]}</strong>
                <span className={blocked ? ui.bad : ui.metric} data-net={k}>
                  {blocked
                    ? t("不适用", "Excluded", "不適用", "제외", "対象外")
                    : k === "keep"
                      ? t("参照", "Reference", "參照", "기준", "基準")
                      : out(x.net)}
                </span>
                <small>
                  {x.state === "unknown"
                    ? c.unknown
                    : k === "keep" || blocked
                      ? c.weekly
                      : t(
                          "期内净省，负值为多等",
                          "Net time saved. Negative means slower.",
                          "期內淨省，負值為多等",
                          "총 절약 · 음수는 추가 대기",
                          "期間の節約時間。負値は待ち時間増",
                        )}
                </small>
                <div className={ui.split}>
                  {[
                    [c.wait, out(x.wait)],
                    [c.effort, out(x.review)],
                    [c.extra, out(x.extra)],
                    [c.count, out(w.overhead[k].switches, false)],
                    [c.delivery, out(x.delivered, false)],
                    [c.reviews, out(x.reviews, false)],
                    [
                      t("换模修复", "Fixes from switching", "換模修復", "교체로 수정", "変更で改善"),
                      out(x.corrected, false),
                    ],
                  ].map(([key, value]) => (
                    <div className={ui.kv} key={key}>
                      <span>{key}</span>
                      <b>{value}</b>
                    </div>
                  ))}
                </div>
                <div className={ui.split}>
                  {assign(w, k, candidate).map(({ task, model }) => (
                    <div className={ui.kv} key={task.id}>
                      <bdi>{task.name}</bdi>
                      <bdi>{model}</bdi>
                    </div>
                  ))}
                </div>
                {risks
                  .filter((v) => x.risks[v])
                  .map((v) => (
                    <div key={v}>
                      {c.risk[v]} · {x.risks[v]} {t("类", "categories", "類", "유형", "分類")}
                    </div>
                  ))}
                {x.issues.map((i, j) => (
                  <button
                    type="button"
                    className="cc-link"
                    key={j}
                    data-issue={i.reason}
                    onClick={() => locate(i.id)}
                  >
                    {i.id && name(i.id) + " · "}
                    {c.reasons[i.reason]}
                    {i.risk && " · " + c.risk[i.risk]}
                  </button>
                ))}
              </section>
            );
          })}
      </div>
      <small>
        {t(
          "卡片逐项数据均按周计。净省按使用期扣一次准备时间，未核实的时间留空。",
          "Rows are weekly. Net savings deduct setup once over the horizon. Unverified time remains unknown.",
          "卡片各項均按週計。淨省按使用期扣一次準備時間，未核實時間留空。",
          "항목은 주간 기준입니다. 전체 절약에서는 초기 준비를 한 번만 뺍니다.",
          "各項目は週単位。期間の節約から準備時間を一度だけ引きます。",
        )}
      </small>
      {(!sole || w.partialOnly) && (
        <div className={css.box}>
          <strong>
            {name(w.selected)} · {c.plan.some}
          </strong>
          {s.state === "ok" && r.threshold !== undefined ? (
            <span data-threshold={r.threshold}>
              {t(
                "固定本周切换成本，开始净省所需次数",
                "First profitable weekly count at this switching cost",
                "固定本週切換成本，開始淨省所需次數",
                "전환 비용 고정 시 절약이 시작되는 주간 횟수",
                "切替コストが一定の場合に節約できる週の最少回数",
              )}{" "}
              · {r.threshold}
            </span>
          ) : (
            <span>
              {t(
                "暂无可用的回本次数",
                "No reliable break-even count",
                "暫無可用的回本次數",
                "손익분기 횟수 미확인",
                "損益分岐回数は未確定",
              )}
            </span>
          )}
          {sample && !w.partialOnly && (
            <div data-trials="">
              {[1, 3].map((n) => {
                const trial = compareWeek({
                  ...w,
                  overhead: {
                    ...w.overhead,
                    some: { space: "measured", switches: n, source: "sample", extra: [n * 10, n * 10] },
                  },
                });
                return (
                  <p key={n}>
                    {c.sample} · {n} × 10 s → {out(trial.plans.some.net)} · {c.plan[trial.choice]}
                  </p>
                );
              })}
            </div>
          )}
        </div>
      )}
      <details data-cross-sensitivity="" className={css.box}>
        <summary>
          {t(
            "哪些任务会改变结论？",
            "What changes the decision?",
            "哪些工作會改變結論？",
            "결과를 바꾸는 작업",
            "判断が変わる条件",
          )}
        </summary>
        <p>
          {t(
            "分别去掉一类工作或一天，其他约束与附加成本固定。",
            "Remove one category or day at a time. Hold overhead and other constraints fixed.",
            "分別移除一類工作或一天，保持其他限制與成本。",
            "유형 또는 하루만 제외하고 나머지 조건을 고정합니다.",
            "ほかの条件と追加費用を固定し、一分類または一日を除きます。",
          )}
        </p>
        {remove(r.byTask)}
        {remove(r.byDay, true)}
        <p>
          {t(
            "两侧按各自样本 / 统一频次，每件省时",
            "Saving per job under own / fixed task mix",
            "兩側各自樣本 / 統一頻次，每件省時",
            "개별 / 고정 구성의 건당 절약",
            "個別構成と共通構成での 1 件あたり節約",
          )}{" "}
          · {out(r.mix.observed)} / {out(r.mix.fixed)}
        </p>
        {r.mix.reversal && (
          <strong className={ui.bad}>
            {t(
              "构成改变了排名",
              "Mix reversed the ranking",
              "組成改變了排名",
              "구성에 따라 순위 역전",
              "構成で順位逆転",
            )}{" "}
            · {r.mix.drivers.map(name).join(" / ")}
          </strong>
        )}
        <p>
          {t("待补证的工作次数", "Jobs lacking evidence", "待補證的工作次數", "근거 부족 건수", "根拠不足の件数")}{" "}
          · {w.tasks.some((t) => t.coverage === "missing") ? c.unknown : out(r.uncovered, false)}
        </p>
      </details>
      {!sole && !w.partialOnly && (
        <label>
          {c.plan.keep} ↔
          <select data-cross-pick="" value={pick} onChange={(e) => choose(e.target.value as "some" | "all")}>
            <option value="all">{c.plan.all}</option>
            <option value="some">{c.plan.some}</option>
          </select>
          {c.minimum} {out(w.minimum)} · {t("差额", "Difference", "差額", "차이", "差分")} {out(gap)}
        </label>
      )}
      <div className={ui.actions}>
        <button type="button" className="cc-button" data-cross-export="" onClick={download}>
          {t("导出匿名区间", "Export summary bands", "匯出匿名區間", "익명 구간 내보내기", "匿名の範囲を出力")}
        </button>
        <button type="button" className="cc-primary" data-cross-follow="" onClick={next}>
          {c.steps[3]}
        </button>
      </div>
    </section>
  );
}
