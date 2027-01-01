import type { Manifest, BatchRules } from "./batch-types";
import type { Change, ChangeSet, Position } from "./movement-types";
import { movementReport } from "./movement-report";
import { decimal } from "./batch-ledger-money";
import { replay } from "./movement-ledger";
import {
  authoritative,
  scopeOf,
  conflictKey,
  sameFact,
  independent,
  validate,
  type Item,
  type Issue,
} from "./statement-resolve-events";
import type { Claim, Doubt, Finding, FindingKind, Paper, Resolution } from "./statement-types";

export { conflictKey };
type Proposal = { item: Item; event: Change };
type Entry = Proposal & { support: Proposal[]; via?: Claim };
const unique = (ids: string[]) => Array.from(new Set(ids.filter(Boolean)));
function append<T>(m: Map<string, T[]>, key: string, x: T) {
  const row = m.get(key) ?? [];
  row.push(x);
  m.set(key, row);
}
function matching(a: Claim, b: Claim) {
  return (
    (!a.order || !b.order || a.order === b.order) &&
    (!a.group || !b.group || a.group === b.group) &&
    (!a.key || !b.key || a.key === b.key)
  );
}
function references(a: Claim, b: Claim) {
  return (
    matching(a, b) &&
    ((!!a.evidence.trim() && a.evidence.trim() === b.evidence.trim()) ||
      (!!a.notice.trim() && a.notice.trim() === b.notice.trim()))
  );
}

