"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { crossCopy } from "./crossover-copy";
import { prepareWeek, challenge, bindTasks, type Incident } from "./crossover-decision";
import { compareWeek } from "./crossover-math";
import type { Task, Week, Overhead } from "./crossover-types";
import { CrossoverWork } from "./CrossoverWork";
import { AdoptionChecklist } from "./AdoptionChecklist";
import { CrossoverCosts, NumberBox } from "./CrossoverCosts";
import { CrossoverFollow } from "./CrossoverFollow";
import { CrossoverReport } from "./CrossoverReport";
import css from "./Continuation.module.css";
import ui from "./Crossover.module.css";

type Props = { locale: string; incident?: Incident; scope?: string };
type Scenario = {
  checks?: import("./adoption-types").Check[];
  exception?: import("./workload-trial").Exception;
  week: Week;
  name: string;
  locked: boolean;
  version: number;
  sample: boolean;
};
export default function CrossoverDesk({ locale, incident, scope }: Props) {
  const c = crossCopy(locale),
    t = c.t;
  const labels = {
    ticket: c.incident,
    routine: c.routine,
    content: c.body,
    checks: (incident?.rules ?? (["quantity", "hold", "claim"] as const)).map((k) =>
      k === "hold"
        ? c.risk.proposal
        : k === "claim"
          ? c.risk.unsupported
          : t("数量准确", "Correct count", "數量正確", "수량 정확", "正確な数量"),
    ),
  };
  const [v, update] = useState<Scenario>(() => ({
    week: prepareWeek(labels, incident),
    name: incident?.candidate || "B",
    locked: false,
    version: 1,
    sample: !!incident?.demo,
  }));
  const [before, remember] = useState<Scenario>();
  const [timeline, apply] = useState<Overhead>();
  const [draft, edit] = useState(v.week.tasks),
    [selected, choose] = useState(v.week.selected);
  const [name, rename] = useState(v.name);
  const [valid, permit] = useState(true);
  const [page, show] = useState(0);
  const [revision, reset] = useState(0);
  const { week: w, locked, sample } = v;
  const pending = useRef<string>();
  const region = useRef<HTMLElement>(null);
  function move(index: number, id = "") {
    pending.current = id;
    show(index);
  }
  useLayoutEffect(() => {
    if (pending.current === undefined) return;
    const key = pending.current;
    pending.current = undefined;
    const current = region.current?.querySelector<HTMLElement>('[data-stage="' + page + '"]');
    const detail =
      key &&
      Array.from(current?.querySelectorAll<HTMLDetailsElement>("details[data-match]") ?? []).find(
        (el) => el.dataset.match === key,
      );
    if (detail) {
      detail.open = true;
      detail.querySelector("summary")?.focus();
    } else current?.focus();
  }, [page, revision, locked]);
  function open(next: Scenario, step: number, keep = true) {
    if (keep) remember({ ...v, week: effective });
    else remember(undefined);
    update(next);
    edit(next.week.tasks);
    choose(next.week.selected);
    rename(next.name);
    apply(undefined);
    permit(true);
    reset((n) => n + 1);
    move(step);
  }
  function change(work: Task[], ok: boolean) {
    edit(work);
    permit(ok);
    if (!work.some((t) => t.id === selected)) choose(work.find((t) => !t.fixed)?.id ?? work[0]?.id ?? "");
  }
  const ready =
    valid &&
    !!name.trim() &&
    draft.some((t) => t.id === selected) &&
    !draft.some((x) => x.baseline.trim() === name.trim()) &&
    [w.setup, w.minimum, w.maxReviews].every((n) => n >= 0 && n <= 604800) &&
    Number.isInteger(w.maxReviews) &&
    Number.isInteger(w.weeks) &&
    w.weeks >= 1 &&
    w.weeks <= 520;
  function freeze() {
    if (!ready) return;
    let week = bindTasks(w, draft, selected, v.name !== name.trim());
    if (incident && !week.partialOnly) {
      week = {
        ...week,
        matches: week.matches.map((row) => {
          if (row.id !== "incident") return row;
          const sameA = draft.find((task) => task.incident)?.baseline === (incident.current || "A");
          const sameB = name.trim() === (incident.candidate || "B");
          const attach = (k: "a" | "b", same: boolean) => ({
            ...row[k],
            risks: [
              ...new Set([...row[k].risks, ...(same ? (k === "a" ? incident.before : incident.after) : [])]),
            ],
          });
          return {
            ...row,
            a: attach("a", sameA),
            b: attach("b", sameB),
            cause: sameA && sameB ? incident.cause : ("unknown" as const),
          };
        }),
      };
    }
    update({ ...v, week, name: name.trim(), locked: true });
    move(1);
  }
  const effective = timeline ? { ...w, overhead: { ...w.overhead, some: timeline } } : w;
  const result = locked && page >= 2 ? compareWeek(effective) : undefined;
  const set = (week: Week) => update({ ...v, week });
  const fields = [
    ["weeks", c.horizon],
    ["setup", c.cost + " (s)"],
    ["minimum", c.minimum + " (s)"],
    ["maxReviews", c.limit],
  ] as const;
  return (
    <section ref={region} className={css.study} data-cross-desk="">
      <div className={ui.kv}>
        <strong data-cross-version={v.version}>
          {sample ? c.sample : t("本机试算", "Local scenario", "本機試算", "로컬 시나리오", "ローカル試算")} ·{" "}
          {v.version}
        </strong>
        <div className={ui.actions}>
          {locked && !v.week.partialOnly && (
            <button
              className="cc-link"
              type="button"
              data-cross-fork=""
              onClick={() => open({ ...v, version: v.version + 1, locked: false }, 0)}
            >
              {c.newVersion}
            </button>
          )}
          {before && (
            <button
              className="cc-link"
              type="button"
              data-cross-undo=""
              onClick={() => open(before, before.locked ? 2 : 0, false)}
            >
              {c.undo}
            </button>
          )}
        </div>
      </div>
      <div className={ui.nav} role="group" aria-label={c.title}>
        {c.steps.map((title, i) => (
          <button
            key={i}
            type="button"
            aria-current={page === i ? "step" : undefined}
            disabled={i > 0 && !locked}
            data-cross-step={i}
            onClick={() => move(i)}
          >
            <b>{i + 1}</b>
            {title}
          </button>
        ))}
      </div>
      <section hidden={page !== 0} className={css.study} data-stage="0" tabIndex={-1}>
        <div className={ui.feature}>
          <h3>
            {t(
              "换模型能省下多少时间？",
              "Is switching worth the time?",
              "換模型能省下多少時間？",
              "모델을 바꾸면 얼마나 절약될까요?",
              "モデル変更でどれだけ時間を節約できる？",
            )}
          </h3>
          <p>
            {t(
              "按一周完成的工作计数。先固定要求，再比较三种用法。这里不会调用或切换模型。",
              "Count jobs in a week. Lock the criteria before comparing options. No models are run or switched here.",
              "按一週完成的工作計數。先固定要求，再比較三種用法。不呼叫或切換模型。",
              "주간 작업을 기준으로 조건을 고정한 뒤 비교합니다. 모델을 실행하거나 교체하지 않습니다.",
              "週の仕事量と条件を固定して比較します。モデルは実行・変更しません。",
            )}
          </p>
          {incident && (
            <strong data-cross-case="">
              {t(
                "四格答卷只代表一次故障。请另填实际频次。",
                "Four cells describe one incident. Enter the real frequency.",
                "四格只代表一次故障，請另填實際頻次。",
                "네 칸은 한 사건입니다. 실제 빈도를 입력하세요.",
                "4 セルは 1 件の障害です。実際の頻度を入力してください。",
              )}
            </strong>
          )}
          {!incident && !sample && !locked && v.version === 1 && (
            <button
              type="button"
              className="cc-button"
              data-cross-demo=""
              onClick={() =>
                open(
                  {
                    week: prepareWeek(labels, undefined, true),
                    name: "B",
                    version: 1,
                    locked: false,
                    sample: true,
                  },
                  0,
                )
              }
            >
              {t(
                "试算 12 次短文整理和 1 次工单",
                "Try 12 edits and one ticket",
                "試算 12 次短文整理和 1 次工單",
                "짧은 글 12건과 티켓 1건 예시",
                "短文 12 件とチケット 1 件で試す",
              )}
            </button>
          )}
        </div>
        <CrossoverWork key={revision} locale={locale} tasks={draft} locked={locked} onChange={change} />
        <fieldset className={css.box} disabled={locked}>
          <legend>{t("比较条件", "Comparison criteria", "比較條件", "비교 조건", "比較条件")}</legend>
          <div className={css.columns}>
            <label>
              {c.candidate}
              <input
                value={name}
                data-cross-candidate=""
                maxLength={140}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
            <label>
              {c.scope}
              <select value={selected} data-cross-target="" onChange={(e) => choose(e.target.value)}>
                {draft.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                    {x.fixed ? " · " + c.reasons.fixed : ""}
                  </option>
                ))}
              </select>
            </label>
            {fields.map(([id, label]) => (
              <NumberBox
                key={id}
                id={id}
                label={label}
                value={w[id]}
                integer={id === "weeks" || id === "maxReviews"}
                min={id === "weeks" ? 1 : 0}
                max={id === "weeks" ? 520 : 604800}
                onChange={(n) => set({ ...w, [id]: n })}
              />
            ))}
          </div>
        </fieldset>
        {!ready && !locked && (
          <p role="status">
            {t(
              "检查清单、范围和模型名。候选应区别于当前配置。",
              "Check entries and bounds. Choose a different candidate.",
              "檢查清單、範圍與名稱。候選須不同於目前設定。",
              "범위와 항목을 확인하고 다른 후보를 선택하세요.",
              "一覧と範囲を確認し、異なる候補を指定してください。",
            )}
          </p>
        )}
        <button
          type="button"
          className="cc-primary"
          data-cross-lock=""
          disabled={!locked && !ready}
          onClick={() => (locked ? move(1) : freeze())}
        >
          {locked
            ? c.steps[1]
            : t(
                "锁定清单，核对成本",
                "Lock list and check costs",
                "鎖定清單，核對成本",
                "목록 확정 후 비용 확인",
                "一覧を固定してコストを確認",
              )}
        </button>
      </section>
      {locked && (
        <>
          <section hidden={page !== 1} data-stage="1" className={css.study} tabIndex={-1}>
            {!!v.checks?.length && (
              <AdoptionChecklist
                locale={locale}
                checks={v.checks}
                task={w.tasks.find((r) => r.id === w.selected)?.name}
                onClear={() => update({ ...v, checks: undefined })}
              />
            )}
            <CrossoverCosts
              key={revision}
              locale={locale}
              week={w}
              candidate={v.name}
              update={set}
              seed={incident}
              sample={sample}
              third={!!w.partialOnly}
              timeline={timeline}
              onTimeline={apply}
            />
            <button type="button" className="cc-primary" data-cross-compare="" onClick={() => move(2)}>
              {c.steps[2]}
            </button>
          </section>
          {result && page === 2 && (
            <div tabIndex={-1} data-stage="2">
              <CrossoverReport
                week={effective}
                candidate={v.name}
                sample={sample}
                locale={locale}
                result={result}
                locate={(id) => move(1, id)}
                next={() => move(3)}
              />
            </div>
          )}
          {page === 3 && (
            <div tabIndex={-1} data-stage="3">
              <CrossoverFollow
                scope={JSON.stringify([scope, incident?.key])}
                week={effective}
                candidate={v.name}
                sample={sample}
                locale={locale}
                exception={v.exception}
                onThird={(plan, id, name, exception, checks) =>
                  open(
                    {
                      name,
                      sample,
                      version: v.version + 1,
                      week: challenge(effective, plan, v.name, id),
                      exception,
                      checks,
                      locked: true,
                    },
                    1,
                  )
                }
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}
