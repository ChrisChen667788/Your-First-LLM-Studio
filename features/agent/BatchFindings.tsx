"use client";
import { useState, useRef, useLayoutEffect } from "react";
import { audit, batchSum, type Amount, type Balance } from "./batch-ledger";
import type { BatchRow } from "./batch-types";
import { distinct, details, pagesOf } from "./batch-record";
import {
  projectCorrection,
  causes,
  equalAmountPairs,
  type Pair,
  type Comparison,
  type Snapshot,
} from "./batch-review";
import { sides } from "./basis-verdict";
import type { Side } from "./basis-types";
import type { BatchWords } from "./batch-copy";
import css from "./BatchDesk.module.css";

export function amount(x: Amount | undefined, c: BatchWords) {
  return !x
    ? "—"
    : (x.value ?? c.rounds.line + " " + x.line + " · " + c.rounds.total + " " + x.total) + " " + x.unit;
}
export function label(r: BatchRow) {
  return [r.id, r.key, r.group, r.order, r.value, r.unit].filter(Boolean).join(" · ");
}
export type View = { pair: Pair; scope: Snapshot; result: Comparison; c: BatchWords };
export function Metrics({ pair, scope, result, c, k }: { k: Side } & View) {
  const s = result[k],
    a = s.audit,
    m = scope.manifest;
  const { t } = c;
  const hasSources = pair[k].rows.some((row) =>
    Object.hasOwn(pair[k].form.refs, row.id) ? !!pair[k].form.refs[row.id].trim() : row.refs.length > 0,
  );
  function balance(g: Balance) {
    return (
      <div key={JSON.stringify(g.group)} className={css.balance} data-batch-sum={k} data-balance={g.status}>
        <div className={css.row}>
          <strong>
            <bdi>{g.group === null ? c.total : g.group || "—"}</bdi>
          </strong>
          <small>
            {c.calculation} · {c[g.status]}
          </small>
        </div>
        <dl>
          <div>
            <dt>{c.source}</dt>
            <dd>{amount(g.expected, c)}</dd>
          </div>
          <div>
            <dt>{c.actual}</dt>
            <dd data-batch-actual={k}>{amount(g.actual, c)}</dd>
          </div>
          <div>
            <dt>{c.stated}</dt>
            <dd>
              {pair[k].rows
                .filter((r) => g.claims.includes(r.id))
                .map((r) => r.value + " " + r.unit)
                .join(" / ") || "—"}
            </dd>
          </div>
        </dl>
        {g.sourceConflict && (
          <small>
            {t(
              "原表的汇总与明细冲突",
              "Check the original subtotal",
              "原表加總矛盾",
              "원본 합계 불일치",
              "原表の集計に矛盾",
            )}
          </small>
        )}
        {g.claimConflict && (
          <small>
            {t(
              "声明与计算不符",
              "Reported and calculated totals disagree",
              "申報與重算不符",
              "표기와 계산 불일치",
              "記載値と計算値が不一致",
            )}
          </small>
        )}
      </div>
    );
  }
  return (
    <section className={css.card} data-batch-status={k} data-batch-grade={s.status}>
      <div className={css.row}>
        <h4>{c[k]}</h4>
        <strong>{c[s.status]}</strong>
      </div>
      <div className={css.metrics}>
        <div>
          {c.covered}
          <b data-batch-covered={k}>
            {a.covered.length} / {details(m).length}
          </b>
        </div>
        <div>
          {c.missing}
          <b data-batch-missing={k}>
            {scope.rules.mode === "summary" || !s.trace.complete || !m.complete ? "—" : a.missing.length}
          </b>
        </div>
        <div>
          {c.repeated}
          <b data-batch-repeated={k}>{a.repeated.length}</b>
        </div>
      </div>
      <small>
        {c.pending} {a.pending.length + a.ambiguous.length} · {c.wrong} {a.wrong.length} · {c.added}{" "}
        {a.added.length} · {c.outside} {a.outside.length}
      </small>
      {pair[k].timing === "earlier" && (
        <b>
          {t(
            "仅与新版对照，不计早期错误",
            "Later revision. No retroactive error.",
            "僅對照新版，不計早期錯誤",
            "새 버전과의 차이만 표시",
            "後日の変更は過去の誤りに含めません",
          )}
        </b>
      )}
      {scope.rules.mode === "summary" && (
        <small>
          {t(
            "未列明细不计遗漏。覆盖数只含已确认的成员。",
            "Omitted details are allowed. Coverage includes verified members only.",
            "免交明細，覆蓋只計已確認成員。",
            "명세 생략 허용 · 확인된 항목만 집계",
            "明細の省略可。確認済みの内訳のみ集計",
          )}
        </small>
      )}
      <div className={css.row}>
        <small>
          {c.ref} ·{" "}
          {!scope.rules.citations && !hasSources
            ? t("未提供", "Not provided", "未提供", "제공되지 않음", "提示なし")
            : c[s.trace.citation]}
          {!scope.rules.citations && " · " + t("仅提示", "Advisory", "僅提示", "참고", "参考")}
        </small>
        {scope.required.must.length + scope.required.critical.length > 0 && (
          <small>
            {c.risk} · {c[s.risk]}
          </small>
        )}
      </div>
      {balance(a.total)}
      <div className={css.list}>{a.groups.map(balance)}</div>
    </section>
  );
}
const categories = [
  "covered",
  "missing",
  "wrong",
  "pending",
  "repeated",
  "added",
  "outside",
  "ambiguous",
] as const;
export function Findings({
  pair,
  scope,
  result,
  c,
  group,
  select,
  back,
}: { group?: string; select: (s?: string) => void; back: () => void } & View) {
  const { t } = c;
  const [urgent, limit] = useState(false);
  const [page, show] = useState(""),
    [filter, choose] = useState("problems"),
    [selected, pick] = useState<{ k: Side; row: BatchRow }>();
  const m = scope.manifest,
    src = details(m);
  const prior = useRef<HTMLButtonElement | null>(null);
  const focus = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (selected) focus.current?.focus();
  }, [selected]);
  const pages = distinct(src.flatMap(pagesOf));
  const groups = distinct([...src, ...pair.a.rows, ...pair.b.rows].map((x) => x.group));
  const important = (row: BatchRow) =>
    scope.required.must.includes(row.group) ||
    scope.required.critical.includes(row.id) ||
    src.some((x) => scope.required.critical.includes(x.id) && x.key === row.key && x.group === row.group);
  const onPage = (row: BatchRow, kind: string) => {
    if (!page || pagesOf(row).includes(page)) return true;
    if (kind !== "repeated") return false;
    // Trace excess occurrences only to matching source keys, never by quantity.
    return src.some(
      (r) =>
        r.key === row.key &&
        pagesOf(r).includes(page) &&
        (!["group", "both"].includes(scope.rules.key) || r.group === row.group) &&
        (!["order", "both"].includes(scope.rules.key) || r.order === row.order),
    );
  };
  const visible = (row: BatchRow, kind: string) =>
    (!urgent || important(row)) &&
    (group === undefined || group === row.group) &&
    onPage(row, kind) &&
    (filter === "all" || (filter === "problems" ? kind !== "covered" : kind === filter));
  function preview({ k, row }: { k: Side; row: BatchRow }) {
    const projection = projectCorrection(scope, pair[k], result[k], row.id);
    // Work on copies for just the affected group. No partial preview may change the full run.
    const part = (r: BatchRow) => r.group === row.group && r.kind !== "total";
    const slice = { rows: m.rows.filter(part), excluded: m.excluded.filter(part), complete: m.complete };
    const rows = pair[k].rows.filter(part);
    const related = pair[k].allocations.filter((item) =>
      item.source.some((id) => slice.rows.some((x) => x.id === id)),
    );
    const local = audit(
      slice,
      { rows, allocations: related, complete: result[k].trace.complete },
      scope.rules,
    );
    const total = batchSum(
      pair[k].rows.filter((x) => x.kind === "detail"),
      scope.rules,
    );
    const refs = result[k].trace.references.filter(
      (x) => x.expected.includes(row.id) || x.misplaced.includes(row.id) || x.supported.includes(row.id),
    );
    return (
      <aside className={css.note} data-batch-local="" ref={focus} tabIndex={-1}>
        <b>
          {c[k]} · <bdi>{label(row)}</bdi>
        </b>
        <span>
          {c.subtotal} · {amount(local.total.actual, c)}　{c.total} · {amount(total, c)}
        </span>
        <span>
          {c.ref} · {refs.map((r) => r.id + " " + c[r.status]).join(" / ") || "—"}
        </span>
        {projection && (
          <div data-batch-projection="">
            <strong>
              {t(
                "只修正本行后预计",
                "If only this item is corrected",
                "只修正本列後預計",
                "이 행만 수정할 경우",
                "この行だけを直すと",
              )}
            </strong>
            <p>
              {c.subtotal} · {amount(projection.subtotal, c)}　{c.total} · {amount(projection.total, c)}
            </p>
            <small>
              {c.ref} · {c.pending} · {projection.refs.join(" / ") || "—"}
            </small>
          </div>
        )}
        <button
          type="button"
          className="cc-link"
          data-batch-back-row=""
          onClick={() => {
            pick(undefined);
            prior.current?.focus();
          }}
        >
          {t("返回问题行", "Back to item", "返回問題列", "항목으로 돌아가기", "元の行へ戻る")}
        </button>
        <small>
          {t(
            "只复查该组、总计和相关引用。补页不能证明整表重新交付。",
            "Local review of this group, total and references only. A page cannot prove redelivery.",
            "僅複核該組、總計及相關引用，補頁不能證明整批重交。",
            "해당 그룹·합계·인용만 확인합니다. 페이지 보완은 전체 재제출이 아닙니다.",
            "対象グループと合計、参照のみ。補足ページで全体の再提出は確認できません。",
          )}
        </small>
      </aside>
    );
  }
  return (
    <section className={css.card} tabIndex={-1} data-batch-issues="">
      <div className={css.row}>
        <h4>{c.review}</h4>
        <button type="button" data-batch-return="" className="cc-link" onClick={back}>
          {c.base.back}
        </button>
      </div>
      <div className={css.grid}>
        <label>
          {c.group}
          <select
            data-batch-group=""
            value={group === undefined ? "" : String(groups.indexOf(group))}
            onChange={(e) => {
              select(e.target.value === "" ? undefined : groups[+e.target.value]);
              pick(undefined);
            }}
          >
            <option value="">{c.all}</option>
            {groups.map((g, i) => (
              <option key={g} value={i}>
                {g || "—"}
              </option>
            ))}
          </select>
        </label>
        <label>
          {c.page}
          <select
            data-batch-page=""
            value={page}
            onChange={(e) => {
              show(e.target.value);
              pick(undefined);
            }}
          >
            <option value="">{c.all}</option>
            {pages.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label>
          {t("状态", "Status", "狀態", "상태", "状態")}
          <select
            data-batch-filter=""
            value={filter}
            onChange={(e) => {
              choose(e.target.value);
              pick(undefined);
            }}
          >
            <option value="problems">{c.review}</option>
            <option value="all">{c.all}</option>
            {categories.map((k) => (
              <option key={k} value={k}>
                {c[k]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {(scope.required.critical.length > 0 || scope.required.must.length > 0) && (
        <label className={css.check}>
          <input
            type="checkbox"
            data-batch-critical-only=""
            checked={urgent}
            onChange={(e) => {
              limit(e.target.checked);
              pick(undefined);
            }}
          />
          {t(
            "只看关键行和必交小计",
            "Only required items and subtotals",
            "僅看關鍵列與必交小計",
            "필수 행 및 소계만",
            "必須行と必須小計のみ",
          )}
        </label>
      )}
      {selected && preview(selected)}
      {sides.map((k) => {
        const a = result[k].audit;
        const list = src.map((row) => ({ row, kind: causes(a, row), answer: false }));
        const reverse = (["repeated", "added", "outside", "ambiguous"] as const).flatMap((kind) =>
          pair[k].rows.filter((r) => a[kind].includes(r.id)).map((row) => ({ row, kind, answer: true })),
        );
        const rows = [...list, ...reverse].filter((x) => visible(x.row, x.kind));
        return (
          <section key={k}>
            <h4>
              {c[k]} · {rows.length}
            </h4>
            {["all", "problems"].includes(filter) &&
              [...a.groups, a.total]
                .filter(
                  (g) =>
                    g.status !== "pass" &&
                    (group === undefined || g.group === group) &&
                    (!page || src.some((x) => g.source.includes(x.id) && pagesOf(x).includes(page))) &&
                    (!urgent ||
                      scope.required.must.includes(g.group ?? "") ||
                      src.some((x) => g.source.includes(x.id) && important(x))),
                )
                .map((g) => (
                  <div key={JSON.stringify(g.group)} className={css.item}>
                    <bdi>
                      {g.group === null ? c.total : c.subtotal + " · " + g.group} · {c[g.status]}
                    </bdi>
                    <small>
                      {c.source} {amount(g.expected, c)} · {c.actual} {amount(g.actual, c)} · {c.stated}{" "}
                      {pair[k].rows
                        .filter((x) => g.claims.includes(x.id))
                        .map((x) => x.value + " " + x.unit)
                        .join(" / ") || "—"}
                    </small>
                  </div>
                ))}
            {a.collisions.length > 0 && (
              <small>
                {t(
                  "行键冲突，请改用组合键或核实重复笔数。",
                  "Resolve key collisions or confirm multiplicities.",
                  "鍵值衝突，請確認組合鍵或重複筆數。",
                  "키 충돌 또는 중복 건수를 확인하세요.",
                  "キーの衝突、または重複件数を確認してください。",
                )}
              </small>
            )}
            {equalAmountPairs(m, pair[k], a)
              .filter(({ row }) => visible(row, "missing"))
              .map(({ row, matches }) => (
                <p className={css.note} key={row.id} data-batch-offset={k}>
                  {t(
                    "同量的一漏一重，不能抵消",
                    "Equal amounts do not cancel out",
                    "同量漏交和重複不能抵銷",
                    "동일 수량도 누락과 중복은 별개",
                    "同額でも欠落と重複は別",
                  )}{" "}
                  <bdi>
                    {row.key} / {matches.map((r) => r.key).join(", ")} · {row.value} {row.unit}
                  </bdi>
                </p>
              ))}
            <div className={css.list}>
              {rows.map(({ row, kind, answer }) => (
                <div key={row.id} className={css.item}>
                  <div className={css.row}>
                    <b>{c[kind]}</b>
                    <bdi>{label(row)}</bdi>
                  </div>
                  {!answer && (
                    <small>
                      {c.page} · {pagesOf(row).join(" + ")}　{c.subtotal} · {row.group || "—"}　{c.total}
                      {result[k].members.has(row.id)
                        ? ""
                        : " · " + t("送达待核", "Check receipt", "送達待查", "수신 확인", "受信要確認")}
                    </small>
                  )}
                  {!answer &&
                    a.matches
                      .filter((x) => x.source.includes(row.id))
                      .map((x) => (
                        <small key={x.answer.join("-")}>
                          {pair[k].rows
                            .filter((r) => x.answer.includes(r.id))
                            .map(label)
                            .join(" + ")}
                        </small>
                      ))}
                  <button
                    type="button"
                    className="cc-link"
                    data-batch-fix={k + "-" + row.id}
                    onClick={(event) => {
                      prior.current = event.currentTarget;
                      pick({ k, row });
                    }}
                  >
                    {c.review}
                  </button>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </section>
  );
}
