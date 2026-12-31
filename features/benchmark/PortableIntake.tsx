"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { InitialMaterial, useInitialMaterial } from "./useInitialMaterial";
import { DetectMaterial, Sources } from "./PortableSources";
import { PortableTransfer, type Transfer } from "./PortableTransfer";
import { PortablePartitions } from "./PortablePartitions";
import { PortableServiceLogs } from "./PortableServiceLogs";
import { ObservationRepeat } from "./ObservationRepeat";
import { ObservationScenario } from "./ObservationScenario";
import { pastMistakes } from "./observation-analysis";
import { PortableSnapshotDiff } from "./PortableSnapshotDiff";
import { PortableStream } from "./PortableStream";
import { PortableRecovery } from "./PortableRecovery";
import { PortableRecoveryFiles } from "./PortableRecoveryFiles";
import { PortableResume } from "./PortableResume";
import { sourceText } from "./portable-sources-text";
import { routes, preferred, remember, revise, delta, type RouteChoice } from "./portable-sources";
import { intakeText } from "./portable-intake-text";
import { scopeText } from "./portable-scope-text";
import { outstanding } from "./portable-scope";
import {
  inspectFiles,
  IntakeError,
  limits,
  pairMaterial,
  prepareIntake,
  readMaterial,
  type IntakeProps,
  type Material,
  type MaterialFile,
  type PairRow,
} from "./portable-intake";
import {
  mappingBasis,
  missingReport,
  qualityReport,
  readMapping,
  reviewLines,
  saveMapping,
  type Choices,
} from "./portable-intake-map";
import { saveLocal } from "./PortableQueue";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { PortableDurations } from "./PortableDurations";
import { PortableAssertions } from "./PortableAssertions";
import { PortableConversation } from "./PortableConversation";
import type { PortableSide } from "./portable-types";
import css from "./PortableReview.module.css";

