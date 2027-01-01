"use client";
import { useState } from "react";
import type { Paper, Reply, Doubt, Resolution } from "./statement-types";
import { excerpt, updateReply } from "./statement-paper";
import type { StatementWords } from "./statement-copy";
import { amount } from "./movement-copy";
import ui from "./BatchDesk.module.css";
import css from "./StatementDesk.module.css";

function question(q: Doubt, p: Paper, c: StatementWords) {
  const { t } = c;
  const names = q.targets
    .map((id) => p.claims.find((x) => x.id === id))
    .map((x) => x?.notice || x?.fragment)
    .filter(Boolean);
  const list = Array.from(new Set(names)).join(" / ");
  switch (q.kind) {
    case "target":
      return (
        t(
          "撤回的是哪一项？",
          "Which item was withdrawn?",
          "撤回的是哪一項？",
          "어떤 항목을 철회했나요?",
          "撤回対象はどれですか？",
        ) + (list ? " " + list : "")
      );
    case "identity":
      return t(
        "这次更改对应哪笔原单和前版？",
        "Which original item and version changed?",
        "更改對應哪筆原單和前版？",
        "어느 원본과 버전이 변경됐나요?",
        "どの原票と版が変更対象ですか？",
      );
    case "scope":
      return t(
        "这句话适用于哪批、哪一期？",
        "Which batch and period does this refer to?",
        "這句話適用哪批、哪一期？",
        "해당 묶음과 기간은 무엇인가요?",
        "どの対象と期間の話ですか？",
      );
    case "time":
      return t(
        "凭证何时生效？",
        "When did this record take effect?",
        "憑證何時生效？",
        "언제 발효됐나요?",
        "発効日時はいつですか？",
      );
    case "quantity":
      return t(
        "最终确认的数量和单位是什么？",
        "Which quantity and unit are final?",
        "最後確認的數量和單位？",
        "확정 수량과 단위는 무엇인가요?",
        "確定数量と単位は何ですか？",
      );
    default:
      return (
        t(
          "应以哪份有效原件为准？",
          "Which verified original governs this?",
          "應以哪份有效原件為準？",
          "어느 원본으로 확인하나요?",
          "有効な原本はどれですか？",
        ) +
        " " +
        list
      );
  }
}
function differentOutcomes(q: Doubt) {
  const totals = new Set(q.alternatives?.flatMap((a) => (a.received === undefined ? [] : [a.received])));
  if (totals.size > 1) return true;
  const byLot = new Map<string, string>();
  for (const { detail } of q.alternatives ?? []) {
    if (!detail) continue;
    const id = JSON.stringify([detail.order, detail.group, detail.key, detail.unit]);
    if (byLot.has(id) && byLot.get(id) !== detail.value) return true;
    byLot.set(id, detail.value);
  }
  return false;
}
export function priorities(r: Resolution) {
  const rank = (q: Doubt) =>
    q.kind === "target" && differentOutcomes(q) ? 0 : q.kind === "conflict" || q.kind === "identity" ? 1 : 2;
  return [...r.doubts].sort((a, b) => rank(a) - rank(b));
}
type Props = {
  p: Paper;
  q: Doubt;
  c: StatementWords;
  r: Resolution;
  go: (id: string) => void;
  commit: (next: Paper) => void;
  index: number;
};
export function StatementQuestion({ p, q, c, r, go, commit, index }: Props) {
  const current = p.replies.find((row) => q.claims.includes(row.claim));
  const [form, set] = useState<Reply>(
    current ?? { claim: q.claims[0], effect: "defer", target: "", text: "", verified: false },
  );
  const [picked, select] = useState(q.claims);
  const ask = question(q, p, c);
  const [draft, edit] = useState(ask);
  const [unknown, unsure] = useState(false);
  const [seen, inspect] = useState(false);
  const target = q.kind === "target";
  const label = (id: string) => {
    const x = p.claims.find((row) => row.id === id);
    return [x?.fragment, x?.notice, excerpt(p, id).slice(0, 92)].filter(Boolean).join(" · ");
  };
  const choices = (ids: string[]) => (
    <>
      <option value="">{c.none}</option>
      {ids.map((id) => (
        <option key={id} value={id}>
          {label(id)}
        </option>
      ))}
    </>
  );
  const later = p.claims.filter((cl) => p.fragments.some((f) => f.id === cl.fragment && !f.early));
  const change = (value: Partial<Reply>) => set({ ...form, ...value, verified: false });
  const defer = ["neither", "defer"].includes(form.effect);
  const compare = q.alternatives ?? [];
  return (
    <section className={css.issue} data-st-doubt={q.kind} tabIndex={-1}>
      <div className={css.split}>
        <strong>
          {c.doubt} · {index + 1}
        </strong>
        <bdi>{q.keys.join(" / ")}</bdi>
      </div>
      <p>{ask}</p>
      {q.claims.map((id) => (
        <div className={css.split} key={id}>
          {target && q.claims.length > 1 && (
            <label>
              <input
                type="checkbox"
                checked={picked.includes(id)}
                onChange={(e) => select(e.target.checked ? [...picked, id] : picked.filter((k) => k !== id))}
              />
              {p.claims.find((x) => x.id === id)?.key}
            </label>
          )}
          <button type="button" data-st-go={id} className="cc-link" onClick={() => go(id)}>
            {c.go} · {label(id)}
          </button>
        </div>
      ))}
      {!!compare.length && (
        <div className={css.list} data-st-options="">
          <small>{c.options}</small>
          {compare.map((x) => (
            <div key={x.target} data-st-option={x.target}>
              <bdi>{label(x.target)}</bdi>
              <div className={css.split}>
                {x.detail && (
                  <span>
                    <bdi>{[x.detail.group, x.detail.order, x.detail.key].filter(Boolean).join(" / ")}</bdi>
                    {" · "}
                    <strong data-st-item="">{amount(x.detail.value, x.detail.unit)}</strong>
                  </span>
                )}
                <span>
                  {c.t("合计", "Total", "合計", "합계", "合計")}{" "}
                  <strong>
                    {x.received === undefined ? c.pending : amount(x.received, r.report.ledger.closing.unit)}
                  </strong>
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
      {target && !differentOutcomes(q) && (
        <small>
          {c.t(
            "仅凭现有选项无法区分数量，请补原件。",
            "These options do not distinguish quantities. Verify the original.",
            "現有選項無法區分數量，請補原件。",
            "수량을 구별할 수 없어 원본이 필요합니다.",
            "数量を区別できないため原本が必要です。",
          )}
        </small>
      )}
      <details data-st-draft="">
        <summary>{c.draft}</summary>
        <label>
          {c.doubt}
          <textarea
            rows={2}
            maxLength={800}
            data-st-question=""
            value={draft}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
      </details>
      {target && (
        <details data-st-reply="" open={seen} onToggle={(e) => inspect(e.currentTarget.open)}>
          <summary>{c.answer}</summary>
          <div className={css.stack}>
            <label>
              {c.method}
              <select
                data-st-effect=""
                value={form.effect}
                onChange={(e) => {
                  unsure(false);
                  change({ effect: e.target.value as Reply["effect"] });
                }}
              >
                {Object.entries(c.effects).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            {!defer && (
              <>
                <label>
                  {c.targets}
                  <select
                    data-st-target=""
                    value={form.target}
                    onChange={(e) => change({ target: e.target.value })}
                  >
                    {choices(q.targets)}
                  </select>
                </label>
                <label>
                  {c.via}
                  <select
                    data-st-via=""
                    value={form.via ?? ""}
                    onChange={(e) =>
                      change({ via: e.target.value || undefined, text: excerpt(p, e.target.value) })
                    }
                  >
                    {choices(later.map((x) => x.id))}
                  </select>
                </label>
                <label>
                  {c.requires}
                  <select
                    data-st-requires=""
                    value={form.requires ?? ""}
                    onChange={(e) => change({ requires: e.target.value || undefined })}
                  >
                    {choices([...new Set(r.links.map((x) => x.claim))])}
                  </select>
                </label>
                <label>
                  {c.answer}
                  <textarea
                    value={form.text}
                    rows={2}
                    maxLength={2048}
                    data-st-answer=""
                    onChange={(e) => change({ text: e.target.value })}
                  />
                </label>
                <label className={ui.check}>
                  <input
                    type="checkbox"
                    data-st-verify=""
                    checked={form.verified}
                    onChange={(e) => set({ ...form, verified: e.target.checked })}
                  />
                  {c.confirmed}
                </label>
              </>
            )}
            <button
              className="cc-button"
              type="button"
              data-st-confirm=""
              disabled={!picked.length || (!defer && (!form.verified || !form.target || !form.text.trim()))}
              onClick={() => {
                if (defer) {
                  unsure(true);
                }
                const next = picked.reduce(
                  (v, claim) =>
                    updateReply(
                      v,
                      defer
                        ? { claim, effect: form.effect, target: "", text: "", verified: false }
                        : { ...form, claim },
                    ),
                  p,
                );
                commit(next);
              }}
            >
              {defer ? c.effects[form.effect] : c.apply}
            </button>
            {unknown && <small role="status">{c.pending}</small>}
          </div>
        </details>
      )}
    </section>
  );
}
