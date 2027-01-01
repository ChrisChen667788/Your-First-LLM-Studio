"use client";
import { useLayoutEffect, useRef, useState } from "react";
import BatchScope from "./BatchScope";
import BatchWork from "./BatchWork";
import type { Note } from "./basis-record";
import type { AnswerPair } from "./basis-types";
import { defaultRules, type Manifest, type BatchRules } from "./batch-types";
import {
  details,
  scopes,
  manifestKey,
  reconnect,
  revokedScope,
  type Progress,
  type BatchCarry,
} from "./batch-record";
import { versionChanges, type Snapshot } from "./batch-review";
import { batchWords } from "./batch-copy";
import css from "./BatchDesk.module.css";

type Props = {
  locale: string;
  binding: string;
  note: Note;
  sample: boolean;
  answers?: AnswerPair;
  forgetReplies: () => void;
  busy: boolean;
  origin: { branch: number[]; job: number; draft: number; object: string; field: string };
  save: (value?: Progress, carry?: BatchCarry) => boolean;
  back: () => void;
};
const toggle = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
export default function BatchDesk({
  locale,
  binding,
  note,
  sample,
  answers,
  forgetReplies,
  busy,
  origin,
  save,
  back,
}: Props) {
  const c = batchWords(locale),
    { t } = c;
  const [phase, move] = useState<"start" | "source" | "rules" | "work">("start");
  const [snap, set] = useState<Snapshot>(() => ({
    manifest: { rows: [], excluded: [], complete: false },
    rules: note.batch
      ? {
          ...defaultRules(),
          key: note.batch.key,
          mode: note.batch.mode,
          precision: note.batch.precision,
          citations: note.batch.citations,
          splits: note.batch.splits,
          rounding: note.batch.rounding,
        }
      : defaultRules(),
    required: { critical: [], must: [] },
  }));
  const [old, retain] = useState<{ manifest: Manifest; report: string }>();
  const [restored, restore] = useState<ReturnType<typeof reconnect>>();
  const [discarded, discard] = useState(false);
  const [bad, warn] = useState(false),
    [loading, wait] = useState(false),
    [override, allow] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const seq = useRef(0);
  useLayoutEffect(() => {
    title.current?.focus();
  }, [phase]);
  useLayoutEffect(() => {
    const id = seq;
    return () => {
      id.current++;
    };
  }, []);
  const { manifest: m, rules: r, required: req } = snap;
  const refresh = (patch: Partial<BatchRules>) => set({ ...snap, rules: { ...r, ...patch } });
  const prev = note.batch;
  async function receive(m: Manifest) {
    const id = ++seq.current;
    wait(true);
    warn(false);
    try {
      const key = await manifestKey(binding, note, m);
      if (seq.current !== id) return;
      const found = reconnect(m, key, prev);
      restore(found);
      discard(false);
      allow(false);
      set({
        manifest: m,
        rules: { ...r, duplicates: [] },
        required: { critical: found?.critical ?? [], must: found?.must ?? [] },
      });
      move("rules");
    } catch {
      if (seq.current === id) warn(true);
    } finally {
      if (seq.current === id) wait(false);
    }
  }
  function revoke(page: string) {
    const { remaining } = revokedScope(m, page);
    if (!save()) {
      warn(true);
      return;
    }
    restore(undefined);
    retain(undefined);
    forgetReplies();
    discard(true);
    allow(false);
    set({ manifest: remaining, rules: { ...r, duplicates: [] }, required: { critical: [], must: [] } });
    move("rules");
  }
  const groups = scopes(m),
    rows = details(m);
  const repeats = new Map<string, number>();
  const code = (row: (typeof rows)[number]) =>
    JSON.stringify([
      row.key,
      r.key === "group" || r.key === "both" ? row.group : null,
      r.key === "order" || r.key === "both" ? row.order : null,
    ]);
  for (const row of rows) repeats.set(code(row), (repeats.get(code(row)) ?? 0) + 1);
  const delta = old && phase !== "source" ? versionChanges(old.manifest, m) : undefined;
  const issue = !!prev && !restored && !discarded;
  const requirements = (
    <label>
      {c.rules}
      <select
        data-batch-mode=""
        value={r.mode}
        onChange={(e) => refresh({ mode: e.target.value as BatchRules["mode"] })}
      >
        {Object.entries(c.mode).map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className={css.root} data-batch-desk="">
      <div className={css.row}>
        <h3 tabIndex={-1} ref={title}>
          {c.title}
        </h3>
        <button type="button" className="cc-link" data-batch-close="" onClick={back}>
          {c.base.cancel}
        </button>
      </div>
      <div className={css.trail}>
        <span>
          #{origin.job || c.base.extra} · {c.base.drafts} #{origin.draft} · {note.field + 1}
        </span>
        <bdi>{[origin.object, origin.field].filter(Boolean).join(" / ")}</bdi>
        <span>
          {c.a} · {c.b} {sample && " · " + c.base.sample}
        </span>
      </div>
      {(phase === "rules" || phase === "work") && (
        <details className={css.card} data-batch-source="">
          <summary>
            {c.source} · {rows.length} · {groups.length} {c.group}
          </summary>
          <div className={css.list}>
            {m.pageIndex?.map((p) => (
              <small key={p.page}>
                <bdi>{[p.page, p.table, c.page + " " + p.number].join(" · ")}</bdi>
              </small>
            ))}
            {m.rows.map((x) => (
              <bdi key={x.id}>
                {[
                  x.id,
                  x.pages?.join(" + "),
                  x.group,
                  x.kind === "detail"
                    ? x.key
                    : x.kind === "subtotal"
                      ? c.subtotal
                      : x.kind === "total"
                        ? c.total
                        : x.kind === "carry"
                          ? t("结转", "Carry forward", "結轉", "이월", "繰越")
                          : "",
                  x.order,
                  x.value,
                  x.unit,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </bdi>
            ))}
          </div>
        </details>
      )}
      {phase === "start" && (
        <>
          <p>
            {t(
              "目前只核对了这一项。请另选获准使用的原表范围，两份答卷将共用这份清单。",
              "Only this item has been checked. Select authorized source rows for both replies.",
              "目前只核對這一項。請另選已授權的原表範圍，兩份答卷共用清單。",
              "현재 한 항목만 확인했습니다. 두 답안에 공통으로 적용할 허용된 원본 범위를 선택하세요.",
              "照合済みはこの項目のみ。両回答に共通の、許可された元資料の範囲を選んでください。",
            )}
          </p>
          {prev && (
            <small data-batch-progress="">
              {c.pending} · {prev.pending.length}
              {"　"}
              {t(
                "重新选择原件后核对成员和答卷",
                "Reopen the originals to check membership and both replies",
                "重選原件再核對成員及答卷",
                "원본을 다시 선택해 구성과 답안 확인",
                "原本を再選択して内訳と回答を再照合",
              )}
            </small>
          )}
          {requirements}
          <div className={css.row}>
            <button type="button" className="cc-primary" data-batch-start="" onClick={() => move("source")}>
              {t("选择应交范围", "Choose source rows", "選擇應交範圍", "원본 범위 선택", "対象範囲を選択")}
            </button>
          </div>
        </>
      )}
      {old && (
        <details className={css.card} data-batch-history="">
          <summary>
            {t(
              "上次对照，仅供查阅",
              "Previous comparison · read only",
              "上次對照，僅供查閱",
              "이전 비교 · 읽기 전용",
              "前回の比較・参照のみ",
            )}
          </summary>
          <pre>{old.report}</pre>
          {delta && (
            <>
              {[
                [t("旧版独有", "Previous only", "舊版獨有", "이전 버전만", "旧版のみ"), delta.deleted],
                [t("新版独有", "New only", "新版獨有", "새 버전만", "新版のみ"), delta.added],
              ].map(([label, items]) => (
                <p key={String(label)}>
                  {String(label)} ·{" "}
                  {(items as typeof rows)
                    .map((x) => [x.group, x.key, x.value, x.unit].join(" "))
                    .join(" / ") || "—"}
                </p>
              ))}
            </>
          )}
        </details>
      )}
      {phase === "source" && (
        <fieldset className={css.plain} disabled={loading}>
          <BatchScope locale={locale} onApply={receive} />
        </fieldset>
      )}
      {phase === "rules" && (
        <>
          {discarded && (
            <small role="status">
              {t(
                "已清除相关页和旧答。留存的分组只能局部核对。",
                "Page and prior replies cleared. Remaining groups are for partial review.",
                "已清除相關頁及舊答，其餘群組只供局部核對。",
                "관련 페이지와 답변 삭제됨. 남은 그룹은 부분 검토용입니다.",
                "該当ページと回答を消去。残ったグループは部分照合のみです。",
              )}
            </small>
          )}
          <div className={css.row}>
            <h4>
              {c.rules} · {c.source} {rows.length} · {m.complete ? c.all : c.pending}
            </h4>
            <button type="button" data-batch-reselect="" className="cc-link" onClick={() => move("source")}>
              {t("重新选取", "Reselect", "重新選取", "다시 선택", "選び直す")}
            </button>
          </div>
          {requirements}
          {issue && (
            <label className={css.check}>
              <input
                type="checkbox"
                data-batch-different=""
                checked={override}
                onChange={(e) => allow(e.target.checked)}
              />
              {t(
                "范围或内容已改变，建立新对照，不沿用旧判断",
                "Source or range changed. Start a separate comparison.",
                "範圍或內容有變，獨立核對",
                "범위 또는 내용 변경 · 새 비교 시작",
                "内容・範囲が異なるため新たに照合",
              )}
            </label>
          )}
          {restored && (
            <small data-batch-restored="" role="status">
              {c.pending} · {restored.pending.join(" / ") || "—"}　{c.group} · {restored.active ?? "—"}
            </small>
          )}
          <div className={css.grid}>
            <label>
              {c.key}
              <select
                data-batch-key=""
                value={r.key}
                onChange={(e) => refresh({ key: e.target.value as BatchRules["key"], duplicates: [] })}
              >
                {Object.entries(c.keys).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {c.precision}
              <select
                data-batch-precision=""
                value={r.precision}
                onChange={(e) => refresh({ precision: Number(e.target.value) })}
              >
                {Array.from({ length: 13 }, (_, n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label>
              {c.rounding}
              <select
                data-batch-rounding=""
                value={r.rounding}
                onChange={(e) => refresh({ rounding: e.target.value as BatchRules["rounding"] })}
              >
                {Object.entries(c.rounds).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <small>
            {t(
              "退货用负数，空白保持未知。按组核对单位，不跨币种合计。",
              "Use negative values for returns. Blanks stay unknown. Do not mix units or currencies.",
              "退貨填負數，空白保留未知。單位或幣別不同不加總。",
              "반품은 음수, 빈 값은 미확인입니다. 단위·통화가 다르면 합산하지 않습니다.",
              "返品は負数、空欄は未確認。異なる単位・通貨は合算しません。",
            )}
          </small>
          <label className={css.check}>
            <input
              type="checkbox"
              data-batch-splits=""
              checked={r.splits}
              onChange={(e) => refresh({ splits: e.target.checked })}
            />
            {c.allow}
          </label>
          <label className={css.check}>
            <input
              type="checkbox"
              data-batch-cites=""
              checked={r.citations}
              onChange={(e) => refresh({ citations: e.target.checked })}
            />
            {c.refs}
          </label>
          {rows.some((x) => repeats.get(code(x))! > 1) && (
            <section className={css.note}>
              <b>
                {t(
                  "相同编号出现多次。先补充仓别或单号，仅确认真实的重复明细。",
                  "Resolve key collisions first. Confirm each legitimate repeat.",
                  "編號重複，先補倉別或單號，再確認真實重複。",
                  "그룹·주문 번호를 확인한 후 실제 중복 행을 선택하세요.",
                  "重複する番号はグループ・伝票で区別し、正当な重複行のみ確認してください。",
                )}
              </b>
              {rows
                .filter((x) => repeats.get(code(x))! > 1)
                .map((x) => (
                  <label className={css.check} key={x.id}>
                    <input
                      type="checkbox"
                      data-batch-duplicate={x.id}
                      checked={r.duplicates.includes(x.id)}
                      onChange={() => refresh({ duplicates: toggle(r.duplicates, x.id) })}
                    />
                    <bdi>{[x.id, x.key, x.group, x.order, x.value, x.unit].join(" ")}</bdi>
                  </label>
                ))}
            </section>
          )}
          <details className={css.card} data-batch-required="">
            <summary>
              {c.required} · {req.critical.length + req.must.length}
            </summary>
            <div className={css.list}>
              {rows.map((x) => (
                <label className={css.check} key={x.id}>
                  <input
                    type="checkbox"
                    data-batch-critical={x.id}
                    checked={req.critical.includes(x.id)}
                    onChange={() =>
                      set({ ...snap, required: { ...req, critical: toggle(req.critical, x.id) } })
                    }
                  />
                  <bdi>{[x.id, x.key, x.group, x.order, x.value, x.unit].join(" ")}</bdi>
                </label>
              ))}
              {groups.map((g) => (
                <label className={css.check} key={g}>
                  <input
                    type="checkbox"
                    data-batch-must={g}
                    checked={req.must.includes(g)}
                    onChange={() => set({ ...snap, required: { ...req, must: toggle(req.must, g) } })}
                  />
                  {c.subtotal} · <bdi>{g || "—"}</bdi>
                </label>
              ))}
            </div>
          </details>
          <button
            type="button"
            className="cc-primary"
            data-batch-freeze=""
            disabled={issue && !override}
            onClick={() => move("work")}
          >
            {t(
              "对两侧应用同一清单",
              "Apply this list to both replies",
              "兩側套用同一清單",
              "두 답안에 같은 목록 적용",
              "両回答に同じ一覧を適用",
            )}
          </button>
        </>
      )}
      {phase === "work" && (
        <BatchWork
          locale={locale}
          scope={snap}
          branch={origin.branch}
          sample={sample}
          answers={discarded ? undefined : answers}
          busy={busy}
          note={note}
          binding={binding}
          save={save}
          initial={restored?.active}
          restart={(report) => {
            retain({ manifest: m, report });
            move("rules");
          }}
          revoke={revoke}
        />
      )}
      {bad && <small role="alert">{c.error}</small>}
    </section>
  );
}
