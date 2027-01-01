import type { FairContext, FairSide, BlindDigest, EffortDigest } from "./fair-workflow";
import { both, type Pair, type Report, type Hazard } from "./fair-compare";
import type { FactDigest } from "./resolve-contract";
import type { Step } from "./resolve-plan";

export type Signals = { token: string; blind?: BlindDigest; effort?: EffortDigest; choice?: string };
export type Kind =
  | Hazard
  | "risk"
  | "fact"
  | "scope"
  | "grade"
  | "cost"
  | "start"
  | "end"
  | "time"
  | "confirm"
  | "record"
  | "queue"
  | "ready"
  | "add"
  | "decision"
  | "history"
  | "cap"
  | "preference";
export type Task = { key: string; kind: Kind; side?: FairSide; attempt?: number; optional?: boolean };
export type Jump = Step & {
  target: string;
  side?: FairSide;
  task: Kind;
  source: "local" | "request" | "log" | "manual";
  warning?: boolean;
};
type Page = "input" | "blind" | "effort" | "choice" | "excerpt";
type Action = Pick<Jump, "target" | "side" | "task" | "source" | "warning"> & { page: Page };
export function work(
  ctx: FairContext,
  report: Report & { partialSides?: FairSide[] },
  pair: Pair,
  signals: Signals | undefined,
  hasOwn: Record<FairSide, boolean>,
  suggested: boolean,
  fact?: FactDigest,
) {
  const tasks: Task[] = [],
    actions: Jump[] = [];
  const add = (kind: Kind, side?: FairSide, attempt?: number, optional = false) => {
    const key = [kind, side, attempt].join("/");
    if (!tasks.some((t) => t.key === key)) tasks.push({ key, kind, side, attempt, optional });
    return key;
  };
  const action = (a: Action, covers: string[], requires: string[] = [], extra: string[] = []) => {
    if (!covers.length) return;
    const id = [a.page, a.side, a.target, a.source, a.task].join(".");
    const old = actions.find((x) => x.id === id);
    if (old) {
      old.covers = [...new Set([...old.covers, ...covers])];
      return;
    }
    actions.push({ ...a, id, covers: [...new Set(covers)], requires: [...requires], extra });
  };
  const live = signals?.token === ctx.token ? signals : undefined;
  const blind = live?.blind?.token === ctx.token ? live.blind : undefined;
  const effort = live?.effort?.token === ctx.token ? live.effort : undefined;
  const has = (k: Hazard) => report.reasons.includes(k);
  const stop = both.some((k) => ctx.risk[k] || blind?.risk[k]) || live?.choice === "pause";
  if (stop) {
    for (const k of both)
      if (ctx.risk[k] || blind?.risk[k]) {
        const risk = add("risk", k);
        if (fact?.risk[k])
          action({ page: "excerpt", task: "fact", side: k, source: "local", target: "pt-open=fact" }, [risk]);
        else if (blind?.risk[k])
          action({ page: "blind", task: "risk", side: k, source: "local", target: "bp-replay" }, [risk]);
        else
          action({ page: "excerpt", task: "risk", side: k, source: "local", target: "ex-edit=" + k }, [risk]);
      }
    if (!tasks.length)
      action({ page: "choice", task: "risk", source: "local", target: "cp-verdict" }, [add("risk")]);
    return { tasks, actions, stop };
  }
  const identity: string[] = [];
  if (has("task") || has("same") || has("partial")) {
    for (const k of ["same", "task", "partial"] as const)
      if (has(k)) {
        if (k === "partial") {
          if (!report.partialSides?.length) identity.push(add(k));
          for (const side of report.partialSides ?? []) {
            const key = add(k, side);
            identity.push(key);
            action(
              { page: "excerpt", task: k, side, source: "local", target: "ex-edit=" + side, warning: true },
              [key],
            );
          }
          continue;
        }
        const key = add(k);
        identity.push(key);
        action(
          {
            page: "excerpt",
            task: k,
            source: "local",
            target: k === "task" ? "ex-verify" : "ex-relation",
            warning: true,
          },
          [key],
        );
      }
  }
  const sources: string[] = [];
  for (const side of both) {
    const g = pair[side],
      r = g?.rows[g.index];
    const missing: Kind[] = [];
    if (!r?.layers.actual?.length) missing.push("input");
    if (g?.manual || (r && !r.model)) missing.push("identity");
    if (g?.collision || r?.conflict) missing.push("collision");
    if (g && report.histories[side]?.lower) missing.push("order");
    if (g && g.method === "unknown") missing.push("picked");
    if (r && has("budget") && report.budgets?.missing.some((k) => r.budget[k] === undefined))
      missing.push("budget");
    const keys = missing.map((kind) => add(kind, side));
    sources.push(...keys);
    if (!keys.length) continue;
    const common = {
      page: "input",
      target: "fi-bind=" + side,
      task: missing[0],
      side,
      warning: true,
    } as const;
    // Each key is scoped to this side of this in-memory pair. A new token discards the entire plan.
    const fields = missing.map((k) => side + ":" + k);
    if (hasOwn[side] && !g)
      action(
        { ...common, source: "request" },
        keys,
        identity,
        fields.map((x) => "original:" + x),
      );
    action(
      { ...common, source: "log" },
      keys,
      identity,
      fields.map((x) => "log:" + x),
    );
    if (g && !missing.some((k) => ["collision", "identity", "input", "budget"].includes(k)))
      action({ ...common, target: "fi-check=" + side, source: "local" }, keys, identity);
  }
  const gates = [...identity, ...sources];
  const remainder: string[] = [];
  for (const k of report.reasons) {
    if (k === "delivery" || (k === "edited" && ctx.mode === "delivery") || tasks.some((t) => t.kind === k))
      continue;
    const key = add(k);
    remainder.push(key);
    if (
      suggested &&
      [
        "order",
        "limited",
        "edited",
        "failed",
        "materials",
        "role",
        "position",
        "budget",
        "leak",
        "picked",
        "coverage",
      ].includes(k)
    )
      action(
        { page: "input", task: "materials", target: "fi-suggest", source: "local", warning: true },
        [key],
        gates,
      );
    // A visible difference without a supported remedy is a blocker, not a repair action.
  }
  const evidence = [...gates, ...remainder];
  if (ctx.factsChanged) {
    const key = add("scope");
    action(
      { page: "input", task: "scope", target: "fi-restore", source: "local", warning: true },
      [key],
      identity,
    );
    evidence.push(key);
  } else if (fact?.unknown || both.some((k) => !!fact?.failed[k] && blind?.outcome[k] === "pass")) {
    const key = add("fact");
    action(
      { page: "excerpt", task: "fact", target: "pt-open=fact", source: "local", warning: true },
      [key],
      identity,
    );
    evidence.push(key);
  }
  const reviewed = ctx.mode === "delivery" ? blind?.deliveryVerified : blind?.verified;
  const beforeCosts = [...evidence];
  if (!reviewed || blind?.disagreement) {
    const key = add("grade");
    beforeCosts.push(key);
    action(
      {
        page: "blind",
        task: "grade",
        source: "local",
        target: blind ? "bp-replay" : "bp-open",
        warning: !!blind,
      },
      [key],
      evidence,
    );
  }
  add("preference", undefined, undefined, true);
  if (ctx.mode === "delivery") {
    const jobs: string[] = [];
    if (!effort) {
      action(
        { page: "effort", task: "cost", target: "ep-input=deadline", source: "manual" },
        [add("cost")],
        beforeCosts,
      );
    } else {
      for (const side of both) {
        const fields = effort.fields?.[side] ?? [];
        const group: string[] = [];
        let first = "";
        for (const field of fields) {
          const match = /^(\d+)-(start|end|delivery)$/.exec(field);
          const name: Kind =
            field === "confirm"
              ? "confirm"
              : match
                ? match[2] === "delivery"
                  ? "time"
                  : match[2] === "start"
                    ? "start"
                    : "end"
                : field === "ready" || field === "queue" || field === "add"
                  ? field
                  : "record";
          const event = /^event-(\d+)$/.exec(field);
          const key = add(
            name,
            side,
            match ? Number(match[1]) + 1 : event ? Number(event[1]) + 1 : undefined,
          );
          jobs.push(key);
          const target =
            field === "confirm" || field === "add"
              ? "ep-" + field + "=" + side
              : "ep-input=" + side + "-" + field.replace(/^event-(\d+)$/, "work-$1-start");
          if (field !== "confirm") {
            group.push(key);
            if (!first) first = target;
          }
          action(
            { page: "effort", task: name, target, source: "manual", side },
            [key],
            field === "confirm" ? [...beforeCosts, ...group] : beforeCosts,
          );
        }
        if (group.length > 1)
          action({ page: "effort", task: "cost", target: first, side, source: "manual" }, group, beforeCosts);
        if (!fields.length && !effort.complete[side]) {
          const key = add("record", side);
          jobs.push(key);
          action(
            { page: "effort", target: "ep-side=" + side, side, task: "record", source: "local" },
            [key],
            beforeCosts,
          );
        }
      }
      if (both.some((k) => effort.overLimit[k] === null) && !jobs.length)
        action(
          { page: "effort", task: "cap", target: "ep-input=deadline", source: "manual" },
          [add("cap")],
          beforeCosts,
        );
    }
  } else add("cost", undefined, undefined, true);
  const required = tasks.filter((t) => !t.optional).map((t) => t.key);
  if (live?.choice !== "same") {
    const pending = live?.choice === "queue";
    action(
      {
        page: "choice",
        task: pending ? "history" : "decision",
        target: pending
          ? "cp-verdict"
          : live?.choice && ["identity", "other", "invalid", "full"].includes(live.choice)
            ? "cp-title"
            : "cp-confirm",
        source: "local",
      },
      [add(pending ? "history" : "decision")],
      required,
    );
  }
  return { tasks, actions, stop };
}
