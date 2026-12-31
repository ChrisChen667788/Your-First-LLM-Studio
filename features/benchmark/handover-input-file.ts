import { z } from "zod";
import { readClockObject } from "./recheck-time";

export const inputFormat = "studio.handover-input.v1";
export class InputError extends Error {
  constructor(readonly reason: "format" | "limit" | "order" | "projection" = "format") {
    super(reason);
  }
}

const tag = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u)
  .refine((v) => v.trim() === v);
const count = z
  .number()
  .int()
  .nonnegative()
  .max(2 ** 31 - 1);
const ms = z.number().int().nonnegative().max(10_000_000_000_000);
const location = {
  role: z.enum(["system", "developer", "user", "assistant", "tool"]),
  callId: tag.optional(),
  name: tag.optional(),
};
const text = z.string().refine((v) => !/[\uD800-\uDFFF]/u.test(v));
const interval = { start: count, end: count };
const ordinal = z.number().int().min(1).max(1024);
const tokens = z.array(count).max(32768);
const message = z.strictObject({ ...location, content: text });
const render = z.strictObject({
  version: tag.optional(),
  text: text.optional(),
  segments: z
    .array(z.strictObject({ ...location, ...interval }))
    .max(1024)
    .optional(),
});
const input = z.strictObject({
  tokenizer: tag.optional(),
  renderedIds: tokens.optional(),
  inputIds: tokens.optional(),
  spans: z
    .array(z.strictObject({ ...interval, message: ordinal }))
    .max(1024)
    .optional(),
  kept: z.array(z.strictObject(interval)).max(1024).optional(),
});
const context = z.strictObject({
  configured: count.positive().optional(),
  loaded: count.positive().optional(),
  input: count.optional(),
  reserved: count.optional(),
  unit: z.enum(["tokens", "bytes", "characters", "unknown"]).optional(),
});
const attachment = z.strictObject({
  format: z.literal(inputFormat),
  digest: z.string().regex(/^[0-9a-f]{64}$/),
  requestId: tag,
  service: tag,
  instance: tag,
  session: tag.optional(),
  startMs: ms,
  endMs: ms,
  received: z.array(message).max(1024).optional(),
  rendered: render.optional(),
  effective: input.optional(),
  window: context.optional(),
  events: z
    .array(z.enum(["start", "delta", "end", "error"]))
    .min(1)
    .max(1024)
    .optional(),
  waits: z
    .array(z.strictObject({ message: ordinal, clock: tag, startMs: ms, endMs: ms }))
    .max(1024)
    .optional(),
});
export type InputFile = z.infer<typeof attachment>;
export type InputMessage = z.infer<typeof message>;
export type InputWindow = z.infer<typeof context>;
type Range = { start: number; end: number };

function ordered(rows: Range[], length?: number) {
  let last = 0;
  for (const part of rows) {
    if (part.start < last || part.start >= part.end || (length !== undefined && part.end > length))
      throw new InputError("order");
    last = part.end;
  }
}

function validate(doc: InputFile) {
  const { startMs, endMs, events, rendered, effective, waits } = doc;
  if (startMs > endMs || endMs - startMs > 86_400_000) throw new InputError("order");
  if (
    events &&
    (events[0] !== "start" ||
      events.slice(1).some((v, i) => v === "start" || (v !== "delta" && i !== events.length - 2)))
  )
    throw new InputError("order");
  if (rendered?.segments) {
    ordered(rendered.segments, rendered.text?.length);
    const raw = rendered.text;
    if (
      raw !== undefined &&
      rendered.segments.some(({ start, end }) => /[\uD800-\uDFFF]/u.test(raw.slice(start, end)))
    )
      throw new InputError("order");
  }
  if (effective?.spans) {
    ordered(effective.spans, effective.renderedIds?.length);
    let prior = 0;
    for (const { message } of effective.spans) {
      if (message <= prior || (rendered?.segments && message > rendered.segments.length))
        throw new InputError("order");
      prior = message;
    }
  }
  if (effective?.kept) {
    ordered(effective.kept, effective.renderedIds?.length);
    if (effective.renderedIds && effective.inputIds) {
      let at = 0;
      for (const { start, end } of effective.kept)
        for (let i = start; i < end; i++)
          if (effective.inputIds[at++] !== effective.renderedIds[i]) throw new InputError("projection");
      if (at !== effective.inputIds.length) throw new InputError("projection");
    }
  }
  if (
    doc.window?.unit === "tokens" &&
    doc.window.input !== undefined &&
    effective?.inputIds &&
    doc.window.input !== effective.inputIds.length
  )
    throw new InputError("projection");
  if (
    waits?.some(
      (w) =>
        w.endMs < w.startMs ||
        w.endMs - w.startMs > 86_400_000 ||
        (rendered?.segments && w.message > rendered.segments.length),
    )
  )
    throw new InputError("order");
}

export function parseInputFile(raw: string): InputFile {
  if (raw.length > 131072 || new TextEncoder().encode(raw).length > 131072) throw new InputError("limit");
  try {
    // Reject duplicate keys and decimal/exponent spellings rounded by JSON.parse.
    const doc = attachment.parse(readClockObject(raw));
    validate(doc);
    return doc;
  } catch (e) {
    if (e instanceof InputError) throw e;
    throw new InputError();
  }
}
