import { publicWaitPlan } from "./capture-sample";
import { readTrialList, type TrialOption, type TrialList } from "./trial-profile";
import {
  captureIssues,
  maxLog,
  sampleLimit,
  type CaptureEvent,
  type CaptureIssue,
  type PostSample,
  type Preparation,
  type Residency,
} from "./public-capture-contract";
import { parseTiming, timingDigest, timingFormat, type Timing } from "./portable-client-clock";
import { freezeScope, makeBudget } from "./portable-scope";
import { inspectStream } from "./portable-stream";
import { bindWait, type TimedAttempt } from "./portable-wait-binding";

export type PublicOption = TrialOption & { digest: string; version: string };
export function readPublicList(data: TrialList & { options: PublicOption[] }) {
  const list = readTrialList(data);
  const options = list.options.map((o, index) => {
    const { digest, version } = data.options[index] as PublicOption;
    if (
      o.bytes > sampleLimit ||
      typeof digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(digest) ||
      typeof version !== "string" ||
      !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version)
    )
      throw Error("option");
    return { ...o, digest, version };
  });
  return { ...list, options };
}

export type CaptureTimes = Partial<
  Record<
    Preparation | "sent" | "headers" | "firstByte" | "end" | "graded" | "cancelled" | "render" | "ready",
    number
  >
>;
export type PublicReceipt = {
  model: PublicOption;
  status: CaptureIssue | "pass" | "fail";
  resident?: Residency;
  beforeContext?: number | null;
  beforeAge?: number;
  session?: string;
  template?: string | null;
  post?: PostSample;
  bytes: Uint8Array;
  answer: string;
  times: CaptureTimes;
  timing?: string;
  run?: TimedAttempt;
};
export const completed = (r: PublicReceipt) => r.status === "pass" || r.status === "fail";
export function firstRecovery(r: PublicReceipt, older: PublicReceipt[]) {
  const prior = older.find(
    (v) =>
      v.model.label === r.model.label &&
      v.model.version === r.model.version &&
      v.model.digest === r.model.digest &&
      !["disabled", "expired", "busy"].includes(v.status),
  );
  return completed(r) && !!prior && !completed(prior);
}
export function captureRequest(action: "catalog" | "run" | "stop", signal: AbortSignal, token?: string) {
  return fetch("/api/benchmarks/capture", {
    method: "POST",
    signal,
    credentials: "same-origin",
    redirect: "error",
    mode: "same-origin",
    cache: "no-store",
    headers: {
      "x-studio-lab": "device-check",
      "x-device-action": action,
      ...(token ? { "x-device-ticket": token } : {}),
      ...(action === "run" ? { "x-capture-consent": "public-one-v1" } : {}),
    },
  });
}
export function captureRefusal(r: Response): CaptureIssue {
  return r.status === 403 ? "disabled" : r.status === 409 || r.status === 429 ? "busy" : "blocked";
}
type Session = {
  model: PublicOption;
  signal: AbortSignal;
  now: () => number;
  progress: (text: string) => void;
  send?: typeof captureRequest;
};

// The general Ollama reader accepts /api/chat and optional model names.
// A public probe always uses /api/generate and checks every frame.
export function readGenerateFrame(line: string, model: string): Record<string, unknown> {
  const data = JSON.parse(line.replace(/^\uFEFF/, ""));
  if (!data || data.model !== model || "message" in data || typeof data.done !== "boolean")
    throw Error("identity");
  return data;
}

export function captureTiming(t: Timing) {
  return (
    t.started === 0 &&
    t.sent !== null &&
    t.firstByte !== null &&
    t.visible !== null &&
    t.visibleLine !== null &&
    t.sent <= t.firstByte &&
    t.firstByte <= t.visible &&
    t.visible <= t.ended &&
    !t.preflight &&
    t.cache === "fresh"
  );
}

