"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { TrialDigest } from "./locate-bridge";
import { returnWords } from "./return-check-copy";
import {
  backupLimit,
  emptyJournal,
  keyOf,
  linkEvidence,
  unlinkEvidence,
  verifiedSupplement,
  localKey,
  queue,
  readJournal,
  summaryFor,
  visitsIn,
  visits,
  type ExcerptSupplement,
  type EvidenceEffort,
  type Journal,
} from "./return-check-ledger";
import {
  commit,
  planMerge,
  privateCopy,
  saveChecked,
  undo,
  type Merge,
  type Snapshot,
} from "./return-check-archive";
import { Actual, Prediction, ReturnVisit } from "./ReturnCheckFields";
import { ReturnCheckEvidence } from "./ReturnCheckEvidence";
import ui from "./ReturnCheckDesk.module.css";

type Props = {
  locale: string;
  result?: TrialDigest;
  sample: boolean;
  supplement?: ExcerptSupplement;
  onUnlink?: () => void;
};
type Preview =
  { kind: "device"; raw: string; next: Journal } | { kind: "import"; plan: Merge } | { kind: "erase" };
const pages = ["new", "review", "returns", "archive"] as const;
type Page = (typeof pages)[number];
function Desk({ locale, result, sample, supplement, onUnlink }: Props) {
  const c = returnWords(locale);
  const [page, setPage] = useState<Page>("new");
  const [snapshot, setSnapshot] = useState<Snapshot>(() => ({ book: emptyJournal(sample) }));
  const [id, choose] = useState("");
  const [pendingOnly, filter] = useState(false);
  const [device, setDevice] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview>();
  const [text, say] = useState("");
  const [working, busy] = useState(false);
  const [generation, reset] = useState(0);
  const [move, focus] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const serial = useRef(0);
  const book = snapshot.book;
  const list = queue(book);
  const shown = pendingOnly ? list.filter((x) => x.info.state !== "reviewed") : list;
  const current = shown.find((x) => x.id === id) ?? shown[0];
  const chance = book.chances.find((g) => keyOf(g) === id) ?? book.chances[0];
  const summary = summaryFor(result, sample);
  const source = sample ? undefined : verifiedSupplement(supplement);
  const visitsNow = visitsIn(book);

  useLayoutEffect(() => {
    heading.current?.focus();
  }, [move]);
  useEffect(
    () => () => {
      serial.current++;
    },
    [],
  );
  function prep() {
    serial.current++;
    say("");
    setPreview(undefined);
  }
  function navigate(p: Page) {
    prep();
    setPage(p);
    choose(
      p === "returns" && current
        ? keyOf(current.c)
        : p === "review" && chance && page === "returns"
          ? (list.find((x) => keyOf(x.c) === keyOf(chance))?.id ?? "")
          : id,
    );
    focus((i) => i + 1);
  }
  function changed(s: Snapshot, row: string, p: Page) {
    prep();
    setSnapshot(s);
    choose(row);
    setPage(p);
    filter(false);
    say(c.done);
    reset((i) => i + 1);
    focus((i) => i + 1);
  }
  function accept(next: Journal, row: string) {
    changed(commit(snapshot, next), row, page === "new" ? "review" : page);
  }
  function saveEvidence(costs: EvidenceEffort, confirmed: boolean) {
    if (!current || !source || sample || working) return;
    try {
      const key = { ...current.c, number: current.t.number };
      const next = linkEvidence(book, key, source, costs, confirmed);
      // Keep the separately edited outcome form mounted.
      prep();
      setSnapshot(commit(snapshot, next));
      say(c.done);
      focus((n) => n + 1);
    } catch {
      say(c.invalid);
    }
  }
  async function removeEvidence() {
    const link = current?.t.evidence;
    if (!link || sample || working) return;
    const key = { ...current.c, number: current.t.number };
    prep();
    busy(true);
    const request = serial.current;
    try {
      const next = unlinkEvidence(book, key, link.token);
      // Revoke an existing device association without saving unrelated edits.
      // A stale window must never overwrite a newer device journal.
      if (device !== null) {
        const stored = readJournal(device, false);
        const previous = queue(stored).find((row) => row.id === current.id)?.t.evidence;
        if (previous?.token === link.token) {
          const ok = await saveChecked(device, unlinkEvidence(stored, key, link.token));
          if (request !== serial.current) return;
          if (ok.conflict) {
            say(c.stale);
            return;
          }
          setDevice(ok.raw);
        }
      }
      setSnapshot({ book: next });
      say(c.done);
      if (source?.token === link.token) onUnlink?.();
    } catch {
      if (request === serial.current) say(c.unsupported);
    } finally {
      busy(false);
      focus((n) => n + 1);
    }
  }
  async function importFile(file?: File) {
    prep();
    if (!file) return;
    const request = serial.current;
    if (file.size > backupLimit) {
      say(c.badFile);
      return;
    }
    try {
      const text = await file.text();
      if (request === serial.current) setPreview({ kind: "import", plan: planMerge(book, text) });
    } catch {
      if (request === serial.current) say(c.badFile);
    }
  }
  function download() {
    prep();
    try {
      const url = URL.createObjectURL(new Blob([privateCopy(book)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = sample ? "studio-practice.json" : "studio-private.json";
      try {
        a.click();
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      }
    } catch {
      say(c.unsupported);
    }
  }
  function read() {
    if (sample) return;
    prep();
    try {
      const raw = localStorage.getItem(localKey);
      if (raw === null) {
        setDevice(null);
        say(c.emptyStorage);
        return;
      }
      try {
        setPreview({ kind: "device", next: readJournal(raw, sample), raw });
      } catch {
        say(c.badFile);
      }
    } catch {
      say(c.unsupported);
    }
  }
  async function persist(erase: boolean) {
    if (working || sample) return;
    prep();
    busy(true);
    const request = serial.current;
    try {
      const ok = await saveChecked(device, erase ? null : book);
      if (request !== serial.current) return;
      if (ok.conflict) {
        say(c.stale);
        return;
      }
      setDevice(ok.raw);
      if (erase) changed({ book: emptyJournal(sample) }, "", "new");
      else say(c.saved);
    } catch {
      if (request === serial.current) say(c.unsupported);
    } finally {
      busy(false);
    }
  }
  function erase() {
    if (device === null || sample) changed({ book: emptyJournal(sample) }, "", "new");
    else void persist(true);
  }
  const common = { c, book, accept, fail: say };
  const totals = visitsNow.totals;
  return (
    <section className={ui.root} data-rc-root="" aria-busy={working}>
      <div className={ui.stack}>
        <h5 data-rc-heading="" ref={heading} tabIndex={-1}>
          {c.title} · {c[page]}
        </h5>
        <p>{c.intro}</p>
        <small>{sample ? c.sample : c.private}</small>
        {!!supplement && !sample && !source && <small role="status">{c.unverifiedDelivery}</small>}
        {source && (page === "new" || !current) && <small>{c.supplementHint}</small>}
        <div role="group" aria-label={c.title} className={ui.row}>
          {pages.map((p) => (
            <button
              type="button"
              key={p}
              className="cc-button"
              data-rc-page={p}
              disabled={working}
              aria-pressed={page === p}
              onClick={() => navigate(p)}
            >
              {c[p]}
            </button>
          ))}
        </div>
        <div className={ui.stats}>
          {(["due", "later", "reviewed"] as const).map((k) => (
            <span key={k}>
              {c[k]} <b data-rc-n={k}>{list.filter((x) => x.info.state === k).length}</b>
            </span>
          ))}
        </div>
        <div className={ui.row}>
          <span role="status" data-rc-status="">
            {text}
          </span>
          {snapshot.undo && (
            <button
              type="button"
              className="cc-link"
              data-rc-undo=""
              disabled={working}
              onClick={() => changed(undo(snapshot), id, page)}
            >
              {c.undo}
            </button>
          )}
        </div>
      </div>
      {page === "new" && (
        <Prediction {...common} target={id} result={summary} key={JSON.stringify(summary)} />
      )}
      {page === "review" && (
        <div className={ui.stack} inert={working}>
          {!!list.length && (
            <label>
              <input
                type="checkbox"
                checked={pendingOnly}
                data-rc-pending=""
                onChange={(e) => {
                  filter(e.target.checked);
                  say("");
                }}
              />{" "}
              {c.outstanding} · {shown.length} / {list.length}
            </label>
          )}
          {current ? (
            <>
              <label>
                {c.task}
                <select
                  data-rc-task=""
                  value={current.id}
                  onChange={(e) => {
                    choose(e.target.value);
                    say("");
                  }}
                >
                  {shown.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.id} · {c[x.info.state]} · {c[x.t.scope]}
                    </option>
                  ))}
                </select>
              </label>
              <Actual
                {...common}
                key={current.id + "." + generation}
                chance={current.c}
                t={current.t}
                evidence={
                  !sample && (source || current.t.evidence) ? (
                    <ReturnCheckEvidence
                      key={JSON.stringify([source, current.t.evidence])}
                      c={c}
                      chance={current.c}
                      task={current.t}
                      source={source}
                      busy={working}
                      go={(row) => {
                        filter(false);
                        choose(row);
                        say("");
                        focus((n) => n + 1);
                      }}
                      save={saveEvidence}
                      unlink={() => void removeEvidence()}
                    />
                  ) : null
                }
              />
            </>
          ) : (
            <p>{list.length ? c.outstanding + " · 0" : c.empty}</p>
          )}
        </div>
      )}
      {page === "returns" && (
        <>
          <div className={ui.band}>
            <small>{c.visitHint}</small>
            <strong>
              {c.eligible} · {visitsNow.eligible}
            </strong>
            <div className={ui.stats}>
              {[...visits, "pending", "unconfirmed"].map((k) => (
                <span key={k}>
                  {c[k as keyof typeof totals]} <b data-rc-visits={k}>{totals[k as keyof typeof totals]}</b>
                </span>
              ))}
            </div>
            {!sample &&
              (visitsNow.rate === undefined ? (
                <small>
                  {c.remaining} · {visitsNow.remaining}
                </small>
              ) : (
                <strong data-rc-rate="">
                  {c.rate} · {totals.self} / {visitsNow.eligible} ·{" "}
                  {new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(
                    visitsNow.rate,
                  )}
                </strong>
              ))}
          </div>
          {chance ? (
            <>
              <label>
                {c.chance}
                <select
                  data-rc-chance=""
                  value={keyOf(chance)}
                  onChange={(e) => {
                    choose(e.target.value);
                    say("");
                  }}
                >
                  {book.chances.map((x) => (
                    <option key={keyOf(x)} value={keyOf(x)}>
                      {keyOf(x)} · {c[x.visit?.kind ?? "pending"]}
                    </option>
                  ))}
                </select>
              </label>
              <ReturnVisit {...common} key={keyOf(chance) + "." + generation} chance={chance} />
            </>
          ) : (
            <p>{c.empty}</p>
          )}
        </>
      )}
      {page === "archive" && (
        <>
          <div className={ui.card}>
            <p>{c.saveInfo}</p>
            {!sample && list.some((x) => x.t.evidence) && <small>{c.linkPrivacy}</small>}
            <div className={ui.row}>
              {!sample && (
                <>
                  <button
                    type="button"
                    className="cc-button"
                    data-rc-load=""
                    disabled={working}
                    onClick={read}
                  >
                    {c.load}
                  </button>
                  <button
                    type="button"
                    className="cc-primary"
                    data-rc-save=""
                    disabled={!list.length || working || !!preview}
                    onClick={() => void persist(false)}
                  >
                    {c.store}
                  </button>
                </>
              )}
              <button
                type="button"
                className="cc-button"
                data-rc-download=""
                disabled={!list.length || working}
                onClick={download}
              >
                {c.export}
              </button>
            </div>
            <label className={ui.stack}>
              {c.import}
              <small>{c.importHint}</small>
              <input
                type="file"
                accept="application/json,.json"
                disabled={working}
                data-rc-file=""
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  void importFile(file);
                }}
              />
            </label>
            <button
              type="button"
              className="cc-link"
              data-rc-erase=""
              disabled={working || (!list.length && !device && !snapshot.undo)}
              onClick={() => {
                prep();
                setPreview({ kind: "erase" });
              }}
            >
              {c.erase}
            </button>
          </div>
          {preview && (
            <div className={ui.band} data-rc-preview={preview.kind}>
              {preview.kind === "device" && (
                <>
                  <span>
                    {c.replace} · {queue(preview.next).length}
                  </span>
                  <button
                    type="button"
                    className="cc-primary"
                    data-rc-open=""
                    onClick={() => {
                      setDevice(preview.raw);
                      changed(commit(snapshot, preview.next), "", "review");
                    }}
                  >
                    {c.open}
                  </button>
                </>
              )}
              {preview.kind === "import" && (
                <>
                  <div className={ui.stats}>
                    <span>
                      {c.added} {preview.plan.added}
                    </span>
                    <span>
                      {c.existing} {preview.plan.existing}
                    </span>
                    <span>
                      {c.returns} {preview.plan.visits}
                    </span>
                  </div>
                  {preview.plan.conflicts.length > 0 && (
                    <p role="alert">
                      {c.mismatch} · {preview.plan.conflicts.join(" / ")}
                    </p>
                  )}
                  <button
                    type="button"
                    className="cc-primary"
                    data-rc-merge=""
                    disabled={!preview.plan.merged}
                    onClick={() => {
                      if (preview.plan.merged) changed(commit(snapshot, preview.plan.merged), "", "review");
                    }}
                  >
                    {c.merge}
                  </button>
                </>
              )}
              {preview.kind === "erase" && (
                <>
                  <p>{c.warn}</p>
                  <button type="button" className="cc-button" data-rc-clear="" onClick={erase}>
                    {c.eraseNow}
                  </button>
                </>
              )}
              <button
                type="button"
                className="cc-link"
                data-rc-cancel=""
                onClick={() => {
                  prep();
                  focus((i) => i + 1);
                }}
              >
                {c.cancel}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
export default function ReturnCheckDesk(props: Props) {
  return <Desk key={props.sample ? "practice" : "personal"} {...props} />;
}
