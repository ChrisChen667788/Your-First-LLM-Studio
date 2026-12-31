import {
  sides, stockSheets, stockTasks,
  type StockReport, type StockSide,
} from "./inventory";
import {readRecoverySource} from "./stock-recovery";

// The original and the additional files are independent full runs, never
// reconstructed from retry fragments. Keep the amount of local grading bounded.
export const maxStockRuns = 12;
export type StabilityIssue = "invalid" | "incomplete" | "settings" | "duplicate" | "limit";
export type StabilityRead = {report:StockReport} | {issue:StabilityIssue};

function complete(report:StockReport) {
  return report.stop === null && sides.every(side =>
    report[side].rows.length === stockTasks.length &&
    report[side].rows.every((row,index) => row.slot === index+1));
}

// The older report format has no run ID. Equal observations are counted
// conservatively once, even if the envelope was reordered or optional timing
// metadata was stripped. Filenames and request order are not identities.
function observation(report:StockReport) {
  return JSON.stringify(sides.map(side => report[side].rows.map(row =>
    [row.ms, row.status, row.status === "complete" ? row.output : null])));
}

function compatible(first:StockReport, next:StockReport) {
  return first.mode === next.mode && first.timeoutMs === next.timeoutMs &&
    first.budgetMs === next.budgetMs && sides.every(side => first[side].service === next[side].service);
}

export async function readStabilitySource(previous:readonly StockReport[], file:Blob):
  Promise<Awaited<ReturnType<typeof readRecoverySource>> | {issue:StabilityIssue}> {
  if (!previous.length || !previous.every(complete)) return {issue:"incomplete"};
  if (previous.length >= maxStockRuns) return {issue:"limit"};
  try {
    const {report,source} = await readRecoverySource(file);
    if (!complete(report)) return {issue:"incomplete"};
    if (!compatible(previous[0],report)) return {issue:"settings"};
    const key = observation(report);
    if (previous.some(run => observation(run) === key)) return {issue:"duplicate"};
    return {report,source};
  } catch { return {issue:"invalid"}; }
}

// Preserve the original reader contract for callers that only need the score.
export async function readStabilityRun(previous:readonly StockReport[], file:Blob):Promise<StabilityRead> {
  const next=await readStabilitySource(previous,file);
  return "issue" in next ? next : {report:next.report};
}

export function analyzeStockStability(runs:readonly StockReport[]) {
  if (runs.length < 2 || runs.length > maxStockRuns ||
    !runs.every(run => complete(run) && compatible(runs[0],run))) return null;
  const unique = [...new Map(runs.map(run => [observation(run),run])).values()];
  if (unique.length < 2) return null;
  const reviews = unique.map(run => stockSheets(run).review);
  const rows = stockTasks.map((_,index) => {
    function summary(side:StockSide) {
      // Compare exact answer strings separately from the default field grader.
      // Even differing key order or whitespace can yield the same grade.
      const answers = new Set<string>();
      const grades = new Set<"pass"|"fail">();
      for (const [i,run] of unique.entries()) {
        const row = run[side].rows[index];
        const grade = reviews[i]?.rows[index][side].result?.base;
        if (row.status !== "complete" || (grade !== "pass" && grade !== "fail")) return "gap";
        answers.add(row.output);
        grades.add(grade);
      }
      if (grades.size > 1) return "changed";
      if (grades.has("pass")) return answers.size === 1 ? "samePass" : "variedPass";
      return answers.size === 1 ? "sameFail" : "variedFail";
    }
    const A = summary("A"), B = summary("B");
    return {slot:index+1, A, B, paired:A !== "gap" && B !== "gap"} as const;
  });
  // A missing answer on either side excludes the task from both totals.
  // Do not silently choose just the two best rounds of a longer sequence.
  const paired = rows.filter(row => row.paired);
  const passes = (side:StockSide) => paired.filter(row =>
    row[side] === "samePass" || row[side] === "variedPass").length;
  return {
    rounds:unique.length, orderChanged:unique.some(r => r.order !== unique[0].order),
    paired:paired.length, excluded:rows.length-paired.length, rows,
    A:passes("A"), B:passes("B"),
  };
}
