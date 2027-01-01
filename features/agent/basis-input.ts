import {
  isRecord,
  readObject,
  type ServiceObject as Dict,
} from "@/features/benchmark/portable-service-parser";
import { sourceDigest } from "./adoption-sources";
import { visible } from "./adoption-sources-chat";
import type { InputEvidence } from "./basis-types";

export type Engine = InputEvidence["engine"];
export const engines = ["manual", "lmstudio", "ollama", "vllm", "promptfoo"] as const;
export type RunIds = Pick<
  InputEvidence,
  "request" | "batch" | "attempt" | "candidate" | "artifact" | "budget" | "settings"
>;
export type BasisGrade = {
  judge: string;
  rubric: string;
  score?: number;
  pass?: boolean;
  kind: "self" | "unknown" | "specified" | "manual";
};
export type Status = "complete" | "partial" | "retry" | "late" | "cancelled" | "superseded";
export type Warning =
  | "preview"
  | "unbound"
  | "template"
  | "drift"
  | "reload"
  | "snapshots"
  | "shorter"
  | "length"
  | "ambiguous"
  | "cached"
  | "opaque";
export type Run = RunIds &
  Pick<InputEvidence, "engine" | "segments" | "media" | "answer"> & {
    status: Status;
    warnings: Warning[];
    // These arrays are only shown on this screen. They are never included in the delivered segments.
    retrieval: string[];
    requested: string[];
    rendered: string[];
    grade?: BasisGrade;
    protocol: string;
    original: string;
  };
export const atom = (v: unknown) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0
    ? String(v)
    : typeof v === "string" && v.length <= 256 && v.trim() === v && !/[\p{Cc}\p{Cf}]/u.test(v)
      ? v
      : "";
export const record = (v: unknown): Dict => (isRecord(v) ? v : {});
export function checkInput(condition: unknown): asserts condition {
  if (!condition) throw Error("input");
}
export function boundedValue(s: string) {
  checkInput(
    s.length <= 1048576 &&
      new TextEncoder().encode(s).length <= 1048576 &&
      !/[\0\uFFFD\uD800-\uDFFF]/u.test(s),
  );
}
export function parseRows(raw: string) {
  boundedValue(raw);
  const src = raw.trim();
  checkInput(src);
  try {
    const bundle = readObject('{"rows":' + src + "}");
    checkInput(Object.keys(bundle).length === 1);
    const items = Array.isArray(bundle.rows) ? bundle.rows : [bundle.rows];
    checkInput(items.length > 0 && items.length <= 512 && items.every(isRecord));
    return items;
  } catch {
    const lines = src.split(/\r?\n/).filter((s) => s.trim());
    checkInput(lines.length <= 512);
    return lines.map((line) => readObject(line));
  }
}

