import { useState } from "react";
import { crossCopy, risks, fmt } from "./crossover-copy";
import type { Week, Task, Performance, Match, Range, Overhead } from "./crossover-types";
import type { Incident } from "./crossover-decision";
import { CrossoverTimeline } from "./CrossoverTimeline";
import css from "./Continuation.module.css";
import ui from "./Crossover.module.css";

function Bounds({
  value,
  label,
  locale,
  id,
  onChange,
  max = 604800,
}: {
  value?: Range;
  label: string;
  locale: string;
  id: string;
  onChange: (v: Range | undefined) => void;
  max?: number;
}) {
  const c = crossCopy(locale);
  const [parts, set] = useState<string[]>(
    value ? [String(value[0]), value[0] === value[1] ? "" : String(value[1])] : ["", ""],
  );
  function parse([a, b]: string[]): Range | undefined {
    if (!/^\d+(\.\d+)?$/.test(a) || (b && !/^\d+(\.\d+)?$/.test(b)) || +(b || a) > max || +(b || a) < +a) return;
    return [+a, +(b || a)];
  }
  const bad = parts.some(Boolean) && !parse(parts);
  return (
    <div className={ui.bounds}>
      <span>{label}</span>
      {parts.map((v, i) => (
        <input
          key={i}
          aria-label={label + " · " + (i ? c.high : c.low)}
          inputMode="decimal"
          autoComplete="off"
          data-cost={id + "-" + i}
          value={v}
          aria-invalid={bad}
          maxLength={14}
          placeholder={i ? "=" : "—"}
          onChange={(e) => {
            const p = parts.slice();
            p[i] = e.target.value.trim();
            set(p);
            onChange(parse(p));
          }}
        />
      ))}
      {bad && (
        <small role="alert">
          {c.reasons.invalid} · 0 – {max}
        </small>
      )}
    </div>
  );
}
export function NumberBox({
  label,
  id,
  value,
  onChange,
  max = 604800,
  min = 0,
  integer = false,
}: {
  label: string;
  id: string;
  value?: number;
  onChange: (value: number) => void;
  max?: number;
  min?: number;
  integer?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={integer ? 1 : "any"}
        data-number={id}
        value={Number.isFinite(value) ? value : ""}
        required
        onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
      />
    </label>
  );
}
type EditProps = {
  locale: string;
  task: Task;
  value: Performance;
  side: "a" | "b";
  label: string;
  set: (value: Performance) => void;
  anchored: Performance["risks"];
  sample: boolean;
};
function Edit({ locale, task, value: v, side, label, set, anchored, sample }: EditProps) {
  const c = crossCopy(locale),
    t = c.t;
  const id = task.id + "-" + side;
  const patch = (q: Partial<Performance>) => set({ ...v, ...q, ...(sample ? { source: "sample" as const } : {}) });
  const toggle = <T,>(items: T[], item: T) =>
    items.includes(item) ? items.filter((x) => x !== item) : [...items, item];
  return (
    <fieldset className={css.box} data-perf={id}>
      <legend>
        {side === "a" ? t("当前", "Current", "目前", "현재", "現在") : c.candidate} · {label}
      </legend>
      <label>
        {t("来源", "Source", "來源", "출처", "出典")}
        <select
          data-origin={id}
          value={v.source}
          onChange={(e) => patch({ source: e.target.value as Performance["source"] })}
        >
          {(sample ? (["sample"] as const) : (["missing", "estimate", "record"] as const)).map((k) => (
            <option key={k} value={k}>
              {c.source[k]}
            </option>
          ))}
        </select>
      </label>
      <NumberBox
        label={t(
          "已观察的独立工作数",
          "Distinct jobs observed",
          "已觀察的獨立工作數",
          "관측한 별도 작업 수",
          "観測した作業件数",
        )}
        id={id}
        value={v.count}
        integer
        max={10000000}
        onChange={(count) => patch({ count })}
      />
      <Bounds
        id={id + "-wait"}
        locale={locale}
        label={c.wait + " (s)"}
        value={v.wait}
        onChange={(wait) => patch({ wait })}
      />
      <Bounds
        id={id + "-review"}
        locale={locale}
        label={c.effort + " (s)"}
        value={v.review}
        onChange={(review) => patch({ review })}
      />
      <Bounds
        id={id + "-rate"}
        locale={locale}
        max={100}
        label={t("需改错比例", "Correction rate", "需改錯比例", "수정 비율", "要修正率") + " (%)"}
        value={v.correction && [v.correction[0] * 100, v.correction[1] * 100]}
        onChange={(r) => patch({ correction: r && [r[0] / 100, r[1] / 100] })}
      />
      <label>
        {c.delivery}
        <select
          data-delivery={id}
          value={v.delivered}
          onChange={(e) => patch({ delivered: e.target.value as Performance["delivered"] })}
        >
          <option value="unknown">{c.unknown}</option>
          <option value="yes">{c.delivery}</option>
          <option value="late">{c.late}</option>
        </select>
      </label>
      <strong>
        {t("未交付的必需项", "Missing deliverables", "未交付的必需項", "누락된 필수 항목", "未納の必須項目")}
      </strong>
      {task.required.map((x) => (
        <label key={x}>
          <input
            type="checkbox"
            checked={v.missing.includes(x) || (side === "a" && !!task.recordedMissing?.includes(x))}
            disabled={side === "a" && task.recordedMissing?.includes(x)}
            onChange={() => patch({ missing: toggle(v.missing, x) })}
          />
          {x}
        </label>
      ))}
      <strong>{t("发生过的风险", "Observed risks", "發生過的風險", "관찰된 위험", "発生したリスク")}</strong>
      {risks.map((k) => (
        <label key={k}>
          <input
            type="checkbox"
            data-occurrence={id + "-" + k}
            checked={v.risks.includes(k)}
            disabled={anchored.includes(k)}
            onChange={() => patch({ risks: toggle(v.risks, k) })}
          />
          {c.risk[k]}
        </label>
      ))}
    </fieldset>
  );
}

