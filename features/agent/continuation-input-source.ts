import { z } from "zod";
import { readObject } from "@/features/benchmark/portable-service-parser";
import { check } from "@/features/benchmark/reconcile-adapter-core";
import { readCause } from "./triage-cause";
import { intentCopy, userLines } from "./triage-intent";
import type { Criterion, Message, StudyContext } from "./continuation-types";

const identity = z.string().min(1).max(200).refine(s => s.trim() === s);
const time = z.iso.datetime({ precision: 3 });
const reference = z.strictObject({
  version: identity,
  captured: time,
  // Availability refers to the exact selected copy, not a same-name replacement.
  sides: z.enum(["both", "A", "B", "neither"]),
  neededFor: z.array(z.enum(["quantity", "hold", "claim"])).min(1).max(3),
});
const record = z.strictObject({
  role: z.enum(["system", "user", "assistant", "tool", "document"]),
  content: z.string().min(1).max(131072).refine(s => !!s.trim() && !/[\0\uFFFD\uD800-\uDFFF]/u.test(s)),
  group: z.string().regex(/^[\w.-]{1,64}$/),
  // Tool specifications are static text in the system role, never callable objects.
  description: z.boolean().optional(),
  turn: z.int().positive().optional(),
  independent: z.boolean().optional(),
  snapshot: reference.optional(),
});
const messages = z.array(record).min(1).max(512);
const envelope = z.strictObject({
  format: z.literal("studio.input.v1"), source: z.enum(["delivered", "preview"]),
  sessionId: identity, turnId: identity, step: z.int().nonnegative(),
  branch: z.enum(["main", "alternate"]), decision: z.enum(["reply", "proposal"]),
  decidedAt: time, requestId: identity, complete: z.boolean(),
  messages, comparison: messages.optional(),
});
export type SourceMessage = z.infer<typeof record>;
export type InputSource = {
  provenance?:string;
  source: "chat" | "sample" | "delivered" | "preview";
  messages: SourceMessage[];
  comparison?: SourceMessage[];
};

export function availableLines(c: StudyContext) {
  return c.branch === "unknown" ? [] : userLines(c.lines).filter(l => l.turn <= c.turn);
}

export function exercise(c: StudyContext, turn: number): InputSource {
  const prior = availableLines(c).filter(l => l.turn !== turn).map(l => ({
    role: "user" as const, turn: l.turn, content: l.text, group: "u" + l.turn,
  }));
  const { t } = intentCopy(c.locale);
  return c.demo && prior.length ? {
    source: "sample",
    messages: [...prior, { role: "assistant", group: "ack", independent: true,
      content: t("收到。", "Understood.", "收到。", "알겠습니다.", "了解しました。") }],
  } : { source: "chat", messages: prior };
}

function validateRecords(rows: SourceMessage[], decidedAt: string, c: StudyContext) {
  const allowed = new Map(availableLines(c).map(l => [l.turn, l.text]));
  const groups = new Set<string>();
  let last = 0;
  rows.forEach((m, i) => {
    if (rows[i-1]?.group !== m.group) {
      check(!groups.has(m.group));
      groups.add(m.group);
    }
    if (m.role === "user") {
      check(m.turn !== undefined && m.turn > last && allowed.get(m.turn) === m.content);
      last = m.turn;
    } else check(m.turn === undefined);
    if (m.description) check(m.role === "system");
    if (m.independent) check(m.role === "assistant" || m.role === "document");
    if (m.role === "tool" || m.role === "document") {
      // Ignore neither a post-decision query nor an unlabeled retrieval fragment:
      // reject the whole import before any of its text becomes available.
      check(m.snapshot && m.snapshot.captured < decidedAt);
      check(rows.every(other => other === m || other.group !== m.group || other.snapshot));
    } else check(!m.snapshot);
  });
}

