import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";

export const SAMPLING_LIMIT = 8192;
export const samplingKeys = {
  ollama: ["temperature", "top_p", "top_k", "seed", "repeat_penalty", "num_predict"],
  chat: [
    "temperature",
    "top_p",
    "top_k",
    "seed",
    "repeat_penalty",
    "frequency_penalty",
    "max_tokens",
    "max_completion_tokens",
  ],
  lmstudio: ["temperature", "top_p", "top_k", "min_p", "repeat_penalty", "max_output_tokens"],
} as const;
type Endpoint = keyof typeof samplingKeys;
type WireKey = (typeof samplingKeys)[Endpoint][number];
const budgets = ["num_predict", "max_tokens", "max_completion_tokens", "max_output_tokens"];
const displayOrder = [
  "temperature",
  "top_p",
  "top_k",
  "min_p",
  "seed",
  "repeat_penalty",
  "frequency_penalty",
  "budget",
] as const;
type Parameter = (typeof displayOrder)[number];
type Values = Partial<Record<Parameter, { field: WireKey; value: number | null }>>;
export type SamplingDraft = {
  endpoint: Endpoint | "";
  request: string;
  reported: string;
  selectionSeed: string;
  preset: boolean;
};
export type SamplingPair = [SamplingDraft, SamplingDraft];
export type SamplingProblem =
  | "endpoint"
  | "empty"
  | "large"
  | "syntax"
  | "duplicate"
  | "depth"
  | "level"
  | "fields"
  | "number"
  | "budget"
  | "evidence"
  | "seed";
export type SamplingEvidence = {
  endpoint: Endpoint;
  request: Values;
  reported: Values;
  selectionSeed: string;
  preset: boolean;
};
export type SamplingInput = { ok: false; problem: SamplingProblem } | { ok: true; data: SamplingEvidence };

