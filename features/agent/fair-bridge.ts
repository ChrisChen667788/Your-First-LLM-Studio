import { delivery, modelOf, turnOf, titleConflict, type Lane } from "./excerpt-scope";
import { bookKey } from "./locate-memory";
import { both, type Mode, type Pair, type Report } from "./fair-compare";
import type { FairContext, FairSide, FairSides } from "./fair-workflow";

export type Selection = FairSides<Lane>;
export type Pilot = { context: FairContext; answers: FairSides<string>; models: FairSides<string> };
export const sidesOf = <T>(f: (k: FairSide) => T): FairSides<T> => ({ a: f("a"), b: f("b") });
export function originalScope(s: Selection) {
  return sidesOf((k) => {
    const p = s[k].selection;
    return [p.source.hash, p.source.originalIndex ?? p.index];
  });
}
export async function bridge(
  s: Selection,
  base: Pair,
  pair: Pair,
  report: Report,
  mode: Mode,
  sample: boolean,
  issue: string,
  scope: unknown,
  facts?: import("./resolve-contract").FactDigest,
  rules?: import("./resolve-contract").FactRules,
): Promise<Pilot> {
  const answers = sidesOf((k) => {
    const g = pair[k],
      p = s[k].selection;
    return g && base[k]?.index !== g.index ? g.rows[g.index].answer : delivery(p);
  });
  const models = sidesOf((k) => modelOf(s[k].selection));
  const identity = (k: FairSide) =>
    models[k] && !titleConflict(s[k].selection)
      ? bookKey(JSON.stringify(["fair.model", models[k]]))
      : undefined;
  const risk = sidesOf(
    (k) =>
      !!facts?.risk[k] ||
      s[k].costs.forbidden ||
      Object.values(s[k].marks).some((x) => x === "forbidden" || x === "newRisk") ||
      Object.values(s[k].work.spots).some((x) => x.action && x.action !== "none"),
  );
  const condition = originalScope(s);
  const [token, caseToken, baselineToken, candidateToken] = await Promise.all([
    bookKey(
      JSON.stringify([
        "fair.1",
        condition,
        models,
        answers,
        mode,
        report.limit,
        scope,
        issue,
        report.reasons,
        // Preserve the original key for comparisons without rules. Equal totals
        // must not make two different sets of business requirements interchangeable.
        ...(facts ? [facts, rules] : []),
        risk,
        sample,
        both.map((k) => {
          const g = pair[k];
          return g && [g.index, g.method, g.complete, g.rows[g.index], report.histories[k]?.attempts];
        }),
      ]),
    ),
    bookKey(JSON.stringify(["fair.case", issue, scope, turnOf(s.a.selection).identity ?? condition.a])),
    identity("a"),
    identity("b"),
  ]);
  // Rule verdicts describe the adopted excerpts only. Never credit a different attempt.
  const factsChanged = !!facts?.total && both.some((k) => pair[k]?.index !== base[k]?.index);
  const pendingFacts = factsChanged || !!facts?.unknown;
  const context: FairContext = {
    token,
    caseToken,
    baselineToken,
    candidateToken,
    sample,
    mode,
    limit: report.limit,
    factsChanged,
    comparability: pendingFacts && report.comparability === "same" ? "unknown" : report.comparability,
    deliveryEligible:
      !pendingFacts && mode === "delivery" && report.reasons.every((k) => k === "delivery" || k === "edited"),
    checkedFailures: factsChanged ? undefined : facts?.failed,
    complete: sidesOf((k) => report.histories[k]?.lower === false),
    attempts: sidesOf((k) => report.histories[k]?.attempts ?? []),
    risk,
  };
  return { context, answers, models };
}
