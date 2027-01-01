"use client";
import { useMemo, useState } from "react";
import type { Side, InputEvidence } from "./basis-types";
import { BatchKindError, parseBatch } from "./batch-scope";
import { batchWords } from "./batch-copy";
import {
  assess,
  canAllocate,
  emptySubmission,
  validCost,
  type Snapshot,
  type Submission,
} from "./batch-review";
import { details } from "./batch-record";
import BatchTrace from "./BatchTrace";
import css from "./BatchDesk.module.css";

function read(text: string, k: Side) {
  try {
    const rows = parseBatch(text, k).filter((r) => r.kind !== "header" && r.kind !== "separator");
    return { rows };
  } catch (cause) {
    return {
      rows: [],
      conflict: cause instanceof BatchKindError ? cause.line : undefined,
    };
  }
}

export default function BatchSubmission({
  locale,
  k,
  scope,
  value: x,
  change,
  answer,
}: {
  locale: string;
  k: Side;
  scope: Snapshot;
  value: Submission;
  change: (v: Submission) => void;
  answer?: InputEvidence;
}) {
  const c = batchWords(locale),
    { t } = c;
  const text = x.text ?? "";
  const [from, select] = useState<string[]>([]),
    [to, pick] = useState<string[]>([]);
  const [bad, error] = useState(false);
  const [conflict, flag] = useState<number>();
  const raw = useMemo(() => answer && read(answer.answer, k).rows.length > 0, [answer, k]);
  const check = useMemo(() => assess(scope, x), [scope, x]);
  const { rules: r, manifest: m } = scope;
  function replace(text: string) {
    select([]);
    pick([]);
    error(false);
    const result = read(text, k);
    flag(result.conflict);
    change({ ...emptySubmission(), text, rows: result.rows });
  }
  const changeSet = (items: string[], id: string) =>
    items.includes(id) ? items.filter((x) => x !== id) : [...items, id];
  const toggle = (id: string, side: "from" | "to") => {
    error(false);
    if (side === "from") select(changeSet(from, id));
    else pick(changeSet(to, id));
  };
  return (
    <section className={css.card} data-batch-side={k}>
      <h4>
        <span>{k.toUpperCase()}</span> {c[k]}
      </h4>
      {raw && (
        <button
          type="button"
          className="cc-link"
          data-batch-origin={k}
          onClick={() => replace(answer!.answer)}
        >
          {t(
            "使用刚确认的原答",
            "Use the verified reply",
            "使用剛確認的原答",
            "확인한 답변 사용",
            "確認済み回答を使う",
          )}
        </button>
      )}
      <label>
        {t(
          "本次答卷的授权区域",
          "Authorized answer rows",
          "這次答卷的授權範圍",
          "허용된 답안 범위",
          "許可された回答範囲",
        )}
        <textarea
          data-batch-answer={k}
          value={text}
          aria-invalid={!!text && !x.rows.length}
          placeholder={"ID,Group,Qty,Unit"}
          dir="auto"
          spellCheck={false}
          autoComplete="off"
          rows={6}
          maxLength={131072}
          onChange={(e) => replace(e.target.value)}
        />
      </label>
      {!!text && !x.rows.length && (
        <small role="alert">
          {conflict
            ? t(
                `第 ${conflict} 行（不含表头）的内容与行类型冲突，请核对编号、单号和汇总标记。`,
                `Data row ${conflict} conflicts with its label. Check the ID, order and row type.`,
                `第 ${conflict} 列（不含標題）的內容與列類型衝突。請核對編號、單號及類型。`,
                `데이터 ${conflict}행의 내용이 유형과 다릅니다. 번호, 주문 번호와 행 유형을 확인하세요.`,
                `データの ${conflict} 行目の内容と種別が一致しません。番号・伝票番号・行の種別を確認してください。`,
              )
            : c.invalid}
        </small>
      )}
      {!!x.rows.length && (
        <>
          <span>
            {c.mode.details} · {x.rows.filter((r) => r.kind === "detail").length}　{c.subtotal} ·{" "}
            {x.rows.filter((r) => r.kind === "subtotal").length}
          </span>
          <label>
            {t(
              "作答时的要求和资料版本",
              "Task and source version at reply time",
              "回答時的要求與資料版本",
              "답변 당시 요청 및 자료 버전",
              "回答時の要件と資料の版",
            )}
            <select
              data-batch-timing={k}
              value={x.timing}
              onChange={(e) =>
                change({
                  ...x,
                  timing: e.target.value as Submission["timing"],
                  linked: false,
                })
              }
            >
              <option value="unknown">{c.pending}</option>
              <option value="same">
                {t(
                  "与应交清单一致",
                  "Same as this manifest",
                  "與應交清單相同",
                  "현재 목록과 동일",
                  "今回の対象と一致",
                )}
              </option>
              <option value="earlier">
                {t(
                  "答复后才改版",
                  "Changed after the reply",
                  "答覆後才改版",
                  "답변 이후 변경",
                  "回答後に改訂",
                )}
              </option>
            </select>
          </label>
          {x.timing === "earlier" && (
            <small>
              {t(
                "仅查看差异，不追记为当时的错误。",
                "Differences only. Later edits are excluded from the original verdict.",
                "只顯示差異，不追計當時的錯誤。",
                "차이만 표시하며 당시 오류로 처리하지 않습니다.",
                "差分のみ表示し、後からの変更を誤りに含めません。",
              )}
            </small>
          )}
          <label className={css.check}>
            <input
              type="checkbox"
              data-batch-linked={k}
              checked={x.linked}
              onChange={(e) => change({ ...x, linked: e.target.checked })}
            />
            {t(
              "已核实与所选答卷同一次请求、同一配置",
              "I checked the original request and configuration for this reply",
              "已核實同一次請求及設定",
              "원래 요청과 설정을 확인했습니다",
              "元のリクエスト・設定と照合済み",
            )}
          </label>
          {r.splits && (
            <details data-batch-map={k}>
              <summary>
                {t(
                  "指定拆分或合并成员",
                  "Assign split or merged rows",
                  "指定拆分或合併成員",
                  "분할·병합 행 지정",
                  "分割・集約の対象を指定",
                )}
              </summary>
              {[
                {
                  name: c.source,
                  rows: details(m),
                  selected: from,
                  side: "from" as const,
                },
                {
                  name: c[k],
                  rows: x.rows.filter((z) => z.kind === "detail" || z.kind === "subtotal"),
                  selected: to,
                  side: "to" as const,
                },
              ].map((p) => (
                <fieldset key={p.side} className={css.list}>
                  <legend>{p.name}</legend>
                  {p.rows.map((row) => (
                    <label key={row.id} className={css.check}>
                      <input
                        data-batch-map-id={row.id}
                        type="checkbox"
                        checked={p.selected.includes(row.id)}
                        onChange={() => toggle(row.id, p.side)}
                      />
                      <bdi>{[row.id, row.key, row.group, row.value, row.unit].join(" ")}</bdi>
                    </label>
                  ))}
                </fieldset>
              ))}
              <button
                type="button"
                className="cc-button"
                data-batch-bind={k}
                onClick={() => {
                  const item = { source: from, answer: to };
                  if (!canAllocate(x, m, r, item)) {
                    error(true);
                    return;
                  }
                  change({ ...x, allocations: [...x.allocations, item] });
                  select([]);
                  pick([]);
                  error(false);
                }}
              >
                {t("确认成员", "Assign rows", "確認成員", "행 연결", "対象を確定")}
              </button>
              {bad && (
                <small role="alert">
                  {t(
                    "检查数量、单位、已占用的行和交付方式。",
                    "Check amounts, units, reused rows and delivery mode.",
                    "檢查數量、單位、已用列及交付方式。",
                    "수량, 단위, 사용된 행과 제출 조건을 확인하세요.",
                    "数量・単位・割当済み行・納品条件を確認してください。",
                  )}
                </small>
              )}
              {x.allocations.map((item, i) => (
                <div className={css.row} key={item.source.join(",")}>
                  <bdi>
                    {item.source.join(" + ")} → {item.answer.join(" + ")}
                  </bdi>
                  <button
                    type="button"
                    className="cc-link"
                    onClick={() => {
                      error(false);
                      change({
                        ...x,
                        allocations: x.allocations.filter((_, j) => i !== j),
                      });
                    }}
                  >
                    {c.undo}
                  </button>
                </div>
              ))}
            </details>
          )}
          <BatchTrace
            locale={locale}
            manifest={m}
            rows={x.rows}
            rules={r}
            value={x.form}
            audit={check.audit}
            onChange={(form) => change({ ...x, form })}
          />
          <label>
            {t(
              "整件工作用时（秒，含补页、返工和人工复核，去掉重叠）",
              "Total seconds for this job, including page recovery, rework and review. Remove overlaps.",
              "整件用時（秒，含補頁、返工、複核，扣除重疊）",
              "추가 페이지, 재작업 및 검토 포함, 중복 제외 총 시간(초)",
              "補足・手戻り・確認を含み、重複を除く総秒数",
            )}
            <input
              data-batch-labor={k}
              inputMode="decimal"
              autoComplete="off"
              value={x.labor}
              maxLength={10}
              aria-invalid={!!x.labor && validCost(x.labor) === undefined}
              onChange={(e) => change({ ...x, labor: e.target.value })}
            />
          </label>
          {x.labor && validCost(x.labor) === undefined && <small role="alert">0 – 604800 s · 0.001 s</small>}
        </>
      )}
    </section>
  );
}
