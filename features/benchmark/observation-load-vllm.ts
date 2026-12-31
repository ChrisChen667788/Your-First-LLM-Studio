import { checkSize, readObject, ServiceFault, isRecord } from "./portable-service-parser";
import { readVllm } from "./portable-service-vllm";

const roles = ["unknown", "regular", "warmup", "profile"] as const;
export type BatchRole = (typeof roles)[number];
const isolation = ["unknown", "isolated", "shared", "fallback"] as const;
const signals = ["seed", "num_prompts", "num_warmups", "max_concurrency"] as const;
type Flag = (typeof signals)[number];
type Options = Partial<Record<Flag, number>> & { profile?: boolean };
function count(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
}
function parseFlag(v: unknown) {
  if (v === undefined || v === null) return;
  if (v === true || v === "true") return true;
  if (v === false || v === "false") return false;
  throw new ServiceFault("profile");
}

function assign(options: Options, key: Flag, raw: unknown) {
  const n = typeof raw === "string" && /^\d{1,16}$/.test(raw) ? Number(raw) : raw;
  if (!count(n) || (key === "max_concurrency" && n === 0)) throw new ServiceFault("format");
  if (options[key] !== undefined && options[key] !== n) throw new ServiceFault("format");
  options[key] = n;
}

// Narrow, non-executing projection. Shell control operators, expansions and
// ambiguous quoting are rejected. Unknown values never enter the returned view.
export function projectCommand(raw: unknown) {
  const options: Options = {};
  if (raw == null) return options;
  if (typeof raw !== "string" || raw.length > 16384 || /[;\r\n\u0000|&<>$\\\x60]/.test(raw))
    throw new ServiceFault("format");
  const tokens = raw.trim().match(/"[^"]*"|'[^']*'|[^\s"']+/g) ?? [];
  if (
    !tokens.length ||
    tokens.join(" ") !== raw.trim().replace(/[ \t]+/g, " ") ||
    tokens.slice(0, 3).join(" ") !== "vllm bench serve"
  )
    throw new ServiceFault("format");
  const seen = new Set<string>();
  for (let i = 3; i < tokens.length; i++) {
    if (tokens[i] === "--" || tokens[i].startsWith("#")) break;
    const match = /^--(seed|num-prompts|num-warmups|max-concurrency|profile)(?:=(.*))?$/.exec(tokens[i]);
    if (!match) continue;
    const [, flag, value] = match;
    if (seen.has(flag)) throw new ServiceFault("format");
    seen.add(flag);
    if (flag === "profile") options.profile = value == null ? true : parseFlag(value);
    else assign(options, flag.replace(/-/g, "_") as Flag, value ?? tokens[++i]);
  }
  return options;
}

type Sample = { ttft: number | null; failed: boolean | null; cached: number | null; role: BatchRole };
function role(v: unknown): BatchRole {
  if (v == null) return "unknown";
  const match = roles.find((k) => k === v);
  if (!match) throw new ServiceFault("format");
  return match;
}
export function readLoadBatch(raw: string) {
  checkSize(raw);
  const input = readObject(raw.replace(/^\uFEFF/, ""));
  const format = input.format === "fls.vllm.v1" ? "vllm-ms" : "vllm";
  const parsed = readVllm(raw, format);
  const n = parsed.samples.length;
  if (!n || !parsed.detailed.includes("clientFirst")) throw new ServiceFault("format");
  const options = projectCommand(input.command);
  if (input.args != null && !isRecord(input.args)) throw new ServiceFault("format");
  for (const source of [input, ...(isRecord(input.args) ? [input.args] : [])]) {
    for (const key of signals) if (source[key] != null) assign(options, key, source[key]);
    const profile = parseFlag(source.profile);
    if (profile !== undefined) {
      if (options.profile !== undefined && options.profile !== profile) throw new ServiceFault("profile");
      options.profile = profile;
    }
  }
  if (
    options.profile !== undefined &&
    parsed.round !== "unknown" &&
    options.profile !== (parsed.round === "profile")
  )
    throw new ServiceFault("profile");
  if (options.num_prompts !== undefined && options.num_prompts < n) throw new ServiceFault("format");
  let declared = role(input.benchmark_role);
  if (options.profile || parsed.round === "profile") {
    if (declared === "regular" || declared === "warmup") throw new ServiceFault("profile");
    declared = "profile";
  }
  const excluded = parsed.excluded;
  if (
    input.request_roles !== undefined &&
    (!Array.isArray(input.request_roles) || input.request_roles.length !== n)
  )
    throw new ServiceFault("length");
  const requestRoles = input.request_roles as unknown[] | undefined;
  const cached = input.cached_tokens;
  if (cached !== undefined && (!Array.isArray(cached) || cached.length !== n)) excluded.push("cached_tokens");
  const hits = Array.isArray(cached) && cached.length === n ? cached : [];
  const lengths = Array.isArray(input.input_lens) && input.input_lens.length === n ? input.input_lens : [];
  const warmup = isolation.find((s) => s === input.warmup_isolation);
  if (warmup === undefined && input.warmup_isolation !== undefined) throw new ServiceFault("format");
  if (options.num_warmups === 0 && warmup && warmup !== "unknown") throw new ServiceFault("format");
  const samples = parsed.samples.map((s, i): Sample => {
    const item = role(requestRoles?.[i]);
    if (item === "regular" && (declared === "profile" || declared === "warmup")) throw new ServiceFault("profile");
    const cached = hits[i],
      len = lengths[i];
    return {
      ttft: s.clientFirst,
      failed: s.failed,
      cached: count(cached) && (!count(len) || cached <= len) ? cached : null,
      role: item === "unknown" ? declared : item,
    };
  });
  return { format: parsed.format, options, declared, excluded, samples, warmup: warmup ?? ("unknown" as const) };
}

export type LoadBatch = ReturnType<typeof readLoadBatch>;
function summarize(samples: Sample[]) {
  let mean = 0,
    observed = 0,
    failed = 0,
    hits = 0,
    known = 0;
  for (const s of samples) {
    if (s.failed === true) {
      failed++;
      continue;
    }
    if (s.failed === false && s.ttft !== null) mean += (s.ttft - mean) / ++observed;
    if (s.failed === false && s.cached !== null) {
      known++;
      if (s.cached > 0) hits++;
    }
  }
  return {
    mean: observed ? mean : null,
    total: samples.length,
    observed,
    failed,
    missing: samples.length - observed - failed,
    hits,
    known,
  };
}
export function groupBatch(batch: LoadBatch, confirm: BatchRole = "unknown") {
  const groups = { unknown: 0, warmup: 0, profile: 0, regular: 0 };
  const included: Sample[] = [];
  for (const sample of batch.samples) {
    const r = sample.role === "unknown" ? confirm : sample.role;
    groups[r]++;
    if (r === "regular") included.push(sample);
  }
  return { groups, first: summarize(included.slice(0, 1)), rest: summarize(included.slice(1)) };
}
export function sameSeed(a?: LoadBatch, b?: LoadBatch) {
  return a?.options.seed !== undefined && a.options.seed === b?.options.seed;
}
