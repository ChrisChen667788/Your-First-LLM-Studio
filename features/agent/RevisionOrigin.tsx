import { useEffect, useId, useRef, useState } from "react";
import type { Entry } from "./workload-records";
import type { Category } from "./workload-types";
import { originWords } from "./revision-origin-copy";
import {
  compareGrades,
  decideOrigin,
  originOwners,
  readOriginFiles,
  type OriginAttempt,
  type OriginState,
} from "./revision-origin";
import css from "./Continuation.module.css";
import style from "./AdoptionSources.module.css";

type Props = {
  locale: string;
  job: Entry;
  category: Category;
  sample: boolean;
  dependents: number[];
  value?: OriginState;
  onChange: (value: OriginState | undefined) => void;
};
type Comparison = ReturnType<typeof compareGrades>;
type Pending = { change?: OriginState; context: string };
const pageSize = 8;
async function decode(files: File[], reads: Set<FileReader>) {
  if (files.length > 2 || files.reduce((n, f) => n + f.size, 0) > 1048576) throw Error("size");
  return Promise.all(
    files.map(
      (file) =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reads.add(reader);
          reader.onloadend = () => {
            reads.delete(reader);
            try {
              if (!(reader.result instanceof ArrayBuffer)) throw Error("file");
              resolve(new TextDecoder("utf-8", { fatal: true }).decode(reader.result));
            } catch {
              reject(Error("file"));
            }
          };
          reader.readAsArrayBuffer(file);
        }),
    ),
  );
}
function cancel(reads: Set<FileReader>) {
  for (const reader of reads) reader.abort();
  reads.clear();
}