const action = "analysis-action";
type Match = { files: MaterialFile[]; items: PairRow[]; basis: Awaited<ReturnType<typeof mappingBasis>> };
function MatchDesk({ plan, rows, active, accept, mode }: { mode: Material } & IntakeProps) {
  const t = useInterfaceText(),
    c = intakeText(t),
    s = scopeText(t);
  const x = sourceText(t);
  const [changes, compare] = useState<ReturnType<typeof delta>>();
  const [transfer, offer] = useState<Transfer>();
  const [undo, stash] = useState<{
    choices: Choices;
    skip: string[];
    position: string;
    issueOnly: boolean;
    recheck: boolean;
    rows: typeof rows;
  }>();
  const [paste, write] = useState(""),
    [state, setState] = useState<Match>(),
    [choices, setChoices] = useState<Choices>({}),
    [skip, omit] = useState<string[]>([]);
  const [issueOnly, filter] = useState(false),
    [busy, wait] = useState(false),
    [bytes, setBytes] = useState(0);
  const [position, move] = useState(""),
    [error, fail] = useState(""),
    [message, tell] = useState("");
  const [approved, approve] = useState<typeof rows>(),
    [recheck, requireSide] = useState(false);
  const available = outstanding(plan, active, rows);
  const [side, selectSide] = useState<PortableSide>(available.A.length ? "A" : "B");
  const pending = available[side],
    single = mode === "plain" || mode === "raw";
  const seq = useRef(0),
    pick = useRef<HTMLInputElement>(null),
    mapping = useRef<HTMLInputElement>(null),
    notice = useRef<HTMLDivElement>(null),
    root = useRef<HTMLDivElement>(null);
  const focus = useFocusAfterAction(notice);
  useEffect(
    () => () => {
      seq.current++;
    },
    [],
  );
  const timings = useMemo(() => state?.files.map((f) => f.text), [state]);
  const lines = reviewLines(plan, pending, state?.items ?? [], choices, skip);
  const selected = lines.filter((l) => l.included);
  const preview = selected.length
    ? prepareIntake(
        plan,
        active,
        rows,
        side,
        selected.map((r) => ({
          line: r.target!,
          reply: r.reply!,
          prompt: r.prompt,
          manual: r.manual,
          paired: !!r.question && r.prompt !== undefined,
        })),
      )
    : undefined;
  const bad = preview && "issue" in preview ? preview : undefined;
  const trouble = lines.filter((l) => l.reason || (bad && selected[bad.line - 1] === l));
  function invalidate() {
    approve(undefined);
    fail("");
    tell("");
  }
  function reset(forget = false) {
    seq.current++;
    setState(undefined);
    compare(undefined);
    offer(undefined);
    stash(undefined);
    setChoices({});
    omit([]);
    setBytes(0);
    wait(false);
    write("");
    requireSide(false);
    invalidate();
    if (forget) {
      move("");
      filter(false);
    }
  }
  async function read(files: Blob[]) {
    reset();
    const job = seq.current;
    const current = () => seq.current === job;
    wait(true);
    try {
      setBytes(files.reduce((sum, f) => sum + f.size, 0));
      inspectFiles(files);
      const data = await readMaterial(files, current, single);
      if (!data) return;
      const items = await pairMaterial(plan, active, side, data, mode, current);
      if (!items) return;
      const basis = await mappingBasis(plan, active, mode, data, items);
      if (current()) setState({ files: data, items, basis });
    } catch (e) {
      if (current())
        fail(
          e instanceof IntakeError
            ? e.problem === "files"
              ? single
                ? c.invalid
                : c.tooMany
              : e.problem === "size" || e.problem === "lines"
                ? c.limits
                : c.invalid
            : c.invalid,
        );
    } finally {
      if (current()) {
        wait(false);
        focus();
      }
    }
  }
  useInitialMaterial((files) => void read(files));
  async function change(index: number, file?: File) {
    if (!state || busy) return;
    const job = ++seq.current,
      current = () => job === seq.current;
    invalidate();
    wait(true);
    stash(undefined);
    offer(undefined);
    compare(undefined);
    try {
      const data = await revise(state.files, index, file, current);
      if (!data || !current()) return;
      if (!data.length) {
        reset(true);
        return;
      }
      const items = await pairMaterial(plan, active, side, data, mode, current);
      if (!items || !current()) return;
      const basis = await mappingBasis(plan, active, mode, data, items);
      if (!current()) return;
      const same = new Set(
        items
          .filter((item) =>
            state.items.some(
              (old) =>
                old.key === item.key &&
                !old.source.some((s) => s.startsWith(index + ".")) &&
                !item.source.some((s) => s.startsWith(index + ".")),
            ),
          )
          .map((i) => i.key),
      );
      setChoices(Object.fromEntries(Object.entries(choices).filter(([key]) => same.has(key))));
      omit(skip.filter((key) => same.has(key)));
      setBytes(data.reduce((n, f) => n + f.bytes, 0));
      compare(delta(state.items, items));
      setState({ files: data, items, basis });
      filter(false);
    } catch (e) {
      if (current()) fail(e instanceof IntakeError ? c.limits : c.invalid);
    } finally {
      if (current()) {
        wait(false);
        focus();
      }
    }
  }
  function applyTransfer(map: Transfer, keys: string[]) {
    if (!state || busy) return;
    const chosen = new Set(keys.filter((key) => pending.includes(map.choices[key])));
    if (!chosen.size) return;
    stash({ choices, skip, position, issueOnly, recheck, rows });
    setChoices(Object.fromEntries([...chosen].map((key) => [key, map.choices[key]])));
    omit(state.items.filter((item) => !chosen.has(item.key)).map((item) => item.key));
    offer(undefined);
    requireSide(!map.exact);
    invalidate();
    filter(false);
    focus();
  }
  function revert() {
    if (!undo || rows !== undo.rows) return;
    const key = undo.position;
    setChoices(undo.choices);
    omit(undo.skip);
    move(key);
    filter(undo.issueOnly);
    requireSide(undo.recheck);
    invalidate();
    stash(undefined);
    offer(undefined);
    if (key) requestAnimationFrame(() => locate(key));
    else focus();
  }
  async function restore(file: File) {
    if (!state) return;
    const job = ++seq.current;
    offer(undefined);
    invalidate();
    wait(true);
    try {
      if (file.size > 16384) throw Error("size");
      const map = readMapping(await file.text(), state.basis, pending);
      if (job !== seq.current) return;
      const restored = new Set(Object.keys(map.choices));
      if (map.exact) {
        stash({ choices, skip, position, issueOnly, recheck, rows });
        setChoices(map.choices);
        omit(state.items.filter((x) => !restored.has(x.key)).map((x) => x.key));
        requireSide(false);
      } else {
        offer(map);
      }
      tell((map.exact ? c.restored : c.different) + " · " + restored.size + " / " + (restored.size + map.missed));
    } catch {
      if (job === seq.current) fail(c.mapError);
    } finally {
      if (job === seq.current) {
        wait(false);
        focus();
      }
    }
  }
  function download(data: () => string, name: string) {
    try {
      saveLocal(data(), name);
      tell(c.saved);
      fail("");
    } catch {
      fail(c.mapError);
    }
    focus();
  }
  function locate(key: string) {
    const i = lines.findIndex((l) => l.key === key);
    if (i < 0) return;
    const target = root.current?.querySelector<HTMLElement>('[data-match-index="' + i + '"]');
    if (target) {
      target.focus();
      move(key);
    }
  }
  function submit() {
    if (!preview || !("stage" in preview) || approved !== rows || recheck || busy || transfer) return;
    if (!accept(side, preview.stage)) {
      fail(s.issues.size);
      focus();
      return;
    }
    reset(true);
    tell(c.done);
    focus();
    if (pending.length === selected.length && available[side === "A" ? "B" : "A"].length)
      selectSide(side === "A" ? "B" : "A");
  }
  const resume = lines.find((l) => l.key === position);
  return (
    <div ref={root} data-intake-desk="">
      <div className={css.actions}>
        <label>
          {c.side}
          <select
            data-intake-side=""
            value={side}
            onChange={(e) => {
              reset();
              selectSide(e.target.value as PortableSide);
            }}
          >
            {(["A", "B"] as const).map((k) => (
              <option key={k} value={k} disabled={!available[k].length}>
                {k} · {c.pending} {available[k].length}
              </option>
            ))}
          </select>
        </label>
        <input
          hidden
          ref={pick}
          type="file"
          multiple={!single}
          data-intake-file=""
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = "";
            if (files.length) void read(files);
          }}
        />
        <button
          type="button"
          data-intake-drop=""
          className={action + " " + css.drop}
          disabled={!pending.length}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            if (pending.length && e.dataTransfer.files.length) void read(Array.from(e.dataTransfer.files));
          }}
          onClick={() => pick.current?.click()}
        >
          {c.drop}
        </button>
      </div>
      <p className={css.note}>{c.limits}</p>
      {single && pending.length > 0 && (
        <>
          <label className={css.paste}>
            {c.paste}
            <textarea
              data-intake-paste=""
              rows={3}
              value={paste}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                const value = e.target.value;
                reset();
                write(value);
                setBytes(new Blob([value]).size);
              }}
            />
          </label>
          <button
            type="button"
            className={action}
            data-intake-preview=""
            disabled={!paste.trim() || busy}
            onClick={() => void read([new Blob([paste])])}
          >
            {c.review}
          </button>
        </>
      )}
      <div ref={notice} tabIndex={-1} data-intake-status="" aria-live="polite" aria-atomic="true">
        {bytes > 0 && (
          <p data-intake-size="">
            {bytes} B · {state ? state.files.reduce((n, f) => n + f.lines.length, 0) : "—"} /{" "}
            {single ? limits.lines : limits.lines * (state?.files.length ?? limits.files)}{" "}
            {t("行", "lines", "列", "줄", "行")}
          </p>
        )}
        {busy && <p>{c.working}</p>}
        {error && <p role="alert">{error}</p>}
        {message && <p>{message}</p>}
      </div>
      <div className={css.actions}>
        {busy && (
          <button
            className={action}
            data-intake-cancel=""
            type="button"
            onClick={() => {
              if (state) {
                seq.current++;
                wait(false);
                invalidate();
              } else reset();
              focus();
            }}
          >
            {c.stop}
          </button>
        )}
        {(!!state || !!paste || !!error) && (
          <button
            type="button"
            className={action}
            data-intake-reset=""
            onClick={() => {
              reset(true);
              focus();
            }}
          >
            {c.reset}
          </button>
        )}
      </div>
      <PortableRecoveryFiles key={active.scope + side + mode} plan={plan} active={active} side={side} mode={mode} files={state?.files} />
      <PortableResume
        plan={plan}
        active={active}
        rows={rows}
        side={side}
        lines={lines}
        basis={state?.basis}
        onLocate={(key) => {
          filter(false);
          requestAnimationFrame(() => locate(key));
        }}
      />
      {state && (
        <>
          {!single && (
            <Sources
              batch={plan.batch}
              files={state.files}
              items={state.items}
              changes={changes}
              busy={busy}
              onEdit={change}
            />
          )}
          {transfer && (
            <PortableTransfer
              items={state.items}
              map={transfer}
              apply={(keys) => applyTransfer(transfer, keys)}
              cancel={() => {
                offer(undefined);
                focus();
              }}
            />
          )}
          {undo && undo.rows === rows && !transfer && (
            <button type="button" className={action} data-transfer-undo="" disabled={busy} onClick={revert}>
              {x.undo}
            </button>
          )}
          <div className={css.actions}>
            <label className={css.confirm}>
              <input
                type="checkbox"
                data-intake-filter=""
                checked={issueOnly}
                onChange={(e) => filter(e.target.checked)}
              />
              {c.problems} · {trouble.length}
            </label>
            <button
              type="button"
              data-intake-first=""
              disabled={!trouble.length}
              className={action}
              onClick={() => locate(trouble[0].key)}
            >
              {c.locate}
            </button>
            {resume && (
              <button
                type="button"
                className={action}
                data-intake-resume=""
                onClick={() => {
                  filter(false);
                  requestAnimationFrame(() => locate(resume.key));
                }}
              >
                {c.resume}
              </button>
            )}
          </div>
          <div className={css.matches}>
            {lines.map((l, index) => {
              const invalid = bad && selected[bad.line - 1] === l;
              const reason =
                l.reason === "request" ? c.noRequest : l.reason ? c[l.reason as keyof typeof c] : undefined;
              return (
                <div
                  key={l.key}
                  tabIndex={-1}
                  className={css.card}
                  data-match-index={index}
                  hidden={issueOnly && !trouble.includes(l)}
                  onFocus={() => move(l.key)}
                >
                  <div className={css.title}>
                    <strong>{l.id ? <bdi>{l.id}</bdi> : "#" + (index + 1)}</strong>
                    {l.target && <strong>#{l.target}</strong>}
                  </div>
                  <p className={css.note}>
                    {c.source} · {l.source.join(" · ")} {l.endpoint}
                  </p>
                  {(l.failures > 0 || l.copies > 0) && (
                    <p>
                      {c.failed} {l.failures} · {c.copies} {l.copies}
                    </p>
                  )}
                  {!l.question && l.reply && !l.problem && (
                    <label>
                      {c.pick}
                      <select
                        data-intake-line={index}
                        disabled={busy || !!transfer}
                        value={choices[l.key] ?? ""}
                        onChange={(e) => {
                          setChoices({ ...choices, [l.key]: Number(e.target.value) });
                          omit(skip.filter((k) => k !== l.key));
                          invalidate();
                        }}
                      >
                        <option value="">—</option>
                        {pending.map((n) => (
                          <option key={n} value={n}>
                            #{n}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {l.reply && !l.problem && (
                    <label className={css.confirm}>
                      <input
                        type="checkbox"
                        data-intake-include={index}
                        disabled={busy || !!transfer || !l.target || !pending.includes(l.target)}
                        checked={!skip.includes(l.key) && !!l.target && pending.includes(l.target)}
                        onChange={(e) => {
                          omit(e.target.checked ? skip.filter((k) => k !== l.key) : [...skip, l.key]);
                          invalidate();
                        }}
                      />
                      {c.include}
                    </label>
                  )}
                  <p data-intake-reason={l.reason ?? ""}>
                    {invalid
                      ? s.issues[bad.issue]
                      : (reason ??
                        [
                          l.prompt === undefined ? c.noInput : c.exact,
                          l.manual
                            ? l.question && l.prompt !== undefined
                              ? t(
                                  "文件配对，运行待核实",
                                  "File match · run unverified",
                                  "檔案配對，執行待核實",
                                  "파일 일치 · 실행 미확인",
                                  "ファイル一致・実行未確認",
                                )
                              : c.manual
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · "))}
                  </p>
                  {(l.prompt !== undefined || l.reply) && (
                    <details>
                      <summary>{c.show}</summary>
                      <pre dir="auto">{l.prompt}</pre>
                      <pre dir="auto">{l.display}</pre>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
          <div className={css.card}>
            <strong data-intake-selected="" aria-live="polite">
              {c.selected} {selected.length} / {pending.length} · {side}
            </strong>
            {bad && <p role="alert">{s.issues[bad.issue]}</p>}
            {recheck && (
              <label className={css.confirm}>
                <input data-intake-recheck="" type="checkbox" onChange={() => requireSide(false)} />
                {x.confirm} · {side}
              </label>
            )}
            <label className={css.confirm}>
              <input
                data-intake-confirm=""
                type="checkbox"
                disabled={busy || !!transfer || !selected.length || !!bad || recheck}
                checked={approved === rows}
                onChange={(e) => approve(e.target.checked ? rows : undefined)}
              />
              {c.confirm}
            </label>
            <button
              type="button"
              className={action}
              data-intake-accept=""
              onClick={submit}
              disabled={busy || !!transfer || approved !== rows || !selected.length || !!bad || recheck}
            >
              {s.accept}
            </button>
          </div>
          <p className={css.note}>{c.mapInfo}</p>
          <div className={css.actions}>
            <button
              type="button"
              className={action}
              data-intake-save=""
              disabled={!selected.length || !!bad || busy || recheck || !!transfer}
              onClick={() => download(() => saveMapping(state.basis, lines), "private-input-map.json")}
            >
              {c.save}
            </button>
            <input
              type="file"
              ref={mapping}
              hidden
              data-intake-map=""
              onChange={(e) => {
                const f = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (f) void restore(f);
              }}
            />
            <button type="button" className={action} disabled={busy} onClick={() => mapping.current?.click()}>
              {c.restore}
            </button>
            <button
              type="button"
              data-intake-summary=""
              className={action}
              onClick={() => download(() => qualityReport(lines), "match-counts.json")}
            >
              {c.export}
            </button>
            <button
              type="button"
              data-intake-missing=""
              className={action}
              disabled={!pending.length}
              onClick={() => download(() => missingReport(plan, side, pending, lines), "pending.jsonl")}
            >
              {c.missing}
            </button>
          </div>
          {!single && <PortableDurations rawTexts={timings} />}
        </>
      )}
    </div>
  );
}

export function PortableIntake(props: IntakeProps) {
  const mistakes = useMemo(
    () => props.rows.some((row) => row.verdict === "fail") ? pastMistakes(props.plan, props.rows) : [],
    [props.rows, props.plan],
  );
  const t = useInterfaceText(),
    c = intakeText(t),
    x = sourceText(t);
  const [initial, seed] = useState<{ files: File[]; clear: () => void } | null>(null);
  const [saved, savedOk] = useState(true);
  const modeInput = useRef<HTMLSelectElement>(null);
  function switchTo(value: RouteChoice, files?: File[]) {
    seed(files ? { files, clear: () => seed(null) } : null);
    choose(value);
    savedOk(remember(value));
    modeInput.current?.focus();
  }
  const [mode, choose] = useState<RouteChoice>("auto"),
    [open, show] = useState(false);
  return (
    <details
      className={css.panel}
      data-intake=""
      onToggle={(e) => {
        if (e.currentTarget === e.target) {
          if (e.currentTarget.open) choose(preferred());
          else seed(null);
          show(e.currentTarget.open);
        }
      }}
    >
      <summary>{c.title}</summary>
      <PortableRecovery {...props} />
      <PortableStream {...props} />
      <PortableServiceLogs />
      <PortableSnapshotDiff plan={props.plan} />
      <ObservationRepeat plan={props.plan} />
      {!!mistakes.length && <ObservationScenario samples={mistakes} />}
      {open && (
        <>
          <label>
            {c.material}
            <select
              ref={modeInput}
              data-intake-mode=""
              value={mode}
              onChange={(e) => switchTo(e.target.value as RouteChoice)}
            >
              {routes.map((m) => (
                <option key={m} value={m}>
                  {m === "auto" ? x.auto : c[m]}
                </option>
              ))}
            </select>
          </label>
          <p className={css.note}>{c.private}</p>
          {mode !== "auto" && (
            <button
              className={action}
              type="button"
              data-source-forget=""
              onClick={() => {
                savedOk(remember("auto"));
                modeInput.current?.focus();
              }}
            >
              {x.forget}
            </button>
          )}
          {!saved && <p role="status">{x.blocked}</p>}
          <InitialMaterial.Provider value={initial}>
            {mode === "auto" ? (
              <DetectMaterial batch={props.plan.batch} onChoose={switchTo} />
            ) : mode === "chat" ? (
              <PortableConversation {...props} />
            ) : mode === "assertions" ? (
              <PortableAssertions {...props} />
            ) : mode === "duration" ? (
              <PortableDurations />
            ) : (
              <MatchDesk key={mode} mode={mode} {...props} />
            )}
          </InitialMaterial.Provider>
          <PortablePartitions />
        </>
      )}
    </details>
  );
}
