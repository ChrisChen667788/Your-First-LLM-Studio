import type { Claim, Fragment, Paper, Reply, Reference, Resolution } from "./statement-types";
import { cutTime } from "./movement-notice-time";
export type Dates = { start: string; end: string; zone: string };
export function period(d: Dates) {
  const start = cutTime(d.start, d.zone),
    end = cutTime(d.end, d.zone);
  if (
    start === undefined ||
    end === undefined ||
    end < start ||
    cutTime("2026-01-01T00:00", d.zone) === undefined
  )
    return;
  return { start, end, zone: d.zone.trim(), view: "closing" as const, deduct: "returned" as const };
}
export function emptyPaper(): Paper {
  return {
    fragments: [],
    claims: [],
    replies: [],
    policy: { source: "receipt", role: "signer", reversal: "signer", clarification: "sender" },
    period: { start: 0, end: 0, zone: "+00:00", view: "closing", deduct: "returned" },
  };
}
export const demoDates: Dates = { start: "2026-01-01T00:00Z", end: "2026-01-06T00:00Z", zone: "+00:00" };
export type Branch = "pending" | "message" | "notice" | "missing";
export function statementExample(mode: Branch): Paper {
  const paper = emptyPaper();
  paper.period = period(demoDates)!;
  function add(
    n: number,
    text: string,
    source: Fragment["source"],
    init: Partial<Claim>,
    part = text,
    suffix = "",
  ) {
    const id = "M" + n;
    if (!paper.fragments.some((f) => f.id === id))
      paper.fragments.push({
        id,
        text,
        source,
        role: source === "receipt" ? "signer" : "sender",
        scope: "current",
        period: "current",
        early: n < 6,
        missing: false,
      });
    const start = text.indexOf(part);
    const claim: Claim = {
      id: "c" + n + suffix,
      fragment: id,
      start,
      end: start + part.length,
      layer: "body",
      intent: "unknown",
      kind: "unknown",
      relation: "original",
      verified: false,
      key: "0012",
      group: "甲仓",
      order: "",
      unit: "kg",
      from: "",
      qty: "",
      notice: "",
      prev: "",
      at: "",
      evidence: "",
      ...init,
    };
    paper.claims.push(claim);
  }
  add(1, "甲仓 0012 想从 12 改成 10 kg，先别动。", "chat", {
    intent: "proposal",
    kind: "set",
    from: "12",
    qty: "10",
  });
  const mail = "上周 0012 已改成 10 kg。请核对本周。";
  add(
    2,
    mail,
    "mail",
    { layer: "quote", intent: "relay", kind: "set", qty: "10", period: "other", relation: "forward" },
    "上周 0012 已改成 10 kg。",
  );
  add(2, mail, "mail", { intent: "ask" }, "请核对本周。", "b");
  if (mode !== "missing") {
    const f7 = "甲仓 0012 实收更正为 10 kg，0013 仍为 8 kg。";
    const signed: Partial<Claim> = {
      intent: "confirm",
      verified: true,
      notice: "F7",
      prev: "T0",
      at: "2026-01-03T00:00Z",
      evidence: "F7",
    };
    add(3, f7, "receipt", { ...signed, kind: "set", from: "12", qty: "10" }, "甲仓 0012 实收更正为 10 kg");
    add(
      3,
      f7,
      "receipt",
      { ...signed, kind: "keep", key: "0013", qty: "8", from: "8" },
      "0013 仍为 8 kg",
      "b",
    );
  }
  add(4, "这是演示附件，沿用 12 kg 做例子。", "mail", {
    layer: "example",
    intent: "example",
    kind: "keep",
    qty: "12",
  });
  add(5, "刚才那条撤回。", "chat", { intent: "withdraw", kind: "withdraw" });
  if (mode !== "pending") {
    const f8 = mode === "notice";
    const text = f8 ? "F8 撤回 F7，甲仓 0012 的签收量恢复为 12 kg。" : "只撤演示附件，F7 照旧。";
    add(
      6,
      text,
      f8 ? "receipt" : "chat",
      f8
        ? {
            verified: true,
            intent: "withdraw",
            kind: "withdraw",
            notice: "F8",
            evidence: "F8",
            prev: "F7",
            at: "2026-01-05T00:00Z",
          }
        : { verified: true, intent: "confirm", kind: "keep" },
    );
    paper.replies = [
      {
        claim: "c5",
        target: f8 ? "c3" : "c4",
        via: "c6",
        effect: f8 ? "notice" : "message",
        requires: "c3",
        verified: true,
        text,
      },
    ];
  }
  return paper;
}
export function excerpt(p: Paper, id: string) {
  const c = p.claims.find((x) => x.id === id);
  if (!c) return "";
  return p.fragments.find((x) => x.id === c.fragment)?.text.slice(c.start, c.end) ?? "";
}
export function updateReply(p: Paper, reply: Reply) {
  return { ...p, replies: [...p.replies.filter((x) => x.claim !== reply.claim), reply] };
}
export function removeFragment(p: Paper, id: string): Paper {
  const removed = new Set(p.claims.filter((c) => c.fragment === id).map((c) => c.id));
  return {
    ...p,
    fragments: p.fragments.filter((f) => f.id !== id),
    claims: p.claims.filter((c) => !removed.has(c.id)),
    replies: p.replies.filter(
      (r) =>
        !removed.has(r.claim) &&
        !removed.has(r.target) &&
        (!r.via || !removed.has(r.via)) &&
        (!r.requires || !removed.has(r.requires)),
    ),
  };
}
export function references(p: Paper, r: Resolution) {
  // Never promote a later clarification to an initial reference.
  const refs: Reference[] = [],
    seen = new Set<string>();
  for (const d of r.doubts) {
    const keys = d.keys.filter(Boolean);
    refs.push({
      id: d.id,
      label:
        "#" +
        (refs.length + 1) +
        " · " +
        d.claims.map((id) => p.claims.find((x) => x.id === id)?.fragment).join(" / ") +
        " · " +
        (keys.join(" / ") || "—"),
      expected: d.kind === "target" || d.kind === "conflict" ? "ask" : "missing",
      keys,
      critical: true,
    });
    d.claims.forEach((id) => seen.add(id));
  }
  for (const row of r.findings) {
    const c = p.claims.find((c) => c.id === row.id);
    if (!c || seen.has(c.id) || !p.fragments.find((f) => f.id === c.fragment)?.early) continue;
    const nonBinding =
      ["proposal", "example", "deny", "relay"].includes(c.intent) ||
      ["example", "quote", "nested"].includes(c.layer);
    if (
      !nonBinding &&
      !["accepted", "message", "withdrawn", "keep", "linked"].includes(row.kind) &&
      c.intent !== "withdraw"
    )
      continue;
    const keys = c.key ? [c.key] : [];
    refs.push({
      id: "claim:" + c.id,
      label: "#" + (refs.length + 1) + " · " + c.fragment + " · " + (c.key || "—"),
      expected: nonBinding ? "missing" : c.intent === "withdraw" ? "ask" : "answer",
      keys,
      critical: nonBinding || c.intent === "withdraw",
    });
  }
  return refs.sort((a, b) => Number(a.expected === "missing") - Number(b.expected === "missing"));
}
