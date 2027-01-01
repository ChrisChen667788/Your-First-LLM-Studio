import { TableError } from "@/features/benchmark/reconcile-table-read";
import { parseBatch } from "./batch-scope";
import { parseNotices } from "./movement-notice-columns";
import { arrangeNotices, type Conflict, type NoticeChoice } from "./movement-notice-graph";
import { cutTime } from "./movement-notice-time";
import { noticeReasons } from "./movement-notice-reasons";
import type { ChangeSet, Period } from "./movement-types";
export type NoticeDraft = {
  kind: ChangeSet["kind"];
  text: string;
  start: string;
  end: string;
  zone: string;
  view: Period["view"];
  deduct: Period["deduct"];
  complete: boolean;
  choices: NoticeChoice[];
};
type NoticeRead = {
  set?: ChangeSet;
  error?: "time" | "source" | "columns" | "snapshot" | "empty";
  line?: number;
  conflicts: Conflict[];
  copies: number;
  future: number;
};
export const noticeExample = [
  "ID,Source,Op,Key,Prev,Target,Group,Qty,Unit,At,Published,Received",
  ...[
    "T1,S,set,0012,T0,,甲仓,10,kg",
    "T2,S,reverse,0014,T0,,乙仓,,kg",
    "T3,S,ship,0016,,,乙仓,8,kg",
    "T4,S,receive,0016,T3,,乙仓,8,kg",
    "T5,S,withdraw,0012,T1,T1,甲仓,,kg",
  ].map((row, i) => {
    const t = "2026-01-0" + (i + 2) + "T00:00Z";
    return [row, t, t, t].join(",");
  }),
].join("\n");
export const blankNotice = (): NoticeDraft => ({
  kind: "changes",
  text: "",
  start: "",
  end: "",
  zone: "+00:00",
  view: "net",
  deduct: "returned",
  complete: false,
  choices: [],
});
export const exampleForm = (): NoticeDraft => ({
  ...blankNotice(),
  text: noticeExample,
  start: "2026-01-01T00:00Z",
  end: "2026-01-06T00:00Z",
  complete: true,
});
export function readNotices(d: NoticeDraft, locale: string): NoticeRead {
  const empty = { conflicts: [], copies: 0, future: 0 };
  if (!d.text.trim()) return { ...empty, error: "empty" };
  const start = cutTime(d.start, d.zone),
    end = cutTime(d.end, d.zone);
  if (
    start === undefined ||
    end === undefined ||
    start > end ||
    cutTime("2026-01-01T00:00", d.zone) === undefined
  )
    return { ...empty, error: "time" };
  const period: Period = { start, end, zone: d.zone.trim(), view: d.view, deduct: d.deduct };
  const kind = d.kind;
  try {
    if (kind !== "changes") {
      const rows = parseBatch(d.text, "v2").filter((r) => ["detail", "subtotal", "total"].includes(r.kind));
      if (rows.some((r) => r.kind === "detail" && (!r.key || !r.value)))
        return { ...empty, error: "snapshot" };
      const complete = kind === "full" && d.complete;
      if (!rows.some((r) => r.kind === "detail")) return { ...empty, error: "snapshot" };
      return {
        ...empty,
        set: { kind, period, events: [], complete, snapshot: { rows, excluded: [], complete }, warnings: [] },
      };
    }
    const raw = parseNotices(d.text, d.zone);
    const { conflicts, copies, future, events, alternatives, orderAmbiguous } = arrangeNotices(
      raw,
      period,
      d.choices,
      noticeReasons(locale),
    );
    const warnings = [...new Set(events.flatMap((e) => (e.pending ? [e.pending] : [])))];
    return {
      conflicts,
      copies,
      future,
      set: { period, kind, events, complete: d.complete, alternatives, orderAmbiguous, warnings },
    };
  } catch (error) {
    return {
      ...empty,
      error:
        kind !== "changes"
          ? "snapshot"
          : error instanceof TableError && error.reason === "header"
            ? "columns"
            : "source",
      line: error instanceof TableError ? error.line : undefined,
    };
  }
}