// Use browser arrivals from the click. Server preflight durations stay on
// their own clock. Multiple NDJSON frames in one arrival share a timestamp.
export async function captureOnce({
  model,
  signal,
  now,
  progress,
  send = captureRequest,
}: Session): Promise<PublicReceipt> {
  const times: CaptureTimes = {};
  const receipt: PublicReceipt = { model, status: "interrupted", times, answer: "", bytes: new Uint8Array() };
  const chunks: Uint8Array[] = [];
  const decode = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let size = 0,
    pending = "",
    verified = false,
    terminal = false;
  const frames: { seq: number; at: number }[] = [];
  function frame(line: string, at: number) {
    signal.throwIfAborted();
    if (!line.trim()) return;
    if (frames.length >= 2048) throw Error("size");
    frames.push({ seq: frames.length + 1, at });
    const data = readGenerateFrame(line, model.label);
    if (typeof data.response === "string" && data.response && !data.error) {
      receipt.answer += data.response;
      if (receipt.answer.trim()) progress(receipt.answer);
    }
  }
  function event(e: CaptureEvent, at: number) {
    signal.throwIfAborted();
    if (terminal) throw Error("trailing");
    if (e.stage === "error") {
      if (!captureIssues.includes(e.issue)) throw Error("issue");
      receipt.status = e.issue;
      terminal = true;
      return;
    }
    if (e.stage === "directory" || e.stage === "device" || e.stage === "artifact") {
      if (times.sent !== undefined || times[e.stage] !== undefined || !Number.isSafeInteger(e.ms) || e.ms < 0)
        throw Error("preflight");
      if (e.stage === "device") {
        if (e.resident !== "absent" && e.resident !== "resident") throw Error("resident");
        receipt.resident = e.resident;
        receipt.beforeContext = e.context;
        receipt.session = e.session;
      }
      times[e.stage] = e.ms;
      return;
    }
    if (
      e.stage === "sent" &&
      times.sent === undefined &&
      times.directory !== undefined &&
      times.device !== undefined &&
      times.artifact !== undefined
    ) {
      times.sent = at;
      return;
    }
    if (times.sent === undefined) throw Error("unsent");
    if (e.stage === "headers" && times.headers === undefined && !size && times.end === undefined) {
      times.headers = at;
      return;
    }
    if (e.stage === "chunk" && times.end === undefined) {
      const bytes = Uint8Array.from(atob(e.data), (c) => c.charCodeAt(0));
      if (!bytes.length || (size += bytes.length) > maxLog) throw Error("size");
      times.firstByte ??= at;
      chunks.push(bytes);
      const lines = (pending + decode.decode(bytes, { stream: true })).split(/\r\n?|\n/);
      pending = lines.pop()!;
      for (const line of lines) frame(line, at);
      return;
    }
    if (e.stage === "end" && times.end === undefined) {
      times.end = at;
      frame(pending + decode.decode(), at);
      return;
    }
    if (e.stage === "verified" && times.end !== undefined) {
      receipt.beforeAge = e.beforeAge;
      receipt.template = e.template;
      receipt.post = e.post;
      verified = terminal = true;
      return;
    }
    throw Error("sequence");
  }

  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const abort = () => {
    times.cancelled = now();
    void reader?.cancel().catch(() => {});
  };
  signal.addEventListener("abort", abort, { once: true });
  try {
    signal.throwIfAborted();
    const res = await send("run", signal, model.id);
    if (!res.ok) {
      receipt.status = captureRefusal(res);
      if (res.status === 409 && (await res.json()).reason === "expired") receipt.status = "expired";
    } else {
      if (!res.body) throw Error("missing");
      reader = res.body.getReader();
      const wire = new TextDecoder("utf-8", { fatal: true });
      let rest = "",
        wireSize = 0;
      while (true) {
        signal.throwIfAborted();
        const { value, done } = await reader.read();
        signal.throwIfAborted();
        const at = now();
        if (done) {
          rest += wire.decode();
          if (rest.trim()) event(JSON.parse(rest), at);
          break;
        }
        if ((wireSize += value.byteLength) > maxLog * 4) throw Error("size");
        const lines = (rest + wire.decode(value, { stream: true })).split("\n");
        rest = lines.pop()!;
        for (const line of lines) if (line.trim()) event(JSON.parse(line), at);
      }
    }
  } catch {
    verified = false;
    receipt.status = "interrupted";
  } finally {
    await reader?.cancel().catch(() => {});
  }
  const ended = times.end ?? times.cancelled ?? now();
  const bytes = new Uint8Array(chunks.reduce((sum, b) => sum + b.length, 0));
  let cursor = 0;
  for (const b of chunks) {
    bytes.set(b, cursor);
    cursor += b.length;
  }
  receipt.bytes = bytes;

  try {
    // Only export an association the existing replay importer can validate.
    // Incomplete UTF-8 tails are retained as raw bytes, never repaired.
    if (times.sent === undefined || !bytes.length) return receipt;
    const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    const preview = inspectStream(raw);
    if (
      preview.protocol !== "ollama" ||
      preview.result.model !== model.label ||
      preview.result.status === "conflict"
    )
      return receipt;
    if (!verified && preview.result.status === "complete") return receipt;
    const attachment = JSON.stringify(
      {
        format: timingFormat,
        unit: "ms",
        clock: crypto.randomUUID(),
        request: crypto.randomUUID(),
        digest: await timingDigest(raw),
        started: 0,
        sent: times.sent,
        firstByte: times.firstByte,
        ended,
        frames,
        cache: "fresh",
      },
      null,
      2,
    );
    const timing = await parseTiming(raw, attachment);
    receipt.timing = attachment;
    if (!verified || signal.aborted || (preview.result.status === "complete" && !captureTiming(timing)))
      return receipt;
    const plan = publicWaitPlan();
    const active = await freezeScope(plan, [], makeBudget(plan, [1], "A"), 1, []);
    signal.throwIfAborted();
    const run = bindWait(
      { plan, active, rows: [] },
      { ...preview, logDigest: timing.digest },
      timing,
      "A",
      1,
      preview.result.input ?? null,
    );
    if (!run) return receipt;
    receipt.run = run;
    if (run.complete) {
      times.graded = now();
      receipt.status = run.pass ? "pass" : "fail";
    }
    return receipt;
  } catch {
    return receipt;
  } finally {
    signal.removeEventListener("abort", abort);
    if (signal.aborted) {
      receipt.status = signal.reason?.name === "TimeoutError" ? "timeout" : "cancelled";
      times.cancelled ??= now();
      if (verified) delete receipt.timing;
      delete receipt.run;
      delete times.graded;
    }
  }
}