export default function RevisionOrigin({
  locale,
  job,
  category,
  sample,
  dependents,
  value,
  onChange,
}: Props) {
  const c = originWords(locale),
    group = useId();
  const [rows, setRows] = useState<OriginAttempt[]>([]),
    [pick, setPick] = useState<OriginAttempt>();
  const [owner, setOwner] = useState<OriginState["owner"]>("unknown"),
    [late, setLate] = useState(false);
  const [pending, setPending] = useState<Pending>(),
    [comparison, setComparison] = useState<Comparison>();
  const [error, warn] = useState<"source" | "grade">(),
    [busy, wait] = useState(false),
    [typing, edit] = useState(false),
    [page, move] = useState(0);
  const ticket = useRef(0),
    reads = useRef(new Set<FileReader>()),
    paste = useRef<HTMLTextAreaElement>(null),
    box = useRef<HTMLDetailsElement>(null),
    confirm = useRef<HTMLButtonElement>(null),
    review = useRef<HTMLButtonElement>(null);
  const context = JSON.stringify([job.id, job.task, value, dependents]);
  const approval = pending?.context === context ? pending : undefined;
  useEffect(() => {
    const active = reads.current,
      sequence = ticket;
    return () => {
      sequence.current++;
      cancel(active);
    };
  }, []);
  useEffect(() => {
    if (approval) confirm.current?.focus();
  }, [approval]);
  function select(row?: OriginAttempt) {
    setPending(undefined);
    setPick(row);
    setLate(false);
    setOwner(row && row.stamp === value?.source?.stamp ? value.owner : "unknown");
  }
  function clear(keepText = false) {
    ticket.current++;
    cancel(reads.current);
    warn(undefined);
    wait(false);
    setRows([]);
    move(0);
    select();
    setComparison(undefined);
    if (!keepText) {
      edit(false);
      if (paste.current) paste.current.value = "";
    }
  }
  async function load(files: File[], raw?: string, adjust = false) {
    if (!adjust) clear(!!raw && raw === paste.current?.value);
    setComparison(undefined);
    setPending(undefined);
    warn(undefined);
    wait(true);
    const next = ++ticket.current;
    cancel(reads.current);
    try {
      const contents = raw === undefined ? await decode(files, reads.current) : [raw];
      if (next !== ticket.current) return;
      const data = await readOriginFiles(contents, raw === undefined);
      if (next !== ticket.current) return;
      if (adjust) setComparison(compareGrades(rows, data));
      else {
        edit(false);
        if (paste.current) paste.current.value = "";
        setRows(data);
        const restored = data.find((r) => r.stamp === value?.source?.stamp);
        if (restored) {
          select(restored);
          move(Math.floor((restored.position - 1) / pageSize));
        }
      }
    } catch {
      if (next === ticket.current) warn(adjust ? "grade" : "source");
    } finally {
      if (next === ticket.current) {
        cancel(reads.current);
        wait(false);
      }
    }
  }
  const status = (mark: { pass: boolean; score: number }) =>
    [mark.pass ? c.src.pass : c.src.fail, mark.score].join(" · ");
  const gradeChange = (original?: Parameters<typeof status>[0], adjusted?: Parameters<typeof status>[0]) =>
    original && (
      <div>
        {c.src.upstream} · {status(original)}
        {adjusted && " → " + status(adjusted)}
      </div>
    );
  function apply() {
    if (!approval) return;
    onChange(approval.change);
    clear();
    box.current?.querySelector("summary")?.focus();
  }
  function example() {
    const earlier = {
      role: "assistant",
      model: category.original,
      batch_id: "a",
      request_id: "one",
      status: "cancelled",
    };
    const later = {
      role: "assistant",
      model: category.planned,
      batch_id: "b",
      request_id: "one",
      status: "regenerated",
      content: "0012 · 12 " + c.sampleText,
    };
    void load(
      [],
      JSON.stringify({
        model: category.planned,
        messages: [earlier, { ...earlier, status: "late", content: "0012 · 21 " + c.sampleText }, later],
      }),
    );
  }
  return (
    <details
      ref={box}
      data-rev-origin=""
      onToggle={(e) => {
        if (!e.currentTarget.open) clear();
      }}
    >
      <summary>
        {c.heading} · {c.outcomes[value?.owner ?? "unknown"]}
      </summary>
      <div className={css.box + " " + style.box}>
        <small>{c.scope}</small>
        <div>
          {c.result} · <bdi>{category.name}</bdi> · {c.outcomes[job.result]}
        </div>
        {value?.source && (
          <div className={style.row}>
            <span>
              {c.self} · {c.outcomes[value.owner]} · #{value.source.position} ·{" "}
              {c.status[value.source.status]}
            </span>
            {gradeChange(value.source.original, value.source.adjusted)}
            <small>
              {rows.length
                ? rows.some((r) => r.stamp === value.source?.stamp)
                  ? c.sameFile
                  : c.changedFile
                : c.verify}
            </small>
          </div>
        )}
        <label>
          {c.src.file} · 1 MiB
          <input
            data-origin-file=""
            type="file"
            multiple
            accept=".txt,.md,.json,.jsonl,.ndjson,.log"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (files.length) void load(files);
            }}
          />
        </label>
        <small>{c.src.formats}</small>
        <label>
          {c.src.paste}
          <textarea
            data-origin-paste=""
            ref={paste}
            spellCheck={false}
            autoComplete="off"
            dir="auto"
            rows={2}
            maxLength={1048577}
            onChange={(e) => {
              clear(true);
              edit(!!e.target.value.trim());
            }}
          />
        </label>
        <div className={css.row}>
          <button
            data-origin-action="read"
            className="cc-button"
            type="button"
            disabled={busy || !typing}
            onClick={() => void load([], paste.current?.value ?? "")}
          >
            {c.src.preview}
          </button>
          {sample && (
            <button type="button" data-origin-action="sample" className="cc-link" onClick={example}>
              {c.sample}
            </button>
          )}
          <button
            type="button"
            className="cc-link"
            onClick={() => {
              clear();
              paste.current?.focus();
            }}
          >
            {c.src.clear}
          </button>
        </div>
        {error && <div role="alert">{error === "source" ? c.src.failed : c.invalid}</div>}
        {rows.length > 0 && (
          <>
            <small role="status">{c.order}</small>
            {rows.length > pageSize && (
              <label>
                {c.src.turn}
                <select
                  value={page}
                  onChange={(e) => {
                    move(Number(e.target.value));
                    setPending(undefined);
                  }}
                >
                  {Array.from({ length: Math.ceil(rows.length / pageSize) }, (_, i) => (
                    <option key={i} value={i}>
                      {i * pageSize + 1}–{Math.min((i + 1) * pageSize, rows.length)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {rows.slice(page * pageSize, page * pageSize + pageSize).map((r) => (
              <div className={style.row} key={r.stamp}>
                <label>
                  <input
                    data-origin-pick={r.position}
                    type="radio"
                    name={group}
                    checked={pick === r}
                    disabled={!r.text || busy}
                    onChange={() => select(r)}
                  />
                  #{r.position} · {c.status[r.status]} · {c.segment} {r.segment}
                </label>
                <small>
                  {c.header} · <bdi>{r.fileModel ?? "—"}</bdi> / {c.message} ·{" "}
                  <bdi>{r.model ?? c.unknown}</bdi>
                </small>
                {(r.instance || r.template) && (
                  <small>
                    {c.instance} · <bdi>{r.instance ?? "—"}</bdi> / {c.template} ·{" "}
                    <bdi>{r.template ?? "—"}</bdi>
                  </small>
                )}
                {(r.request || r.batch || r.candidate !== undefined || r.attempt !== undefined) && (
                  <small>
                    {c.batchNo} {r.batch ?? "—"} · {c.request} {r.request ?? "—"} · {c.attemptNo}{" "}
                    {r.attempt ?? "—"} · {c.position} {r.candidate ?? "—"}
                  </small>
                )}
                {r.ambiguous && <strong>{c.ambiguous}</strong>}
                {r.mark && (
                  <small>
                    {c.src.coords} · {r.mark.test} / {r.mark.column}
                  </small>
                )}
                {gradeChange(r.mark?.score, r.mark && comparison?.adjusted.get(r.mark.key))}
                {r.text && (
                  <pre dir="auto" tabIndex={0}>
                    {r.text}
                  </pre>
                )}
              </div>
            ))}
            {rows.some((r) => r.unverifiedScore) && (
              <small>
                {c.invalid} {c.gradeRule}
              </small>
            )}
            {rows.every((r) => r.mark) && (
              <>
                <label>
                  {c.update}
                  <input
                    type="file"
                    accept=".json"
                    data-origin-grade=""
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void load([file], undefined, true);
                    }}
                  />
                </label>
                <small>{c.gradeRule}</small>
                {comparison && (
                  <div role="status">
                    {c.mean} · {Number(comparison.before.mean.toFixed(6))} →{" "}
                    {Number(comparison.after.mean.toFixed(6))}
                    <br />
                    {c.src.pass} · {comparison.before.passed} → {comparison.after.passed} / {rows.length}
                  </div>
                )}
              </>
            )}
          </>
        )}
        {pick && (
          <strong>
            {c.src.turn} #{pick.position} · <bdi>{pick.model ?? c.unknown}</bdi>
          </strong>
        )}
        {pick?.status === "late" && (
          <label>
            <input
              type="checkbox"
              checked={late}
              onChange={(e) => {
                setLate(e.target.checked);
                setPending(undefined);
              }}
            />
            {c.usedLate}
          </label>
        )}
        <label>
          {c.self}
          <select
            data-origin-owner=""
            value={owner}
            onChange={(e) => {
              setOwner(e.target.value as OriginState["owner"]);
              setPending(undefined);
            }}
          >
            {originOwners.map((k) => (
              <option key={k} value={k}>
                {c.outcomes[k]}
                {k === "planned" ? " · " + category.planned : ""}
              </option>
            ))}
          </select>
        </label>
        <small>{c.recording}</small>
        <div className={css.row}>
          <button
            type="button"
            ref={review}
            className="cc-button"
            data-origin-action="preview"
            disabled={
              busy ||
              !!error ||
              typing ||
              ((rows.length > 0 || !!value?.source) && !pick) ||
              (pick?.status === "late" && !late)
            }
            onClick={() =>
              setPending({ context, change: decideOrigin(owner, pick, late, comparison, value) })
            }
          >
            {c.review}
          </button>
          {value && (
            <button
              type="button"
              className="cc-link"
              data-origin-action="remove"
              disabled={busy}
              onClick={() => setPending({ context })}
            >
              {c.drop}
            </button>
          )}
        </div>
        {approval && (
          <div className={style.row}>
            <div role="status">
              <strong>
                {c.outcomes[value?.owner ?? "unknown"]} →{" "}
                {approval.change ? c.outcomes[approval.change.owner] : c.drop}
              </strong>
              {approval.change?.source &&
                gradeChange(approval.change.source.original, approval.change.source.adjusted)}
              <div>{c.effect}</div>
              <div>
                {c.draftNo} · {dependents.map((n) => "#" + n).join(" · ") || "—"}
              </div>
              <div>
                {c.pages[1]} · <bdi>{category.name}</bdi> · {c.dayLabel(job.day)}
              </div>
            </div>
            <div className={css.row}>
              <button
                className="cc-button"
                type="button"
                data-origin-action="confirm"
                ref={confirm}
                onClick={apply}
              >
                {approval.change ? c.saveOrigin : c.drop}
              </button>
              <button
                className="cc-link"
                type="button"
                onClick={() => {
                  setPending(undefined);
                  review.current?.focus();
                }}
              >
                {c.cancel}
              </button>
            </div>
          </div>
        )}
      </div>
    </details>
  );
}