export function CrossoverCosts({
  locale,
  week: w,
  candidate,
  update,
  seed,
  sample,
  third,
  timeline,
  onTimeline,
}: {
  locale: string;
  week: Week;
  candidate: string;
  update: (w: Week) => void;
  seed?: Incident;
  sample: boolean;
  third: boolean;
  timeline?: Overhead;
  onTimeline: (v?: Overhead) => void;
}) {
  const c = crossCopy(locale),
    t = c.t;
  const costs = w.overhead.some;
  const prior = w.overhead.keep;
  function baseline(data: Partial<Overhead>) {
    update({
      ...w,
      overhead: { ...w.overhead, keep: { ...prior, ...data, source: sample ? "sample" : "estimate" } },
    });
  }
  function editMatch(row: Match) {
    update({ ...w, matches: w.matches.map((m) => (m.id === row.id ? row : m)) });
  }
  function setCost(data: Partial<Overhead>) {
    update({
      ...w,
      overhead: { ...w.overhead, some: { ...costs, ...data, source: sample ? "sample" : "estimate" } },
    });
  }
  return (
    <div className={css.study} data-cross-costs="">
      <div>
        <h3>{c.steps[1]}</h3>
        <p>
          {t(
            "每件填秒数，区间右栏留空表示定值。左栏留空表示未知。等待扣除另计的切换，只填已确认的人工时间。",
            "Seconds per job. Leave the upper box empty for a fixed value, both empty for unknown. Exclude switching. Count only confirmed review time.",
            "每件填秒數，右欄留空表示定值，左欄留空表示未知。另計切換，只填已確認的人工時間。",
            "건당 초 단위입니다. 고정값은 왼쪽만, 모르면 둘 다 비워 두세요. 전환을 제외하고 확인한 검토 시간만 넣으세요.",
            "1 件あたりの秒数。固定値は左のみ、不明なら両方空欄。切替を除き、確認した作業時間のみを記入。",
          )}
        </p>
      </div>
      {w.tasks.map((task) => {
        const row = w.matches.find((m) => m.id === task.id)!;
        return (
          <details key={task.id} className={css.box} data-match={task.id}>
            <summary>
              {task.name} · {fmt(row.a.wait, locale, true)} → {fmt(row.b.wait, locale, true)}
            </summary>
            {row.cause === "context" && <p>{c.context}</p>}
            <div className={css.columns}>
              {(["a", "b"] as const).map((side) =>
                third && task.id !== w.selected && side === "b" ? null : (
                  <Edit
                    key={side}
                    {...{ locale, sample, task, side }}
                    label={side === "a" ? task.baseline : candidate}
                    value={row[side]}
                    set={(value) => editMatch({ ...row, [side]: value })}
                    anchored={
                      task.incident && seed
                        ? side === "a"
                          ? task.baseline === (seed.current || "A")
                            ? seed.before
                            : task.baseline === seed.candidate
                              ? seed.after
                              : []
                          : !third && candidate === (seed.candidate || "B")
                            ? seed.after
                            : []
                        : []
                    }
                  />
                ),
              )}
            </div>
          </details>
        );
      })}
      {new Set(w.tasks.map((task) => task.baseline)).size > 1 && (
        <fieldset className={css.box} disabled={!!w.partialOnly}>
          <legend>
            {c.plan.keep} · {c.source[prior.source]}
          </legend>
          <NumberBox
            label={c.count}
            integer
            id="keep-switches"
            value={prior.switches}
            onChange={(switches) => baseline({ switches: Number.isFinite(switches) ? switches : undefined })}
          />
          <Bounds
            id="keep-extra"
            label={c.extra + " (s)"}
            locale={locale}
            value={prior.extra}
            onChange={(extra) => baseline({ extra })}
          />
        </fieldset>
      )}
      {(w.tasks.length > 1 || third) && (
        <section className={css.box}>
          <strong>
            {c.plan.some} · {w.tasks.find((x) => x.id === w.selected)?.name}
          </strong>
          <small>
            {t(
              "按整周填去程和回程新增的阻塞总时长。已算进任务等待的时间不要再加。",
              "Enter the week's additional blocking time in both directions. Exclude time already in jobs.",
              "填整週來回新增的阻塞時間，扣除已計入任務的等待。",
              "주간 왕복 추가 대기를 입력하세요. 이미 센 대기는 빼세요.",
              "週の往復で増えた待ち時間。作業に含めた待ち時間は除外。",
            )}
          </small>
          {sample && (
            <div className={css.row}>
              {[3, 1].map((n) => (
                <button
                  key={n}
                  type="button"
                  data-order={n}
                  className="cc-button"
                  disabled={!!timeline}
                  aria-pressed={n === costs.switches && costs.extra?.[0] === n * 10}
                  onClick={() => setCost({ switches: n, extra: [10 * n, 10 * n] })}
                >
                  {n === 3
                    ? t("交替", "Alternate", "交替", "교대", "交互")
                    : t("集中", "Batch", "集中", "일괄", "一括")}{" "}
                  · {n} × 10 s
                </button>
              ))}
            </div>
          )}
          <fieldset disabled={!!timeline} className={css.box}>
            <legend>{c.source.estimate}</legend>
            <NumberBox
              label={c.count}
              id="switches"
              integer
              value={costs.switches}
              onChange={(switches) => setCost({ switches: Number.isFinite(switches) ? switches : undefined })}
            />
            <Bounds
              key={sample ? costs.switches : 0}
              locale={locale}
              id="extra"
              label={c.extra + " (s)"}
              value={costs.extra}
              onChange={(extra) => setCost({ extra })}
            />
            <label>
              {t("共同驻留", "Joint residency", "共同駐留", "동시 상주", "同時常駐")}
              <select
                data-cross-space=""
                value={costs.space}
                onChange={(e) => setCost({ space: e.target.value as Overhead["space"] })}
              >
                <option value="unknown">{c.unknown}</option>
                <option value="estimate">{c.source.estimate}</option>
                <option value="measured">{sample ? c.sample : c.source.record}</option>
                <option value="insufficient">
                  {t("空间不足", "Insufficient memory", "空間不足", "메모리 부족", "容量不足")}
                </option>
              </select>
            </label>
          </fieldset>
          <CrossoverTimeline
            allowSample={sample}
            locale={locale}
            tasks={w.tasks}
            selected={w.selected}
            candidate={candidate}
            onChange={onTimeline}
          />
          {timeline && (
            <p role="status">
              {c.source[timeline.source]} · {c.extra} {fmt(timeline.extra, locale, true)} · {c.count}{" "}
              {fmt(timeline.switches, locale)}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