export function fragments(body: unknown) {
  const media: string[] = [],
    segments: string[] = [];
  let opaque = false;
  const message = (m: unknown) => {
    if (!isRecord(m)) {
      opaque = true;
      return;
    }
    if (
      !["user", "document", "retrieval", "tool"].includes(String(m.role)) ||
      m.example ||
      m.template ||
      m.reference ||
      m.is_example
    )
      return;
    const part = (p: unknown) => {
      if (typeof p === "string") {
        const cleaned = visible(p);
        if (cleaned.hidden || cleaned.tools || cleaned.thoughts) opaque = true;
        if (cleaned.text) segments.push(cleaned.text);
      } else if (isRecord(p)) {
        if (["text", "input_text"].includes(String(p.type)) && typeof p.text === "string") part(p.text);
        else if (
          ["image", "image_url", "input_image", "input_file", "input_audio", "video_url"].includes(
            String(p.type),
          )
        ) {
          media.push(mediaId(p));
        } else opaque = true;
      } else opaque = true;
    };
    if (Array.isArray(m.content)) m.content.forEach(part);
    else if (m.content != null) part(m.content);
    if (Array.isArray(m.images)) m.images.forEach(() => media.push(""));
  };
  if (isRecord(body)) {
    body = body.messages ?? body.input ?? body.prompt ?? (body.role ? [body] : undefined);
  }
  if (typeof body === "string") {
    // Some providers serialize a complete chat request into prompt.raw.
    if (/^\s*[\[{]/.test(body)) {
      try {
        const tmp = readObject('{"body":' + body + "}");
        checkInput(Object.keys(tmp).length === 1);
        if (Array.isArray(tmp.body) && tmp.body.some((v) => isRecord(v) && v.role)) body = tmp.body;
        else if (isRecord(tmp.body) && (tmp.body.messages || tmp.body.input || tmp.body.prompt))
          return fragments(tmp.body);
      } catch {
        opaque = true;
      }
    }
  }
  if (typeof body === "string") {
    // A flattened template may contain examples and system instructions.
    // Never scan it as a user message if role boundaries are ambiguous.
    if (
      /<\|(?:im_start|start_header_id|start|system|assistant|user)\||\[INST\]|^(?:system|assistant|developer|example|reference|系统|示例|参考答案)\s*[:：]/im.test(
        body,
      )
    )
      opaque = true;
    else message({ role: "user", content: body });
  } else if (Array.isArray(body)) body.forEach(message);
  checkInput(segments.length <= 512 && media.length <= 128);
  return { segments, media, opaque };
}
function mediaId(m: Dict) {
  const id = atom(m.uuid ?? m.media_id ?? m.id ?? m.file_id);
  return /^[\p{L}\p{N}_.:-]{1,160}$/u.test(id) ? id : "";
}
export function attemptStatus(row: Dict, answer: string): Status {
  const reason = row.finish_reason ?? row.done_reason ?? row.finishReason;
  if (
    row.cancelled ||
    row.canceled ||
    [reason, row.status].some((v) => v === "cancelled" || v === "canceled")
  )
    return "cancelled";
  if (
    !answer ||
    row.error ||
    row.done === false ||
    row.truncated ||
    row.refusal ||
    row.function_call ||
    (row.tool_calls && (!Array.isArray(row.tool_calls) || row.tool_calls.length)) ||
    (reason != null && !["stop", "end_turn", "completed"].includes(String(reason))) ||
    (row.status != null &&
      ![
        "complete",
        "completed",
        "success",
        "done",
        "retry",
        "regenerated",
        "late",
        "superseded",
        "replaced",
      ].includes(String(row.status)))
  )
    return "partial";
  if (row.late || row.status === "late") return "late";
  if (row.superseded || row.status === "superseded" || row.status === "replaced") return "superseded";
  return row.regenerated || row.status === "retry" || row.status === "regenerated" ? "retry" : "complete";
}
export function manualRun(): Run {
  return {
    engine: "manual",
    batch: "local",
    request: "",
    attempt: "1",
    candidate: "0",
    artifact: "",
    budget: "",
    settings: "",
    answer: "",
    status: "complete",
    segments: [],
    media: [],
    retrieval: [],
    requested: [],
    rendered: [],
    warnings: [],
    protocol: "",
    original: "",
  };
}
export type Choice = { run: Run; meta: RunIds; delivered: boolean; verified: boolean; exception: boolean };
const slots = ["batch", "request", "attempt", "candidate", "artifact", "budget", "settings"] as const;
export function canVerify(run: Run) {
  return (
    !run.warnings.some((k) => ["drift", "reload", "snapshots", "ambiguous", "cached"].includes(k)) &&
    !["partial", "cancelled"].includes(run.status)
  );
}
export function canWitness(run: Run) {
  return (
    run.segments.some((s) => s.trim().length > 0) &&
    !!run.answer.trim() &&
    !run.warnings.some((k) =>
      ["preview", "template", "ambiguous", "opaque", "unbound", "cached"].includes(k),
    ) &&
    !["partial", "cancelled"].includes(run.status)
  );
}
export function validIds(meta: RunIds) {
  return (
    slots.every((k) => atom(meta[k])) &&
    /^\d+$/.test(meta.attempt) &&
    /^\d+$/.test(meta.candidate) &&
    /^[1-9]\d{0,8}$/.test(meta.budget)
  );
}
export async function witness({ run, meta, delivered, verified, exception }: Choice): Promise<InputEvidence> {
  const manual = run.engine === "manual";
  checkInput(run.answer.trim() || !manual);
  checkInput(!manual || run.segments.some((x) => x.trim()));
  checkInput(!["retry", "late", "superseded"].includes(run.status) || exception);
  checkInput(!delivered || canWitness(run));
  checkInput(!verified || (canVerify(run) && delivered && validIds(meta)));
  checkInput(manual || slots.every((k) => !run[k] || run[k] === meta[k]));
  const segments = run.segments.map((s) => s.trim()).filter(Boolean);
  const answer = visible(run.answer).text;
  checkInput(!delivered || answer);
  const out: InputEvidence = {
    engine: run.engine,
    segments,
    answer,
    media: [...run.media],
    confirmed: delivered,
    stable: verified,
    identity: "",
    batch: meta.batch,
    request: meta.request,
    attempt: meta.attempt,
    candidate: meta.candidate,
    budget: meta.budget,
    artifact: meta.artifact,
    settings: meta.settings,
  };
  boundedValue(JSON.stringify(out));
  out.identity = await sourceDigest(JSON.stringify(["studio.input.1", out, run.protocol, run.original]));
  return out;
}
