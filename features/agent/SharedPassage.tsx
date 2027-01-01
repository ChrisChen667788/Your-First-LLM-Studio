import { useLayoutEffect, useRef, useState } from "react";
import type { Entry } from "./workload-records";
import { documentParts } from "./adoption-match-parts";
import { fingerprint, replaceSheet, sheetFor, type Sheet, type Draft } from "./revision-ledger";
import type { Originals } from "./revision-review";
import type { ReviewDeskProps } from "./RevisionDesk";
import type { RevisionWords } from "./revision-copy";
import css from "./Continuation.module.css";

export function SharedPassage({
  c,
  book,
  sheet,
  jobs,
  originals,
  onCommit,
  busy,
}: ReviewDeskProps & { c: RevisionWords; sheet: Sheet; jobs: Entry[]; originals: Originals }) {
  const { t } = c;
  const [line, set] = useState(0),
    [target, pick] = useState(""),
    [saved, show] = useState(false);
  const ticket = useRef(0);
  useLayoutEffect(() => {
    const sequence = ticket;
    return () => {
      sequence.current++;
    };
  }, [book, line, target, busy]);
  const d = sheet.drafts.find((r) => r.id === sheet.head)!;
  const parts = documentParts(originals.get(d.id)!);
  const candidates = jobs.filter((j) => j.id !== sheet.job);
  const dest = candidates.find((j) => j.id === target);
  if (!candidates.length && !d.citation) return null;
  const src = book.sheets?.find((s) => s.drafts.some((x) => x.id === d.citation?.draft));
  return (
    <details className={css.box} data-rv-quote="">
      <summary>
        {t(
          "在另一件工作中引用原段",
          "Reference a passage in another job",
          "在另一件工作中引用原段",
          "다른 작업에서 문단 참조",
          "別の作業で一節を引用",
        )}
      </summary>
      {src && d.citation && (
        <p>
          {c.originTitle} · #{jobs.findIndex((j) => j.id === src.job) + 1} / #
          {src.drafts.findIndex((x) => x.id === d.citation!.draft) + 1} / {d.citation.line + 1}
        </p>
      )}
      <small>
        {t(
          "为另一件工作建立独立草稿。只引用所选原段，重开时请提供该段。",
          "Start a separate draft with just this passage. Reselect it when reopening.",
          "為另一工作建立獨立草稿。只引用所選原段，重開時請提供該段。",
          "선택한 문단만 별도 초안으로 등록합니다. 재개 시 같은 문단이 필요합니다.",
          "選択した一節だけで別の下書きを作成します。再開時は同じ一節を選択してください。",
        )}
      </small>
      <label>
        {c.versions}
        <select
          value={line}
          onChange={(e) => {
            set(+e.target.value);
            show(false);
          }}
        >
          {parts.map((p, i) => (
            <option value={i} key={i}>
              #{i + 1}
            </option>
          ))}
        </select>
      </label>
      <pre dir="auto">{parts[line]?.text}</pre>
      <label>
        {c.pages[0]}
        <select
          value={target}
          data-rv-target=""
          onChange={(e) => {
            pick(e.target.value);
            show(false);
          }}
        >
          <option value="">—</option>
          {candidates.map((j) => (
            <option key={j.id} value={j.id}>
              #{jobs.indexOf(j) + 1} · {c.dayLabel(j.day)} · {c.outcomes[j.result]}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="cc-button"
        data-rv-cite=""
        disabled={
          busy ||
          !dest ||
          saved ||
          !!(
            dest &&
            sheetFor(book.sheets, dest).drafts.some(
              (x) => x.citation?.draft === d.id && x.citation.line === line,
            )
          )
        }
        onClick={async () => {
          if (!dest) return;
          const b = sheetFor(book.sheets, dest);
          const n = ++ticket.current;
          const digest = await fingerprint(book.binding, b.job, parts[line].text);
          if (n !== ticket.current) return;
          const node: Draft = {
            id: crypto.randomUUID(),
            kind: "draft",
            sent: false,
            order: "unknown",
            digest,
            citation: { draft: d.id, line, target: 0 },
            marks: [],
          };
          show(
            onCommit(
              {
                ...book,
                sheets: replaceSheet(book.sheets, {
                  ...b,
                  head: b.head ?? node.id,
                  drafts: b.drafts.concat(node),
                }),
              },
              false,
            ),
          );
        }}
      >
        {c.add}
      </button>
      {saved && (
        <p role="status">
          {c.confirm} · #{jobs.indexOf(dest!) + 1}
        </p>
      )}
    </details>
  );
}
