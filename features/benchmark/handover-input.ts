import type { HandoverRequest } from "./handover-request-types";
import type { RecheckCall } from "./recheck-types";
import { parseInputFile, type InputFile, type InputWindow } from "./handover-input-file";
import {
  findTarget,
  messageDelta,
  projectTokens,
  renderedMessages,
  type TargetState,
  type ClippedMessage,
  type MessageDelta,
} from "./handover-input-projection";
export { inputFormat, InputError } from "./handover-input-file";
export type { InputFile, InputWindow } from "./handover-input-file";
export type { TargetState } from "./handover-input-projection";

export type InputReport = {
  binding: "matched" | "identity" | "scope" | "digest" | "time";
  received: boolean;
  rendered: boolean;
  effective: boolean;
  receivedTarget: TargetState;
  renderedTarget: TargetState;
  target: TargetState;
  added: number | null;
  removed: number | null;
  different: number | null;
  renderDelta?: MessageDelta;
  window?: InputWindow;
  available: number | null;
  excess: number | null;
  interrupted: boolean;
  clipped: ClippedMessage[];
  duplicateTokens: number | null;
  waitMs: number | null;
  gap?: "version" | "render" | "tokenizer" | "projection";
};

function binding(doc: InputFile, next: HandoverRequest, digest: string): InputReport["binding"] {
  if (doc.digest !== digest) return "digest";
  if (next.role !== "request" || doc.requestId !== next.requestId) return "identity";
  if (
    doc.instance !== next.instance ||
    doc.service !== next.service ||
    (doc.session !== undefined && doc.session !== next.session)
  )
    return "scope";
  if (
    next.atMs === undefined ||
    !Number.isSafeInteger(next.atMs) ||
    next.atMs < doc.startMs ||
    next.atMs > doc.endMs
  )
    return "time";
  return "matched";
}

// Never put service IDs, request/session identifiers, rendered text, raw
// token IDs, or a user-derived fingerprint in an exportable report.
type Comparison = {
  service: string;
  instance: string;
  request: string;
  digest: string;
  tokenizer: string;
  template: string;
  input: number[];
  text: string;
  reserved: number;
  loaded: number;
};
const comparable = new WeakMap<InputReport, Comparison>();
export function sameEffectiveInput(a: InputReport, b: InputReport): boolean {
  const left = comparable.get(a),
    right = comparable.get(b);
  return (
    !!left &&
    !!right &&
    left.request !== right.request &&
    left.digest !== right.digest &&
    left.service === right.service &&
    left.instance === right.instance &&
    left.tokenizer === right.tokenizer &&
    left.template === right.template &&
    left.reserved === right.reserved &&
    left.loaded === right.loaded &&
    left.text === right.text &&
    left.input.length === right.input.length &&
    left.input.every((token, i) => token === right.input[i])
  );
}

export function readHandoverInput(
  raw: string,
  next: HandoverRequest,
  digest: string,
  target?: RecheckCall,
): InputReport {
  const doc = parseInputFile(raw);
  const out: InputReport = {
    binding: binding(doc, next, digest),
    received: false,
    rendered: false,
    effective: false,
    receivedTarget: "unknown",
    renderedTarget: "unknown",
    target: "unknown",
    added: null,
    removed: null,
    different: null,
    available: null,
    excess: null,
    interrupted: false,
    clipped: [],
    duplicateTokens: null,
    waitMs: null,
  };
  if (out.binding !== "matched") return out;
  out.interrupted = !!doc.events && doc.events.at(-1) !== "end";
  const tracked = target?.session && next.session && target.session !== next.session ? undefined : target;
  if (doc.received) {
    out.received = true;
    out.receivedTarget = findTarget(doc.received, tracked);
    const points = new Map(
      next.points.map((p) => [p.message, { role: p.role, callId: p.result?.id, content: p.result?.raw ?? p.raw }]),
    );
    if (points.size === next.messages) {
      const delta = messageDelta([...points.values()], doc.received);
      out.added = delta.added;
      out.removed = delta.removed;
      out.different = delta.different;
    }
  }
  const rows = renderedMessages(doc);
  out.rendered = !!rows;
  out.renderedTarget = findTarget(rows, tracked);
  if (doc.received && rows) out.renderDelta = messageDelta(doc.received, rows);
  const projection = projectTokens(doc, rows, tracked?.id);
  if (!rows) out.gap = doc.rendered && !doc.rendered.version ? "version" : "render";
  else if (!projection) out.gap = doc.effective && !doc.effective.tokenizer ? "tokenizer" : "projection";
  if (projection) {
    out.effective = true;
    out.target = findTarget(rows, tracked, projection.spans);
    out.clipped = projection.clipped;
    if (out.target === "kept") {
      out.duplicateTokens = projection.duplicateTokens;
      out.waitMs = projection.waitMs;
    }
  }
  const w = doc.window;
  out.window = w;
  if (w?.unit === "tokens" && w.loaded !== undefined && w.reserved !== undefined) {
    out.available = Math.max(0, w.loaded - w.reserved);
    const size = projection ? doc.effective!.renderedIds!.length : w.input;
    if (size !== undefined) out.excess = Math.max(0, size + w.reserved - w.loaded);
    const tokens = doc.effective?.inputIds,
      tokenizer = doc.effective?.tokenizer,
      template = doc.rendered?.version;
    if (
      tokens?.length &&
      tokenizer &&
      template &&
      out.effective &&
      out.received &&
      out.target === "kept" &&
      out.receivedTarget === "kept" &&
      !out.interrupted &&
      w.input === tokens.length &&
      out.available >= w.input
    ) {
      comparable.set(out, {
        service: doc.service,
        instance: doc.instance,
        request: doc.requestId,
        digest,
        tokenizer,
        template,
        input: tokens,
        text: doc.rendered!.text!,
        reserved: w.reserved,
        loaded: w.loaded,
      });
    }
  }
  return out;
}