export function blankSampling(): SamplingPair {
  const side = { endpoint: "" as const, request: "", reported: "", selectionSeed: "", preset: false };
  return [{ ...side }, { ...side }];
}
export function samplingExample(): SamplingPair {
  return [0.8, 0.95].map((top_p) => {
    const params = { temperature: 0, top_p, seed: 42 };
    return {
      endpoint: "ollama",
      request: JSON.stringify({ options: params }, null, 2),
      reported: JSON.stringify({ effective_parameters: params }),
      selectionSeed: "7",
      preset: false,
    };
  }) as SamplingPair;
}
export function samplingSize(raw: string) {
  return raw.length > SAMPLING_LIMIT || new TextEncoder().encode(raw).byteLength > SAMPLING_LIMIT;
}
class Problem {
  constructor(readonly problem: SamplingProblem) {}
}
function need(value: unknown, problem: SamplingProblem): asserts value {
  if (!value) throw new Problem(problem);
}
function object(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function memberCount(v: unknown, depth = 0): number {
  need(depth <= 4, "depth");
  let count = 0;
  if (object(v)) for (const child of Object.values(v)) count += 1 + memberCount(child, depth + 1);
  else if (Array.isArray(v)) for (const child of v) count += memberCount(child, depth + 1);
  return count;
}
function validateNumbers(raw: string) {
  // A safe JSON number in memory may have started as an unsafe integer or a
  // decimal rounded into one. Check the wire tokens without matching strings.
  for (const [, key, token] of raw.matchAll(/("(?:\\.|[^"\\])*")\s*(?::\s*([-+\deE.]+))?/gu)) {
    if (!token) continue;
    const name = JSON.parse(key),
      n = Number(token);
    need(Number.isFinite(n) && Math.abs(n) <= Number.MAX_SAFE_INTEGER, "number");
    if (["seed", "top_k", ...budgets].includes(name)) {
      need(/^-?\d+$/.test(token) && Number.isSafeInteger(n), "number");
    } else if (/[.eE]/.test(token)) {
      const digits = token
        .split(/[eE]/)[0]
        .replace(/\D/g, "")
        .replace(/^0+|0+$/g, "");
      need(digits.length <= 15 && (!digits.length || Math.abs(n) >= 1e-307), "number");
    }
  }
}
function readParams(raw: string, endpoint: Endpoint, reported: boolean): Values {
  if (!raw.trim() && reported) return {};
  need(raw.trim(), "empty");
  const value: unknown = JSON.parse(raw);
  need(object(value), "syntax");
  need(memberCount(value) === countJsonMembers(raw, true), "duplicate");
  const wrapper = reported ? "effective_parameters" : endpoint === "ollama" ? "options" : null;
  if (wrapper) {
    need(Object.keys(value).length === 1 && object(value[wrapper]), reported ? "evidence" : "level");
  }
  const params = (wrapper ? value[wrapper] : value) as Record<string, unknown>;
  need(!("options" in params || "effective_parameters" in params), "level");
  const entries = Object.entries(params);
  need(entries.filter(([key]) => budgets.includes(key)).length < 2, "budget");
  need(
    entries.every(([key]) => (samplingKeys[endpoint] as readonly string[]).includes(key)),
    "fields",
  );
  validateNumbers(raw);
  const result: Values = {};
  for (const [key, num] of entries) {
    const field = key as WireKey;
    const name = budgets.includes(field) ? "budget" : (field as Parameter);
    if (num !== null) {
      need(typeof num === "number" && Number.isFinite(num), "number");
      switch (name) {
        case "temperature":
          need(num >= 0 && (endpoint !== "lmstudio" || num <= 1), "number");
          break;
        case "top_p":
        case "min_p":
          need(num >= 0 && num <= 1, "number");
          break;
        case "top_k":
        case "repeat_penalty":
          need(num >= 0, "number");
          break;
        case "frequency_penalty":
          need(num >= -2 && num <= 2, "number");
          break;
        case "budget":
          need(num > 0 || (field === "num_predict" && num === -1), "number");
          break;
      }
    }
    result[name] = { field, value: num };
  }
  return result;
}

export function readSampling(draft: SamplingDraft): SamplingInput {
  try {
    const { endpoint, request, reported, selectionSeed, preset } = draft;
    need(endpoint && Object.hasOwn(samplingKeys, endpoint), "endpoint");
    need(
      !samplingSize(request) && !samplingSize(reported) && !samplingSize(request + reported + selectionSeed),
      "large",
    );
    need(/^[\p{L}\p{N}_.-]{0,100}$/u.test(selectionSeed), "seed");
    need(typeof preset === "boolean", "fields");
    return {
      ok: true,
      data: {
        endpoint,
        request: readParams(request, endpoint, false),
        reported: readParams(reported, endpoint, true),
        selectionSeed,
        preset,
      },
    };
  } catch (e) {
    return { ok: false, problem: e instanceof Problem ? e.problem : "syntax" };
  }
}

function compare(a: Values[Parameter], b: Values[Parameter]): "unknown" | "equal" | "different" | "field" {
  if (a?.value == null || b?.value == null) return "unknown";
  if (a.field !== b.field) return "field";
  return a.value === b.value ? "equal" : "different";
}
export function compareSampling(a: SamplingEvidence, b: SamplingEvidence) {
  const endpointsDiffer = a.endpoint !== b.endpoint;
  const selection =
    !a.selectionSeed || !b.selectionSeed ? "unknown" : a.selectionSeed === b.selectionSeed ? "equal" : "different";
  const rows = displayOrder
    .filter((k) => a.request[k] || b.request[k] || a.reported[k] || b.reported[k])
    .map((key) => {
      const sides = [a, b].map(({ request, reported }) => ({
        request: request[key],
        reported: reported[key],
        match: compare(request[key], reported[key]),
      }));
      return {
        key,
        sides,
        intent: compare(a.request[key], b.request[key]),
        reported: compare(a.reported[key], b.reported[key]),
      };
    });
  const changed = rows.filter((r) => r.intent === "different").map((r) => r.key);
  const mismatches = rows.filter((r) => r.sides.some((s) => s.match === "different" || s.match === "field")).length;
  const unclear = rows.filter((r) => r.intent === "field" || r.intent === "unknown").length;
  const unverified = rows.filter((r) => r.sides.some((s) => s.match !== "equal")).length;
  // Even a clean one-factor plan is only a reason to run a controlled trial.
  const action =
    endpointsDiffer || selection === "different" || unclear || mismatches
      ? "align"
      : changed.length > 1
        ? "isolate"
        : !rows.length || unverified
          ? "verify"
          : changed.length
            ? "trial"
            : "repeat";
  return {
    rows,
    selection,
    endpointsDiffer,
    changed,
    mismatches,
    unclear,
    unverified,
    action,
    dispatched: 0,
  } as const;
}
export type SamplingReview = ReturnType<typeof compareSampling>;

// One shared baseline, then a separate trial for each changed field. An
// identical configuration can instead be measured twice as a repeat control.
export function samplingEstimate(review: SamplingReview, tasks: number, rounds: number) {
  if (
    !review.rows.length ||
    review.action === "align" ||
    !Number.isSafeInteger(tasks) ||
    tasks < 1 ||
    tasks > 256 ||
    !Number.isSafeInteger(rounds) ||
    rounds < 1 ||
    rounds > 10
  )
    return null;
  return tasks * rounds * (1 + Math.max(1, review.changed.length));
}
