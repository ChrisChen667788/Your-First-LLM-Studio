"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { deferredPanel } from "./continuation-panel";
import type { Check } from "./statement-judge";
import {
  emptySheet,
  type Branch,
  type Entry,
  type Case,
  type Policy,
  type Round,
  type Side,
} from "./finding-types";
import { bookmarkFinding, restoreFinding, type FindingLink, type FindingStart } from "./finding-record";
import { example, examplePolicy } from "./finding-example";
import { findingWords, type FindingWords } from "./finding-copy";
import {
  scopeSources,
  startingPolicy,
  slot,
  discard,
  revokeSource,
  changeAvailability,
  answerBinding,
} from "./finding-session";
import FindingEditor from "./FindingEditor";
import { FindingFacts, FindingPolicy } from "./FindingFacts";
import { lockPolicy, type ReviewSummary } from "./finding-review";
import css from "./FindingDesk.module.css";
const { Panel: Locator } = deferredPanel(() => import("./LocateDesk"));
const { Panel: Review } = deferredPanel(() => import("./FindingReview"));
type Props = {
  locale: string;
  start: FindingStart;
  index: number;
  checks: Check[];
  link: FindingLink;
  close: () => void;
  purge: (i: number, s: Side, r: Round) => void;
};
const plain = { autoComplete: "off", spellCheck: false } as const;
function Authorize({
  c,
  start,
  original,
  sources,
  known,
  use,
}: {
  c: FindingWords;
  start: FindingStart;
  original?: string;
  sources: Entry["sources"];
  known?: string;
  use: (e: Omit<Entry, "work">) => void;
}) {
  const [approved, authorize] = useState(false);
  const [paste, manual] = useState(!original?.trim());
  const [raw, write] = useState("");
  const [model, identify] = useState(known ?? "");
  const [checked, confirm] = useState(false);
  const [branch, pick] = useState<Branch>(start.round === "first" ? "M5" : "M6");
  const [revision, version] = useState(start.round === "first" ? "1" : "2");
  const options: Branch[] = start.round === "first" ? ["M5", "missing"] : ["M6", "F8"];
  const allow = approved && /^[1-9]\d{0,6}$/.test(revision) && (!checked || !!model.trim());
  return (
    <div className={css.gate}>
      <div className={css.grid}>
        <label>
          {c.model}
          <input
            {...plain}
            data-fd-model=""
            maxLength={140}
            value={model}
            onChange={(e) => {
              identify(e.target.value);
              confirm(false);
            }}
          />
        </label>
        <label>
          {c.branch}
          <select
            data-fd-branch=""
            value={branch}
            onChange={(e) => {
              pick(e.target.value as Branch);
              confirm(false);
            }}
          >
            {options.map((b) => (
              <option key={b} value={b}>
                {c.branches[b]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {c.revision}
          <input
            {...plain}
            data-fd-version=""
            inputMode="numeric"
            maxLength={7}
            value={revision}
            onChange={(e) => version(e.target.value)}
          />
        </label>
      </div>
      {original?.trim() ? (
        <label>
          <input
            type="checkbox"
            data-fd-original=""
            checked={!paste}
            onChange={(e) => {
              manual(!e.target.checked);
              authorize(false);
              write("");
              confirm(false);
            }}
          />{" "}
          {c.rawOrigin}
        </label>
      ) : (
        <small>{c.empty}</small>
      )}
      {paste && (
        <label>
          {c.import}
          <textarea
            {...plain}
            data-fd-text=""
            maxLength={32000}
            rows={5}
            value={raw}
            onChange={(e) => {
              write(e.target.value);
              confirm(false);
              authorize(false);
            }}
          />
        </label>
      )}
      <label>
        <input
          data-fd-match=""
          type="checkbox"
          disabled={!model.trim()}
          checked={checked}
          onChange={(e) => confirm(e.target.checked)}
        />{" "}
        {c.material}
      </label>
      <label>
        <input
          data-fd-consent=""
          type="checkbox"
          checked={approved}
          onChange={(e) => authorize(e.target.checked)}
        />{" "}
        {c.consent}
      </label>
      <button
        type="button"
        className="cc-primary"
        disabled={!allow}
        data-fd-use=""
        onClick={() =>
          use({
            ...start,
            model: model.trim(),
            revision: Number(revision),
            branch,
            raw: paste ? raw : (original ?? ""),
            sameInput: checked,
            sheet: emptySheet(),
            sources: scopeSources(sources, branch),
          })
        }
      >
        {c.use}
      </button>
    </div>
  );
}
const starts: FindingStart[] = [
  { side: "a", round: "first" },
  { side: "b", round: "first" },
  { side: "a", round: "follow" },
  { side: "b", round: "follow" },
];
const address = ({ side, round }: FindingStart) => side + (round === "follow" ? "-2" : "");
const addressOfVersion = ({ side, round, revision }: Entry) => ({ side, round, revision });
const caseId = (work: string, id: string) => JSON.stringify([work, id]);
export default function FindingDesk({ locale, start, index, checks, link, close, purge }: Props) {
  const c = findingWords(locale),
    { t } = c;
  const check = checks[index];
  const base = answerBinding(check, index);
  const [rows, write] = useState<Case[]>(() => [
    { id: caseId(link.work, ""), label: check.standard.label, entries: [] },
  ]);
  const [pos, select] = useState(0);
  const [delivery, rename] = useState("");
  const [where, navigate] = useState(start);
  const [slotIndex, view] = useState(-1);
  const [policy, change] = useState<Policy>(() => startingPolicy(check));
  const [demo, preview] = useState(false);
  const [letter, letterOf] = useState<"A" | "B" | "C">("B");
  const [later, branchOf] = useState<Branch>("M5");
  const [summary, review] = useState<ReviewSummary>();
  const [generation, reset] = useState(0);
  const [epoch, remount] = useState(0);
  const [focus, point] = useState<{ id: string; tick: number; origin?: HTMLButtonElement }>();
  const [message, say] = useState("");
  const [recording, wait] = useState(false);
  const [keep, carry] = useState(false);
  const [mark, choose] = useState("");
  const [locating, trace] = useState("");
  const origin = useRef<HTMLButtonElement | null>(null);
  const disputed = selectedMark();
  function selectedMark() {
    return rows[pos].entries[slotIndex]?.sheet.marks.find((m) => m.id === locating);
  }
  useLayoutEffect(() => {
    if (!locating && origin.current) {
      origin.current.focus();
      origin.current = null;
    }
  }, [locating]);
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const ticket = useRef(0);
  const current = rows[pos],
    selected = current.entries[slotIndex] as Entry | undefined;
  const label = (s: FindingStart) => c.base[s.side] + " · " + (s.round === "first" ? c.first : c.later);
  const source =
    where.round === "first" ? check[where.side] : check.follow?.locked ? check.follow[where.side] : undefined;
  const normalized = lockPolicy(policy);
  const credential = selected?.sheet.marks.find((m) => m.id === mark) ?? selected?.sheet.marks[0];
  useLayoutEffect(() => {
    // The selected excerpt focuses its textarea before the parent layout effect.
    if (!section.current?.querySelector("[data-fe-area]:focus")) heading.current?.focus();
    const serial = ticket;
    return () => {
      serial.current++;
    };
  }, [epoch]);
  function invalidate() {
    ticket.current++;
    wait(false);
    say("");
    review(undefined);
    reset((v) => v + 1);
  }
  function pick(s: FindingStart, i: number, next?: string, origin?: HTMLButtonElement) {
    ticket.current++;
    wait(false);
    navigate(s);
    view(i);
    say("");
    choose(next ?? "");
    point(next ? { id: next, tick: 1, origin } : undefined);
    remount((v) => v + 1);
  }
  function open(s: FindingStart) {
    const matching = current.entries
      .map((e, i) => ({ e, i }))
      .filter((x) => address(x.e) === address(s))
      .sort((a, b) => b.e.revision - a.e.revision);
    pick(s, matching[0]?.i ?? -1);
  }
  function update(e: Entry) {
    invalidate();
    write(
      rows.map((r, i) =>
        i === pos ? { ...r, entries: r.entries.map((x, j) => (j === slotIndex ? e : x)) } : r,
      ),
    );
  }
  function add(data: Omit<Entry, "work">) {
    const existing = slot(current, data);
    if (existing >= 0) {
      say(
        t(
          "此版本已存在。请另选版本号。",
          "Version already present. Choose a different version.",
          "此版本已存在，請另選版號。",
          "이미 있는 버전입니다. 다른 번호를 선택하세요.",
          "この版は登録済みです。別の番号を選択してください。",
        ),
      );
      return;
    }
    invalidate();
    const e: Entry = { ...data, work: current.id };
    write(rows.map((r, i) => (i === pos ? { ...r, entries: [...r.entries, e] } : r)));
    pick(e, current.entries.length);
  }
  function load() {
    const turns: Branch[] = later === "M6" || later === "F8" ? ["M5", later] : [later];
    const entries = turns.flatMap((b) => [example("A", b, "a"), example(letter, b, "b")]);
    invalidate();
    preview(true);
    change(examplePolicy());
    write([{ id: entries[0].work, label: c.demo, entries }]);
    select(0);
    const i = Math.max(
      0,
      entries.findIndex((x) => address(x) === address(where)),
    );
    pick(entries[i], i);
  }
  function jump(id: string, origin?: HTMLButtonElement) {
    point((old) => ({ id, origin, tick: (old?.tick ?? 0) + 1 }));
    choose(id);
  }
  function back() {
    if (focus?.origin && section.current?.contains(focus.origin)) {
      focus.origin.focus();
      if (document.activeElement === focus.origin) return;
    }
    Array.from(section.current?.querySelectorAll<HTMLButtonElement>("[data-fd-jump]") ?? [])
      .find((x) => x.dataset.fdJump === focus?.id)
      ?.focus();
  }
  function go(id: string, e: Entry, m: string, origin: HTMLButtonElement) {
    const target = rows.findIndex((x) => x.id === id);
    if (target < 0) return;
    const i = slot(rows[target], e);
    if (i < 0) return;
    if (pos === target && i === slotIndex) jump(m, origin);
    else {
      select(target);
      pick(e, i, m, origin);
    }
  }
  async function remember(restore: boolean) {
    if (!selected || !credential || recording || demo || link.sample) return;
    const stamp = ++ticket.current;
    say("");
    wait(true);
    try {
      const at = restore && link.old ? selected.sheet.marks[link.old.index] : credential;
      if (!at) {
        say(c.stale);
        return;
      }
      const context = await link.context();
      if (ticket.current !== stamp) return;
      const record = await bookmarkFinding(
        JSON.stringify([base, context]),
        selected,
        normalized,
        at.id,
        summary,
      );
      if (ticket.current !== stamp) return;
      if (restore) {
        if (link.old && restoreFinding(link.old, record)) {
          jump(at.id);
          say(c.jump);
        } else say(c.stale);
      } else {
        const ok = await link.persist(record, keep);
        if (ticket.current === stamp) say(ok ? c.saved : c.error);
      }
    } catch {
      if (ticket.current === stamp) say(c.error);
    } finally {
      if (ticket.current === stamp) wait(false);
    }
  }
  function revoke(id?: string) {
    if (!selected) return;
    invalidate();
    const { side, round } = selected;
    if (id) {
      write(
        rows.map((r, i) =>
          i === pos
            ? { ...r, entries: r.entries.map((e) => (e.side === side ? revokeSource(e, id) : e)) }
            : r,
        ),
      );
      pick(selected, slotIndex);
    } else {
      write(discard(rows, current.id, side, round));
      if (!demo && !pos) purge(index, side, round);
      pick(where, -1);
    }
    carry(false);
    if (!demo && (link.old?.side === side || recording))
      void link
        .persist(null, false)
        .then((ok) => {
          if (!ok) say(c.error);
        })
        .catch(() => say(c.error));
  }
  const scopeLabel = (e: Entry) => [label(e), c.branches[e.branch], "#" + e.revision].join(" · ");
  return (
    <>
      {disputed && selected && (
        <Locator
          locale={locale}
          from={selected}
          mark={disputed}
          sample={link.sample || demo}
          policy={normalized}
          versions={current.entries.map(addressOfVersion)}
          context={link.context}
          close={() => trace("")}
          transfer={(entry) => {
            origin.current = null;
            trace("");
            add(entry);
          }}
        />
      )}
      <div hidden={!!disputed}>
        <section className={css.desk} ref={section} data-fd-desk="">
          <div className={css.row}>
            <h4 ref={heading} data-fd-heading="" tabIndex={-1}>
              {c.title} · {label(where)}
            </h4>
            <button className="cc-link" type="button" data-fd-close="" onClick={close}>
              {c.close}
            </button>
          </div>
          <small>{c.local}</small>
          <strong>
            <bdi>{current.label}</bdi>
          </strong>
          {link.old && !demo && (
            <small data-fd-old="">
              {c.again} · {label(link.old)} · #{link.old.index + 1}
            </small>
          )}
          {link.sample && (demo || rows.every((x) => !x.entries.length)) && (
            <fieldset className={css.gate}>
              <legend>{c.demo}</legend>
              <small>{c.demoNote}</small>
              <div className={css.grid}>
                <label>
                  {c.base.b}
                  <select
                    data-fd-letter=""
                    value={letter}
                    onChange={(e) => letterOf(e.target.value as typeof letter)}
                  >
                    {["A", "B", "C"].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
                <label>
                  {c.branch}
                  <select data-fd-later="" value={later} onChange={(e) => branchOf(e.target.value as Branch)}>
                    {Object.entries(c.branches).map(([id, v]) => (
                      <option value={id} key={id}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button type="button" className="cc-button" data-fd-demo="" onClick={load}>
                {c.demo}
              </button>
            </fieldset>
          )}
          {!demo && (
            <details className={css.card} data-fd-independent="">
              <summary>
                {t(
                  "另核一份独立交付",
                  "Review another delivery",
                  "另核一份獨立交付",
                  "별도 제출 검토",
                  "別の提出物を確認",
                )}{" "}
                · {rows.length}
              </summary>
              <div className={css.grid}>
                <label>
                  {c.base.select}
                  <select
                    value={pos}
                    onChange={(e) => {
                      select(Number(e.target.value));
                      pick(start, -1);
                    }}
                  >
                    {rows.map((row, i) => (
                      <option key={row.id} value={i}>
                        {row.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t(
                    "独立交付编号",
                    "Distinct delivery ID",
                    "獨立交付編號",
                    "고유 제출 ID",
                    "提出物の識別子",
                  )}
                  <input
                    {...plain}
                    value={delivery}
                    maxLength={80}
                    onChange={(e) => rename(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="cc-button"
                  disabled={
                    !delivery.trim() ||
                    rows.length >= 40 ||
                    rows.some((r) => r.id === caseId(link.work, delivery.trim()))
                  }
                  onClick={() => {
                    invalidate();
                    write([
                      ...rows,
                      { id: caseId(link.work, delivery.trim()), label: delivery.trim(), entries: [] },
                    ]);
                    select(rows.length);
                    rename("");
                    pick(start, -1);
                  }}
                >
                  {t("另加一份", "Add delivery", "另加一份", "제출 추가", "提出物を追加")}
                </button>
              </div>
            </details>
          )}
          <div className={css.grid}>
            <label>
              {c.base.select}
              <select
                data-fd-side=""
                value={address(where)}
                onChange={(x) => open(starts.find((y) => address(y) === x.target.value)!)}
              >
                {starts
                  .filter((s) => !demo || current.entries.some((x) => address(x) === address(s)))
                  .map((s) => (
                    <option key={address(s)} value={address(s)}>
                      {label(s)}
                    </option>
                  ))}
              </select>
            </label>
            {current.entries.length > 0 && (
              <label>
                {c.revision}
                <select
                  data-fd-slot=""
                  value={slotIndex}
                  onChange={(e) => {
                    const i = Number(e.target.value);
                    pick(current.entries[i] ?? where, i);
                  }}
                >
                  {!demo && <option value={-1}>{c.import}</option>}
                  {current.entries.map((e, i) => (
                    <option key={i} value={i}>
                      {scopeLabel(e)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <FindingPolicy
            locale={locale}
            c={c}
            policy={policy}
            set={(v) => {
              ticket.current++;
              wait(false);
              change(v);
              say("");
              review(undefined);
            }}
          />
          {!selected ? (
            !demo && (
              <Authorize
                key={epoch}
                c={c}
                start={where}
                sources={link.sources}
                known={current.entries.find((x) => x.side === where.side)?.model}
                original={!pos ? source?.text : undefined}
                use={add}
              />
            )
          ) : (
            <>
              <div className={css.row}>
                <strong>{scopeLabel(selected)}</strong>
                {demo ? (
                  <bdi>{selected.model}</bdi>
                ) : (
                  <label>
                    {c.model}
                    <input
                      data-fd-identity=""
                      {...plain}
                      value={selected.model}
                      maxLength={140}
                      onChange={(e) => update({ ...selected, model: e.target.value, sameInput: false })}
                    />
                  </label>
                )}
              </div>
              <details className={css.card} data-fd-sources="">
                <summary>
                  {c.sources} · {selected.sources.length}
                </summary>
                <div className={css.stack}>
                  {selected.sources.map((s) => (
                    <div className={css.stack + " " + css.pin} key={s.id}>
                      <bdi>
                        {s.label} · {s.text}
                      </bdi>
                      <div className={css.row}>
                        <label>
                          <span>
                            <input
                              type="checkbox"
                              checked={s.available.includes(selected.branch)}
                              disabled={
                                !link.sources.some(
                                  (x) => x.id === s.id && x.available.includes(selected.branch),
                                ) && !demo
                              }
                              onChange={(e) => update(changeAvailability(selected, s.id, e.target.checked))}
                            />{" "}
                            {c.available}
                          </span>
                        </label>
                        <button
                          type="button"
                          className="cc-link"
                          data-fd-revoke={s.id}
                          onClick={() => revoke(s.id)}
                        >
                          {c.revoke}
                        </button>
                      </div>
                    </div>
                  ))}
                  <label>
                    <input
                      type="checkbox"
                      disabled={!selected.model.trim()}
                      checked={selected.sameInput}
                      onChange={(e) => update({ ...selected, sameInput: e.target.checked })}
                    />{" "}
                    {c.material}
                  </label>
                </div>
              </details>
              <FindingEditor
                key={epoch}
                locale={locale}
                value={selected.sheet}
                raw={selected.raw}
                onChange={(sheet) => {
                  update({ ...selected, sheet });
                  point(undefined);
                }}
                focus={focus}
                onBack={back}
              />
              <FindingFacts
                locale={locale}
                c={c}
                e={selected}
                policy={normalized}
                update={update}
                jump={jump}
                locate={(id, trigger) => {
                  origin.current = trigger;
                  trace(id);
                }}
              />
              {!link.sample && !!selected.sheet.marks.length && (
                <div className={css.card}>
                  <label>
                    {c.record}
                    <select
                      data-fd-location=""
                      value={credential?.id ?? ""}
                      onChange={(e) => choose(e.target.value)}
                    >
                      {selected.sheet.marks.map((m, i) => (
                        <option value={m.id} key={m.id}>
                          #{i + 1} · {selected.raw.slice(m.start, m.end).slice(0, 60)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      data-fd-carry=""
                      checked={keep}
                      onChange={(e) => carry(e.target.checked)}
                    />{" "}
                    {c.carry}
                  </label>
                  {!selected.model.trim() && (
                    <small>
                      {c.model} · {c.stale}
                    </small>
                  )}
                  <div className={css.row}>
                    {link.old && (
                      <button
                        data-fd-return=""
                        className="cc-button"
                        type="button"
                        disabled={recording || !selected.model.trim()}
                        onClick={() => void remember(true)}
                      >
                        {c.again}
                      </button>
                    )}
                    <button
                      data-fd-save=""
                      type="button"
                      className="cc-primary"
                      disabled={recording || !selected.model.trim()}
                      onClick={() => void remember(false)}
                    >
                      {c.record}
                    </button>
                  </div>
                </div>
              )}
              <div className={css.stack}>
                <small>{c.fallout}</small>
                <button type="button" className="cc-link" data-fd-purge="" onClick={() => revoke()}>
                  {c.purge}
                </button>
              </div>
            </>
          )}
          {message && (
            <p data-fd-message="" role="status">
              {message}
            </p>
          )}
          {rows.some((r) => r.entries.length > 0) && (
            <Review
              key={generation}
              locale={locale}
              cases={rows}
              policy={normalized}
              go={go}
              onSummary={review}
            />
          )}
        </section>
      </div>
    </>
  );
}
