import { validCost } from "./batch-review";
import { unionSeconds } from "./crossover-time";

type Span = [number, number];
type Attempt = {
  span: Span;
  request: string;
  version: string;
  id: string;
  retry: boolean;
  rerun: boolean;
  late: boolean;
};
const fields = ["wait", "evidence", "review", "redo"] as const;
type Kind = (typeof fields)[number];
const seconds = (ms: number) => ms / 1000;

// All offsets are on one delivery clock. A request ID alone identifies neither the
// winning reply nor a business event. Use a manually selected immutable attempt.
export function movementCost(raw: string) {
  const spans: Record<Kind, Span[]> = { wait: [], evidence: [], review: [], redo: [] };
  const attempts: Attempt[] = [];
  const rows = raw.trim().split(/\r?\n/u);
  const seen = new Set<string>();
  let invalid: number | undefined;
  let duplicates = 0;
  if (rows.length > 128 || raw.length > 16384) invalid = 1;
  for (let i = 0; !invalid && i < rows.length; i++) {
    if (!rows[i].trim()) continue;
    const row = rows[i].split(/[,\t，]/u).map((x) => x.trim());
    const kind = fields.find((x) => x === row[0]);
    const start = validCost(row.at(-2) ?? ""),
      end = validCost(row.at(-1) ?? "");
    const validId = (v: string) =>
      !!v && v.length <= 128 && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(v);
    if (
      !kind ||
      start === undefined ||
      end === undefined ||
      end < start ||
      (kind === "wait" ? row.length !== 5 || !validId(row[1]) || !validId(row[2]) : row.length !== 3)
    ) {
      invalid = i + 1;
      break;
    }
    const span: Span = [Math.round(start * 1000), Math.round(end * 1000)];
    const id = JSON.stringify([...row.slice(0, -2), ...span]);
    if (seen.has(id)) {
      duplicates++;
      continue;
    }
    seen.add(id);
    spans[kind].push(span);
    if (kind === "wait")
      attempts.push({ span, id, request: row[1], version: row[2], retry: false, late: false, rerun: false });
  }
  const ready = !invalid && seen.size > 0;
  const all = Object.values(spans).flat();
  const total = unionSeconds(all);
  const overlap = all.reduce((sum, [s, e]) => sum + e - s, 0) - total;
  attempts.sort((x, y) => x.span[0] - y.span[0] || x.span[1] - y.span[1]);
  for (const a of attempts) {
    a.retry = attempts.some(
      (b) => b.span[0] < a.span[0] && b.request === a.request && b.version === a.version,
    );
    a.rerun = attempts.some((b) => b.span[0] < a.span[0] && b.version !== a.version) && !a.retry;
    a.late = attempts.some((b) => b.span[0] > a.span[0] && b.span[1] < a.span[1]);
  }
  const duration = (key: Kind) => seconds(unionSeconds(spans[key]));
  return {
    invalid,
    duplicates,
    attempts: ready ? attempts : [],
    times: ready
      ? {
          wait: duration("wait"),
          evidence: duration("evidence"),
          review: duration("review"),
          redo: duration("redo"),
          overlap: seconds(overlap),
          total: seconds(total),
          retries: attempts.filter((x) => x.retry).length,
          retryWait: seconds(unionSeconds(attempts.filter((x) => x.retry).map((x) => x.span))),
        }
      : undefined,
  };
}