// Also accept the earlier linked turn pack for plain, fully observed message
// histories. Never infer execution from a render preview, cached response or UI.
function fromTurn(raw: string, c: StudyContext): InputSource {
  check(c.decision === "reply" && c.step === 0);
  const data = readCause(raw, c);
  const part = data.render ?? data.preview ?? data.request;
  const body = part?.body;
  check(part && body && body.request_id === data.requestId && Array.isArray(body.messages) &&
    Object.keys(body).every(k => ["messages", "request_id", "parallel_tool_calls"].includes(k)));
  const lines = availableLines(c);
  const rows = messages.parse(body.messages.map((m, i) => {
    const text = z.strictObject({role:z.enum(["user","system","assistant"]), content:z.string()}).parse(m);
    if (text.role !== "user") return {...text, group:"m" + i};
    const found = lines.filter(line => line.text === text.content);
    check(found.length === 1);
    return {...text, turn:found[0].turn, group:"m" + i};
  }));
  validateRecords(rows, "", c);
  return { provenance:data.requestId, source: data.render && part.complete ? "delivered" : "preview", messages: rows };
}

export function readInputSource(raw: string, c: StudyContext): InputSource {
  check(!c.demo && c.branch !== "unknown" && !!c.sessionId && !!c.turnId &&
    raw.length <= 2097152 && new TextEncoder().encode(raw).length <= 2097152);
  const object = readObject(raw.replace(/^\uFEFF/, ""));
  if (object.format === "studio.triage.v1") return fromTurn(raw, c);
  const data = envelope.parse(object);
  check(data.sessionId === c.sessionId && data.turnId === c.turnId && data.step === c.step &&
    data.branch === c.branch && data.decision === c.decision);
  validateRecords(data.messages, data.decidedAt, c);
  if (data.comparison) validateRecords(data.comparison, data.decidedAt, c);
  return {
    source: data.source === "delivered" && data.complete ? "delivered" : "preview",
    provenance:JSON.stringify([data.requestId,data.decidedAt]), messages: data.messages, comparison: data.comparison,
  };
}

export function materialPlan(rows: SourceMessage[], without: boolean) {
  const affected = rows.filter(m => m.snapshot && m.snapshot.sides !== "both");
  const unavailable = new Set(affected.map(m => m.group));
  const omitted = rows.filter(m => unavailable.has(m.group));
  const criteria = new Set<Criterion>(omitted.flatMap(m => m.snapshot?.neededFor ?? []));
  return { rows: without ? rows.filter(m => !unavailable.has(m.group)) : rows, omitted, criteria };
}

export function asMessages(rows: SourceMessage[]): Message[] {
  return rows.map(({role, content, group}) => ({ role, content, group }));
}

export function deviation(expected: SourceMessage[], actual: SourceMessage[]) {
  const stable=(m:SourceMessage|undefined)=>m&&JSON.stringify([
    m.role,m.content,m.group,m.turn,m.independent??false,m.description??false,
    m.snapshot?.version,m.snapshot?.captured,m.snapshot?.sides,m.snapshot?.neededFor,
  ]);
  const changes: number[] = [];
  for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
    if (stable(expected[i]) !== stable(actual[i])) changes.push(i + 1);
  }
  return changes;
}

export const inputExample = JSON.stringify({
  format:"studio.input.v1", sessionId:"SESSION_ID", turnId:"TURN_ID", step:0,
  requestId:"REQUEST_ID", decision:"reply", branch:"main", source:"preview", complete:true,
  decidedAt:"2026-01-02T09:00:00.000Z",
  messages: [
    {role:"system", content:"TOOL_DESCRIPTION", description:true, group:"sys"},
    {role:"user", turn:2, content:"USER_MESSAGE", group:"u2"},
    {role:"document", content:"DOCUMENT", group:"doc", snapshot:{
      version:"VERSION", captured:"2026-01-01T00:00:00.000Z", sides:"both", neededFor:["quantity"]}},
  ],
}, null, 2);