// Rebuild from the currently authorized excerpts every time. Earlier results,
// the visible order and model answers carry no authority in this calculation.
export function resolve(paper: Paper, base: Manifest, rules: BatchRules, manual?: ChangeSet): Resolution {
  const fragments = new Map(paper.fragments.map((f) => [f.id, f]));
  const findings = new Map<string, Finding>(),
    issues = new Map<string, Doubt>();
  const items: Item[] = [];

  const links: Resolution["links"] = [];
  const events: Change[] = [];
  const { period } = paper;
  function record(c: Claim, kind: FindingKind, related?: string[]) {
    findings.set(c.id, { id: c.id, kind, ...(related?.length ? { related } : {}) });
  }
  function doubt(c: Claim, kind: Issue, targets: string[] = [], group?: string) {
    const keys = unique([c.key.trim()]);
    const id = JSON.stringify([kind, group ?? c.id]);
    const q = issues.get(id) ?? { id, kind, claims: [], keys: [], targets: [] };
    q.keys = unique([...q.keys, ...keys]);
    q.claims = unique([...q.claims, c.id]);
    q.targets = unique([...q.targets, ...targets]);
    issues.set(id, q);
    record(c, kind === "target" ? "ambiguous" : kind, targets);
    return q;
  }
  const byId = new Map<string, Item>();
  const repeated = new Set<string>();
  const ids = new Set<string>();
  for (const c of paper.claims) {
    if (ids.has(c.id)) repeated.add(c.id);
    ids.add(c.id);
  }
  for (const c of paper.claims) {
    const f = fragments.get(c.fragment);
    if (
      !f ||
      !Number.isInteger(c.start) ||
      !Number.isInteger(c.end) ||
      c.start < 0 ||
      c.end <= c.start ||
      c.end > f.text.length ||
      !f.text.slice(c.start, c.end).trim() ||
      repeated.has(c.id) ||
      paper.fragments.filter((y) => y.id === c.fragment).length !== 1
    ) {
      doubt(c, "scope");
      continue;
    }
    const item = { c, f, text: f.text.slice(c.start, c.end) };
    items.push(item);
    byId.set(c.id, item);
  }
  const groups = new Map<string, Proposal[]>();
  const copies: Item[] = [],
    questions: Item[] = [];
  for (const item of items) {
    const { c, f } = item;
    if (scopeOf(c, f) === "other") {
      record(c, "scope");
      continue;
    }
    // A later receipt only has effect through its checked reply link.
    // Referencing an original as "via" must never remove it from the initial record.
    if (!f.early || c.layer === "example" || ["example", "proposal", "ask", "deny"].includes(c.intent)) {
      record(c, "excluded");
      continue;
    }
    if (scopeOf(c, f) !== "current") {
      doubt(c, "scope");
      continue;
    }
    if (c.intent === "withdraw") {
      questions.push(item);
      continue;
    }
    if (!independent(c) || c.intent === "relay" || ["quote", "nested"].includes(c.layer)) {
      copies.push(item);
      continue;
    }
    if (c.intent !== "confirm") {
      if (c.key || c.qty || c.notice || /\d/.test(item.text)) doubt(c, "evidence");
      else record(c, "excluded");
      continue;
    }
    const event = validate(item, paper, base, rules);
    if (typeof event === "string") {
      doubt(c, event);
      continue;
    }
    append(groups, conflictKey(c), { item, event });
  }

  const proposed: Entry[] = [];
  for (const [key, group] of groups) {
    const outcomes = new Set(
      group.map(({ event: e }) => JSON.stringify([e.op, e.unit, String(decimal(e.qty!))])),
    );
    const choices = group.filter((x) => x.item.c.selected?.trim());
    let support = group;
    if (outcomes.size > 1) {
      const ids = group.map((x) => x.item.c.id);
      if (choices.length !== 1) {
        for (const {
          item: { c },
        } of group)
          doubt(c, "conflict", ids, key);
        continue;
      }
      const pick = choices[0];
      support = group.filter(
        (x) => x.event.op === pick.event.op && decimal(x.event.qty!) === decimal(pick.event.qty!),
      );
      for (const row of group) if (!support.includes(row)) record(row.item.c, "excluded", [pick.item.c.id]);
    }
    const first = choices.length === 1 ? choices[0] : support[0];
    proposed.push({ ...first, support });
  }

  function check(entry: Entry) {
    const {
      item: { c },
      event,
      support,
    } = entry;
    const reject = (kind: Issue) => {
      for (const row of support)
        doubt(
          row.item.c,
          kind,
          support.map((x) => x.item.c.id),
          conflictKey(c),
        );
    };
    const current = replay(base, events, period).closing.rows.filter(
      (r) => r.key === event.key && r.group === (event.group ?? "") && r.order === (event.order ?? ""),
    );
    if (current.length !== 1) return reject("identity");
    const balance = decimal(current[0].value);
    if (
      balance === undefined ||
      support.some((x) => x.item.c.from.trim() && decimal(x.item.c.from) !== balance)
    )
      return reject("quantity");
    if (event.op === "confirm") {
      if (decimal(event.qty!) !== balance) return reject("quantity");
      for (const member of support) record(member.item.c, "keep");
      return;
    }
    const existing = manual?.events.filter((e) => support.some((row) => row.event.id === e.id)) ?? [];
    if (
      manual &&
      (manual.kind !== "changes" ||
        !manual.complete ||
        manual.orderAmbiguous ||
        existing.some((e) => !support.some((x) => e.id === x.event.id && sameFact(x.event, e))) ||
        new Set(existing.map((e) => e.id)).size > 1)
    )
      return reject("conflict");
    const actual = existing[0] ?? event;
    if (events.some((e) => e.id === actual.id)) return reject("conflict");
    const preview = replay(base, [...events, actual], period).steps.at(-1);
    if (!preview || preview.status !== "applied")
      return reject(preview?.reason === "quantity" || preview?.reason === "excess" ? "quantity" : "identity");
    events.push(actual);
    for (const member of support) {
      const peer = member.item.c;
      links.push({ claim: peer.id, notice: actual.id });
      const repeated = peer.id !== c.id && peer.evidence === c.evidence;
      record(
        peer,
        repeated ? "copy" : actual.op === "withdraw" ? "withdrawn" : existing.length ? "linked" : "accepted",
        support.filter((x) => x !== member).map((x) => x.item.c.id),
      );
    }
    if (entry.via) record(entry.via, "withdrawn", [c.id]);
  }

  // A notice number cannot identify two changes. Quarantine both before applying either.
  const occurrences = new Map<string, Entry[]>();
  for (const entry of proposed)
    for (const id of unique(entry.support.filter((x) => x.event.op !== "confirm").map((x) => x.event.id)))
      append(occurrences, id, entry);
  const collisions = new Set<Entry>();
  for (const [id, entries] of occurrences) {
    if (entries.length < 2) continue;
    for (const entry of entries) {
      collisions.add(entry);
      for (const row of entry.support)
        doubt(
          row.item.c,
          "conflict",
          entries.map((e) => e.item.c.id),
          id,
        );
    }
  }
  for (const entry of proposed.filter((x) => !collisions.has(x)).sort((a, b) => a.event.at - b.event.at))
    check(entry);
  for (const { c } of copies) {
    const original = links.find((x) => references(c, byId.get(x.claim)!.c));
    if (original) record(c, "copy", [original.claim]);
    else doubt(c, "evidence", [], JSON.stringify([c.evidence || c.notice || c.id, c.order]));
  }

  function candidates(c: Claim) {
    return items.filter(
      ({ c: t, f }) =>
        c.id !== t.id &&
        f.early &&
        scopeOf(t, f) === "current" &&
        matching(t, c) &&
        (["accepted", "linked", "copy"].includes(findings.get(t.id)?.kind ?? "") ||
          ["proposal", "example"].includes(t.intent) ||
          t.layer === "example"),
    );
  }
  const ambiguous = new Set<Doubt>();
  for (const item of questions) {
    const { c } = item;
    const options = candidates(c);
    const ids = options.map((t) => t.c.id);
    const replies = paper.replies.filter((x) => x.claim === c.id);
    const reply = replies.length === 1 ? replies[0] : undefined;
    const later = reply?.via ? byId.get(reply.via) : undefined;
    const target = reply && options.find((x) => x.c.id === reply.target);
    const ask = () => {
      const key = JSON.stringify([
        c.fragment,
        c.start,
        c.end,
        c.order,
        paper.policy.reversal,
        paper.policy.clarification,
      ]);
      const q = doubt(c, "target", ids, key);
      ambiguous.add(q);
    };
    if (
      !reply ||
      !reply.verified ||
      !reply.text.trim() ||
      !target ||
      reply.effect === "defer" ||
      reply.effect === "neither" ||
      (reply.via && (!later || later.f.early))
    ) {
      ask();
      continue;
    }
    if (
      reply.requires &&
      !links.some((x) => x.claim === reply.requires && matching(byId.get(x.claim)!.c, c))
    ) {
      doubt(c, "evidence");
      continue;
    }
    if (reply.effect !== "notice") {
      if (
        (!later &&
          (paper.policy.clarification === "unknown" ||
            item.f.role !== paper.policy.clarification ||
            item.f.missing ||
            !independent(c) ||
            !(c.layer === "body" || c.layer === "attachment"))) ||
        (later &&
          (!authoritative(later, paper.policy.clarification) ||
            later.c.intent !== "confirm" ||
            !matching(later.c, c))) ||
        (reply.effect === "proposal" && target.c.intent !== "proposal")
      ) {
        ask();
        continue;
      }
      record(c, "message", [target.c.id, ...(later ? [later.c.id] : [])]);
      if (later) record(later.c, "message", [c.id]);
      continue;
    }
    const proof = later ?? item;
    const original = links.find((l) => l.claim === target.c.id);
    if (
      !original ||
      proof.c.intent !== "withdraw" ||
      proof.c.kind !== "withdraw" ||
      !matching(proof.c, target.c)
    ) {
      doubt(c, "evidence");
      continue;
    }
    const event = validate(proof, paper, base, rules, true);
    if (typeof event === "string") {
      doubt(c, event);
      continue;
    }
    const prior = events.find((e) => e.id === original.notice);
    if (!prior || prior.at > event.at || event.prev !== original.notice) {
      doubt(c, "identity");
      continue;
    }
    const correction = { item, event };
    check({ ...correction, support: [correction], via: later?.c });
  }

  const unresolved = Array.from(issues.values());
  const set: ChangeSet = {
    period,
    events: [...events].sort((a, b) => a.at - b.at),
    kind: "changes",
    complete: !!items.length && !issues.size,
    warnings: [],
  };
  const report = movementReport(base, rules, set);
  for (const q of ambiguous) {
    q.alternatives = q.targets.map((target) => {
      const id = links.find((x) => x.claim === target)?.notice;
      const original = id && events.find((e) => e.id === id);
      // Derive both amounts from one replay. Never infer a single lot from the total.
      const outcome = (position: Position) => {
        const claim = byId.get(target)!.c;
        const matches = position.rows.filter(
          (row) =>
            row.kind === "detail" &&
            row.key === claim.key.trim() &&
            (!claim.group.trim() || row.group === claim.group.trim()) &&
            (!claim.order.trim() || row.order === claim.order.trim()),
        );
        if (matches.length !== 1 || position.unresolved.includes(matches[0].key))
          return { target, received: position.received };
        const { key, group, order, value, unit } = matches[0];
        return { target, received: position.received, detail: { key, group, order, value, unit } };
      };
      if (!original) return outcome(report.ledger.closing);
      const preview: Change = {
        id: "preview:" + original.id,
        key: original.key,
        source: "preview",
        group: original.group,
        order: original.order,
        op: "withdraw",
        prev: original.id,
        target: original.id,
        at: period.end,
      };
      const candidate = replay(base, [...set.events, preview], period);
      return candidate.steps.at(-1)?.status === "applied" ? outcome(candidate.closing) : { target };
    });
  }
  return {
    report,
    links,
    doubts: unresolved,
    findings: paper.claims.flatMap((c) => findings.get(c.id) ?? []),
  };
}
