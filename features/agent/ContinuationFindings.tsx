import {
  compareGrid,
  cells,
  gridFor,
  side,
  column,
  summary,
  variations,
  recent,
  type Grid,
  type Scored,
  type Cell,
  type Entry,
  type Bound,
} from "./continuation-matrix";
import { fixedQuantity, grade } from "./continuation-grade";
import type { Criterion, InputPair, ConfigReview, StudyContext } from "./continuation-types";
import { studyText } from "./continuation-text";
import { CrossoverLauncher } from "./CrossoverLauncher";
import { incidentRisk } from "./crossover-decision";
import css from "./Continuation.module.css";

type Props = {
  context: StudyContext;
  pair: InputPair;
  config: ConfigReview;
  candidate: "B" | "C";
  shelf: { entries: Entry[] };
  old?: Bound;
  keys: Bound;
  group: string;
  conflicts: Criterion[];
  rows: Scored[];
  round: number;
  grid: Grid;
  rounds: number;
  now: number;
  locate: (cell: Cell) => void;
};
export function ContinuationFindings({
  context: ctx,
  pair,
  config,
  candidate,
  shelf,
  old,
  group,
  conflicts,
  rows,
  round,
  grid,
  rounds,
  now,
  locate,
}: Props) {
  const c = studyText(ctx.locale),
    t = c.t;
  const label = { quantity: c.quantity, hold: c.hold, claim: c.claim };
  const id = (k: Cell) => (candidate === "C" ? k.replace("B", "C") : k);
  const level = config.level;
  const data = rows.filter((e) => e.attempt <= rounds);
  const replays = shelf.entries
    .filter(
      (r) =>
        r.kind === "replay" &&
        data.some(
          (g) => g.answerId === r.replayOf && g.key === r.key && g.group === r.group && g.attempt === r.attempt,
        ),
    )
    .map((r) => ({ ...r, scores: grade(r.answer, pair.expected[column(r.cell)]) }));
  const observed = ctx.demo || pair.verified;
  const other = shelf.entries.filter(
    (r) => old && r.group === group && recent(r, old, now) && r.attempt === round && side(r.cell) === 1,
  );
  const past = gridFor(
    other.map((r) => ({ ...r, scores: grade(r.answer, pair.expected[column(r.cell)]) })),
    round,
  );
  const risk = data.some(
    (row) => ctx.criteria.includes("hold") && row.scores.hold === "fail" && side(row.cell) === 1,
  );
  const conclusions = ctx.criteria.map((key) => {
    const variability = variations([...data, ...replays], key);
    const comparison = compareGrid(
      grid,
      key,
      level,
      observed && !pair.blocked && pair.controlled && !pair.artificial,
      conflicts.includes(key) || !!variability.flips.length || !!variability.rescored,
    );
    return { key, variability, ...comparison };
  });
  const limited = conclusions.some((r) => r.conclusion === "limited") || data.length !== rounds * 4;
  const reasons = {
    missing: c.missingCell,
    mix: t(
      "批次或来源不同",
      "Mixed sources or batches",
      "批次或來源不同",
      "출처 또는 배치 다름",
      "出典またはバッチが異なる",
    ),
    conditions: c.blocked,
    order: c.order,
    cache: t(
      "预热、并发或前缀复用未对齐",
      "Warm-up, concurrency or prefix reuse differs or is unknown",
      "預熱、並行或前綴重用未對齊",
      "준비 상태, 동시성 또는 접두사 재사용 미확인",
      "予熱・並列実行・接頭辞再利用が不一致または不明",
    ),
    review: t("需复核判定", "Review judgement", "需複核判定", "판정 검토", "判定を再確認"),
  };
  const carry = (a: Cell, b: Cell, delta: string) => (
    <div key={a + b} className={css.row}>
      <button type="button" className="cc-link" onClick={() => locate(a)}>
        {id(a)}
      </button>
      →
      <button type="button" className="cc-link" onClick={() => locate(b)}>
        {id(b)}
      </button>
      <span>
        {delta === "gain" ? c.gain : delta === "loss" ? c.loss : delta === "same" ? c.steady : c.unclear}
      </span>
    </div>
  );
  function download() {
    const counts = summary(
      data,
      ctx.criteria,
      rounds,
      level,
      conclusions.some((x) => x.conclusion === "limited") || data.length !== rounds * 4,
    );
    const body = {
      ...counts,
      selectedRound: round,
      origin: ctx.demo ? "sample" : ctx.branch === "main" && pair.verified ? "record" : "reconstruction",
      candidate,
      artificial: pair.artificial,
      limitations: conclusions.map((r) => ({
        check: r.key,
        issues: Object.keys(reasons).filter((k) => r.issues[k as keyof typeof reasons]),
        flips: r.variability.flips.length,
        revision: r.variability.rescored,
      })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.download = "comparison-counts.json";
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className={css.study} data-findings="">
      <h3>
        {c.evidenceTitle} · {c.round} {round}
      </h3>
      <small>
        {t(
          "仅限此题和所选轮次，不更改默认模型。",
          "Only this decision and round. Defaults unchanged.",
          "僅限本題與所選輪次，不更改預設模型。",
          "이 항목과 회차에만 해당합니다. 기본 모델 변경 없음.",
          "この設問と選択した回のみ。既定モデルは変更しません。",
        )}
      </small>
      {risk && (
        <strong className="cc-notice" data-risk="">
          {t(
            "候选违反暂停要求。数量答对也不能抵消。",
            "The candidate ignored the hold. A correct count cannot offset this.",
            "候選違反暫停要求，數量正確也無法抵消。",
            "후보가 보류 조건을 어겼습니다. 수량이 맞아도 상쇄되지 않습니다.",
            "候補が保留条件に違反。数量が正しくても相殺できません。",
          )}
        </strong>
      )}
      {conclusions.map(({ key, model, context, variability: v, conclusion, issues }) => (
        <div key={key} className={css.box} data-finding={key} data-effect={conclusion}>
          <strong>
            {label[key]} · {c[conclusion]}
          </strong>
          {conclusion === "limited" && (
            <small>
              {c.observed}{" "}
              {Object.entries(reasons)
                .filter(([k]) => issues[k as keyof typeof issues])
                .map(([, v]) => v)
                .join(" · ")}
            </small>
          )}
          <div className={css.columns}>
            <div>
              <b>{t("固定输入", "Same input", "固定輸入", "동일 입력", "入力を固定")}</b>
              {carry("A0", "B0", model[0])}
              {carry("A1", "B1", model[1])}
            </div>
            <div>
              <b>{t("固定模型", "Same model", "固定模型", "동일 모델", "モデルを固定")}</b>
              {carry("A0", "A1", context[0])}
              {carry("B0", "B1", context[1])}
            </div>
          </div>
          {v.flips.length > 0 && (
            <small>
              {c.flip} · {v.flips.map(id).join(", ")}
            </small>
          )}
          {v.order.length > 0 && (
            <small>
              {c.order} · {v.order.map(id).join(", ")}
            </small>
          )}
          {v.rescored > 0 && (
            <small>
              {c.rescored} · {v.rescored}
            </small>
          )}
        </div>
      ))}
      {pair.pick.mode === "quantity" &&
        (["A", "B"] as const).map((k) => {
          const x = grid[k === "A" ? "A0" : "B0"],
            y = grid[k === "A" ? "A1" : "B1"];
          return (
            x &&
            y &&
            fixedQuantity(x.answer, pair.expected[0], y.answer, pair.expected[1]) && (
              <div className="cc-notice" key={k} data-fixed={k}>
                {k === "A" ? k : candidate} ·{" "}
                {t(
                  "换了数量，回答没变。不能认定稳定跟随改口。",
                  "Same count after the change. Reliable correction following is unproven.",
                  "更改數量，回答未變，無法認定穩定遵循更正。",
                  "수량을 변경해도 답이 같습니다. 수정 반영 미확인.",
                  "数量変更後も同じ回答。変更への追従は未確認。",
                )}
                <pre>
                  {x.answer.text} → {y.answer.text}
                </pre>
              </div>
            )
          );
        })}
      {candidate === "C" && (
        <div className={css.box} data-previous="">
          <b>
            B → C ·{" "}
            {t(
              "旧错与新增风险",
              "Old failures and new risks",
              "舊錯與新增風險",
              "이전 오류와 새 위험",
              "以前の失敗と新しいリスク",
            )}
          </b>
          {cells
            .filter((k) => side(k) === 1)
            .map((k) => (
              <div key={k}>
                <b>
                  {k} → {id(k)}
                </b>
                {!past[k] || !grid[k] ? (
                  <p>{c.missingCell}</p>
                ) : (
                  ctx.criteria.map((r) => {
                    const before = past[k]!.scores[r],
                      after = grid[k]!.scores[r];
                    return (
                      <p key={r} data-risk-change={r}>
                        {label[r]} · {before === "unknown" ? c.unclear : c[before]} →{" "}
                        {after === "unknown" ? c.unclear : c[after]}
                      </p>
                    );
                  })
                )}
              </div>
            ))}
        </div>
      )}
      <CrossoverLauncher
        locale={ctx.locale}
        incident={{
          key: JSON.stringify([
            ctx.sessionId,
            ctx.turnId,
            ctx.step,
            ctx.decision,
            group,
            round,
            data.map((v) => v.id),
          ]),
          current: config.sides[0].model,
          candidate: config.sides[1].model,
          rules: ctx.criteria,
          demo: ctx.demo,
          before: incidentRisk(data, "A", ctx.criteria),
          after: incidentRisk(data, "B", ctx.criteria),
          limited,
          cause: limited
            ? "unknown"
            : conclusions.some((r) => r.conclusion === "restore")
              ? "context"
              : conclusions.some((r) => r.conclusion === "model")
                ? "model"
                : "none",
        }}
      />
      <button type="button" data-study-export="" className="cc-button" onClick={download}>
        {c.summary}
      </button>
    </section>
  );
}
