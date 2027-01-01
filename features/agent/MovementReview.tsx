"use client";
import { useLayoutEffect, useState, useRef } from "react";
import type { BatchRow } from "./batch-types";
import type { Change, ChangeLine, MovementReport, EventStep } from "./movement-types";
import { movementWords, iso, amount, signed, type MovementWords } from "./movement-copy";
import { changed, citationState, locator, affectedGroups, scopeTotals } from "./movement-report";
import { replay, type LedgerReason } from "./movement-ledger";
import MovementJudge from "./MovementJudge";
import ui from "./BatchDesk.module.css";
import css from "./MovementDesk.module.css";

const value = (r?: BatchRow) =>
  r ? [r.key, r.group, r.order, amount(r.value, r.unit)].filter(Boolean).join(" · ") : "—";

function ItemInfo({
  report,
  line,
  c,
  proof,
  link,
}: {
  report: MovementReport;
  line: ChangeLine;
  c: MovementWords;
  proof?: string;
  link: (id: string) => void;
}) {
  const { t } = c;
  const target = locator(report, line);
  const state = citationState(report, line, proof);
  const { opening, closing } = report.ledger;
  const groups = [
    ...new Set([line.before?.group, line.after?.group, line.group].filter(Boolean)),
  ] as string[];
  return (
    <>
      <div className={css.heading}>
        <strong>{line.key}</strong>
        <b>{c.kinds[line.kind]}</b>
      </div>
      <div className={css.detail}>
        <span>
          {c.start} · <bdi>{value(line.before)}</bdi>
        </span>
        <span>
          {c.end} · <bdi>{value(line.after)}</bdi>
        </span>
      </div>
      {line.events.length > 0 && (
        <small>
          {c.timeline} · <bdi>{line.events.join(" → ")}</bdi>
        </small>
      )}
      {changed(line.kind) ? (
        <>
          <div className={css.detail}>
            <strong>{c.items}</strong>
            {groups.map((group) => (
              <span key={group}>
                {c.subtotal} · <bdi>{group}</bdi>
                {"　"}
                {amount(scopeTotals(opening.rows, group, opening.unit ?? ""), opening.unit)} →{" "}
                {report.final.complete
                  ? amount(scopeTotals(closing.rows, group, closing.unit ?? ""), closing.unit)
                  : c.unknown}
              </span>
            ))}
            <span>
              {c.total} · {amount(opening.received, opening.unit)} →{" "}
              {report.final.complete ? amount(closing.received, closing.unit) : c.unknown}
            </span>
          </div>
          <small>
            {c.ref} · {line.refs.join(" / ") || "—"} → {target ?? c.unknown}
          </small>
          {target && (
            <label>
              {t(
                "核实后填写新版本定位符",
                "After inspection, enter the new locator",
                "核實後填寫新版本定位碼",
                "확인 후 새 참조 위치 입력",
                "確認した新版の参照先を入力",
              )}
              <input
                data-mv-reference=""
                autoComplete="off"
                spellCheck={false}
                maxLength={128}
                value={proof ?? ""}
                onChange={(e) => link(e.target.value)}
              />
            </label>
          )}
        </>
      ) : (
        <small>
          {t(
            "所见对象、仓别和换算后数量一致。核验范围以本次获准的资料为限。",
            "The visible item, group and quantity agree within the reviewed sources.",
            "對象、倉別與核准單位下的數量相同，未發現相關變更。",
            "대상·그룹·환산 수량이 동일하며 관련 변경이 없습니다.",
            "対象・倉庫・確認済み数量は同じで、影響する変更はありません。",
          )}
        </small>
      )}
      <p role="status" data-mv-citation="">
        {c.citation[state]}
      </p>
    </>
  );
}
function Inspector({
  step,
  report,
  index,
  c,
  correct,
}: {
  step: EventStep;
  index: number;
  report: MovementReport;
  c: MovementWords;
  correct?: (i: number, p: string) => void;
}) {
  const { event: e } = step,
    { t } = c;
  const current = e.target || e.prev;
  const [parent, choose] = useState(current);
  const [verified, check] = useState(false);
  const [preview, look] = useState(false);
  const names = [
    ...new Set(["T0", ...report.set.events.slice(0, report.set.events.indexOf(e)).map((x) => x.id)]),
  ];
  const adjustable =
    !e.pending &&
    !report.set.orderAmbiguous &&
    e.op !== "ship" &&
    e.op !== "delete" &&
    e.op !== "revoke" &&
    step.status !== "ignored";
  return (
    <>
      <div className={css.heading}>
        <strong>
          {e.id} · {c.op[e.op]}
        </strong>
        <bdi>
          {e.key} · {e.group}
        </bdi>
      </div>
      <small>
        {c.basis} · <bdi>{e.source}</bdi> · {c.prev} {current || "—"}
      </small>
      <div className={css.detail}>
        <span>
          {t("发布", "Issued", "發布", "공개", "発行")} · {iso(e.published)}
        </span>
        <span>
          {t("生效", "Effective", "生效", "발효", "適用")} · {iso(e.at)}
        </span>
        <span>
          {t("记录的接收时间", "Recorded arrival", "記錄的接收時間", "기록된 수신 시각", "記録上の受信")} ·{" "}
          {iso(e.received)}
        </span>
        {e.proof && <bdi>{e.proof}</bdi>}
        {e.choiceReason && (
          <span>
            {t("选择理由", "Selection reason", "選擇理由", "선택 사유", "選択理由")} ·{" "}
            <bdi>{e.choiceReason}</bdi>
          </span>
        )}
        {e.qty !== undefined && (
          <span>
            {c.op[e.op]} · {amount(e.qty, e.unit)}
          </span>
        )}
        <b>
          {c.net} · {signed(step.delta, step.unit)}
        </b>
        {step.remaining !== undefined && (
          <span>
            {t("本笔剩余", "Remaining", "本筆剩餘", "잔량", "残量")} · {amount(step.remaining, step.unit)}
          </span>
        )}
      </div>
      {(e.pending || step.reason) && (
        <p role="status">{e.pending || c.reasons[step.reason as LedgerReason] || c.pending}</p>
      )}
      {correct && adjustable && !preview && (
        <>
          <label>
            {c.prev}
            <select value={parent} data-mv-parent="" onChange={(ev) => choose(ev.target.value)}>
              {!names.includes(current) && <option value={current}>{current || "—"}</option>}
              {names.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="cc-button"
            data-mv-correct=""
            disabled={current === parent}
            onClick={() => correct(index, parent)}
          >
            {t(
              "试算调整后的关联",
              "Preview revised link",
              "試算調整後的關聯",
              "연결 변경 시산",
              "関連付けを試算",
            )}
          </button>
        </>
      )}
      {step.status === "applied" &&
        step.received !== undefined &&
        report.set.complete &&
        (preview ? (
          <div className={ui.card} data-mv-preview="">
            <b>
              {t(
                "仅回看，原记录不变",
                "Read-only preview",
                "只供回看，原記錄不變",
                "읽기 전용 미리보기",
                "参照のみ。元の記録に変更なし",
              )}
            </b>
            <strong>
              {c.received} · {amount(step.received, step.unit)}
              {"　"}
              {c.transit} · {amount(step.transit, step.unit)}
            </strong>
            <div className={css.list}>
              {step.rows.map((r) => (
                <span key={r.id}>{value(r)}</span>
              ))}
            </div>
            <button type="button" className="cc-link" data-mv-live="" onClick={() => look(false)}>
              {t("结束回看", "End preview", "結束回看", "미리보기 종료", "プレビュー終了")}
            </button>
          </div>
        ) : (
          <>
            <label className={ui.check}>
              <input
                type="checkbox"
                checked={verified}
                data-mv-verified=""
                onChange={(ev) => check(ev.target.checked)}
              />
              {t(
                "已核实此时点与前置记录",
                "Verified this point and its prerequisites",
                "已核實時點及前置記錄",
                "시점 및 이전 내역 확인",
                "この時点と前提を確認済み",
              )}
            </label>
            <button
              type="button"
              className="cc-button"
              data-mv-rollback=""
              disabled={!verified}
              onClick={() => look(true)}
            >
              {t("回看此时点", "Preview this point", "回看此時點", "이 시점 보기", "この時点を表示")}
            </button>
          </>
        ))}
    </>
  );
}

type Props = {
  locale: string;
  report: MovementReport;
  trial: boolean;
  onPosition: (e: Change) => void;
  correct?: (index: number, parent: string) => void;
};
export default function MovementReview({ trial, locale, report, onPosition, correct }: Props) {
  const c = movementWords(locale),
    { t } = c;
  const { set, ledger, lines, final } = report;
  const { period } = set;
  const { closing, opening, steps } = ledger;
  const [filter, choose] = useState(period.view === "closing" ? "closing" : "changes");
  const [line, inspect] = useState<ChangeLine>();
  const [index, peek] = useState<number>();
  const [refs, link] = useState<Record<string, string>>({});
  const detail = useRef<HTMLElement>(null);
  const prior = useRef<HTMLButtonElement | null>(null);
  const step = index === undefined ? undefined : steps[index];
  useLayoutEffect(() => {
    if (line || step) detail.current?.focus();
  }, [line, step]);
  const visible = lines.filter(
    (l) =>
      filter === "all" ||
      (filter === "closing" && !!l.after) ||
      (filter === "changes" && changed(l.kind)) ||
      filter === l.kind,
  );
  const counts = (k: ChangeLine["kind"]) => lines.filter((l) => l.kind === k).length;
  const modified = lines.filter((l) => changed(l.kind));
  const groups = affectedGroups(lines);
  const keyIssue = counts("pending") > 0 || !final.complete;
  const unit = closing.unit;
  const netZero = ledger.net === "0" && !keyIssue;
  const history = period.view === "history";
  const tip = keyIssue
    ? t(
        "资料尚不完整，请核对标记项",
        "Check unresolved items before deciding",
        "資料未齊，請核對標記項",
        "미확인 항목을 먼저 검토하세요",
        "未確定項目を確認してください",
      )
    : netZero && modified.length
      ? t(
          "总量没变，明细有变动",
          "Same total, different records",
          "總量未變，明細有變動",
          "합계는 같지만 내역이 다릅니다",
          "合計は同じでも内訳に変更あり",
        )
      : !modified.length
        ? t(
            "未发现数量或对象变化",
            "No quantity or item changes",
            "未見數量或對象變動",
            "수량·대상 변경 없음",
            "数量・対象に変更なし",
          )
        : c.view[period.view];
  function back() {
    inspect(undefined);
    peek(undefined);
    prior.current?.focus();
  }
  const affected = (
    <section className={css.sheet}>
      <div className={css.heading}>
        <h4>{c.items}</h4>
        <b>
          {visible.length} / {lines.length}
        </b>
      </div>
      <label>
        {t("显示", "Show", "顯示", "표시", "表示")}
        <select
          data-mv-filter=""
          value={filter}
          onChange={(e) => {
            choose(e.target.value);
            inspect(undefined);
          }}
        >
          <option value="changes">{c.changes}</option>
          <option value="all">{c.all}</option>
          <option value="closing">{c.closing}</option>
          {(
            [
              "added",
              "removed",
              "changed",
              "restored",
              "pending",
              "activity",
              "converted",
              "display",
              "same",
            ] as const
          ).map((k) => (
            <option key={k} value={k}>
              {c.kinds[k]} · {counts(k)}
            </option>
          ))}
        </select>
      </label>
      <div className={css.rail}>
        {visible.map((l) => (
          <button
            key={l.id}
            type="button"
            className={css.item}
            data-mv-row={l.key}
            data-kind={l.kind}
            aria-pressed={l === line}
            onClick={(e) => {
              prior.current = e.currentTarget;
              inspect(l);
              peek(undefined);
              const last = steps.filter((x) => l.events.includes(x.event.id)).at(-1);
              if (last) onPosition(last.event);
            }}
          >
            <span className={css.heading}>
              <strong>
                {l.key} · {l.group || "—"}
              </strong>
              <b className={css.pill}>{c.kinds[l.kind]}</b>
            </span>
            <span>
              {amount(l.before?.value, l.before?.unit)} → {amount(l.after?.value, l.after?.unit)}
            </span>
            <small>
              {c.citation[citationState(report, l, refs[l.id])]} ·{" "}
              {l.events.join(" · ") || l.after?.id || "—"}
            </small>
          </button>
        ))}
        {!visible.length && (
          <small role="status">
            {t(
              "此范围没有对应明细",
              "No matching items",
              "此範圍沒有對應明細",
              "해당 항목 없음",
              "該当する明細はありません",
            )}
          </small>
        )}
      </div>
    </section>
  );
  const trail = (
    <section className={css.sheet}>
      <div className={css.heading}>
        <h4>{c.timeline}</h4>
        <b>{steps.length}</b>
      </div>
      {set.kind !== "changes" && <small>{c.noHistory}</small>}
      <div className={css.rail}>
        {steps.map((s, i) => (
          <button
            type="button"
            key={i}
            className={css.item}
            data-mv-step={s.event.id}
            data-kind={s.status}
            aria-pressed={i === index}
            onClick={(e) => {
              prior.current = e.currentTarget;
              peek(i);
              inspect(undefined);
              onPosition(s.event);
            }}
          >
            <span className={css.heading}>
              <strong>
                {s.event.id} · {c.op[s.event.op]}
              </strong>
              <b>{s.status === "pending" ? c.pending : signed(s.delta, s.unit)}</b>
            </span>
            <span>
              {s.event.key} · {s.event.group}
            </span>
            {s.reason || s.event.pending ? (
              <small>{s.event.pending || c.reasons[s.reason as LedgerReason] || c.pending}</small>
            ) : (
              <small>
                {c.received} {amount(s.received, s.unit)} · {c.transit} {amount(s.transit, s.unit)}
              </small>
            )}
          </button>
        ))}
      </div>
    </section>
  );
  return (
    <div data-mv-result="" tabIndex={-1} className={css.stack}>
      <div className={css.head}>
        <small>
          {c.view[period.view]} · {c.op[period.deduct]} · {t("时区", "Zone", "時區", "시간대", "時間帯")}{" "}
          {period.zone}
        </small>
        <h3 role="status">{tip}</h3>
        <div className={css.tally}>
          <div>
            <small>{c.opening}</small>
            <strong>{amount(opening.received, opening.unit)}</strong>
          </div>
          <div>
            <small>{c.net}</small>
            <strong data-mv-net="">{keyIssue ? c.unknown : signed(ledger.net, unit)}</strong>
          </div>
          <div>
            <small>
              {c.closing} · {closing.rows.length}
            </small>
            <strong data-mv-received="">{keyIssue ? c.unknown : amount(closing.received, unit)}</strong>
          </div>
          <div>
            <small>{c.transit}</small>
            <strong data-mv-transit="">{keyIssue ? c.unknown : amount(closing.transit, unit)}</strong>
          </div>
        </div>
        <small>
          {iso(period.start)} → {iso(period.end)} · UTC
        </small>
        <div className={css.heading}>
          {(["added", "removed", "changed", "restored", "pending"] as const).map((k) => (
            <span key={k}>
              {c.kinds[k]} <strong>{counts(k)}</strong>
            </span>
          ))}
        </div>
        {groups.length > 0 && (
          <small>
            {c.subtotal} · {groups.join(" / ")}
            {"　"}
            {c.total} · {c.ref}
          </small>
        )}
        {set.warnings.map((x) => (
          <span key={x} className={css.alert}>
            {x}
          </span>
        ))}
        {set.alternatives && (
          <div className={css.detail}>
            {set.alternatives.map((events, i) => {
              const candidate = replay(report.base, events, set.period);
              return (
                <span key={i}>
                  {t("可能顺序", "Possible order", "可能順序", "가능한 순서", "仮の順序")} {i + 1} ·{" "}
                  {events.map((e) => e.id).join(" → ")} · {c.received}{" "}
                  {amount(candidate.closing.received, candidate.closing.unit)}
                </span>
              );
            })}
          </div>
        )}
      </div>
      {(line || step) && (
        <aside
          ref={detail}
          tabIndex={-1}
          className={css.trail}
          data-mv-detail={line ? "" : undefined}
          data-mv-inspect={step ? "" : undefined}
        >
          {line && (
            <ItemInfo
              report={report}
              line={line}
              c={c}
              proof={refs[line.id]}
              link={(id) => link({ ...refs, [line.id]: id })}
            />
          )}
          {step && index !== undefined && (
            <Inspector key={index} c={c} index={index} step={step} report={report} correct={correct} />
          )}
          <button type="button" data-mv-back="" className="cc-link" onClick={back}>
            {c.back}
          </button>
        </aside>
      )}
      <div className={css.grid}>
        {history ? trail : affected}
        {history ? affected : trail}
      </div>
      {!trial && <MovementJudge locale={locale} report={report} />}
    </div>
  );
}
