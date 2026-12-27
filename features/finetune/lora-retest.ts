import { z } from "zod";
import { describeLoraAnswer } from "@/features/benchmark/lora-quality";
import {
  countJsonMembers,
  evaluatePersonalJson,
  normalizePersonalJsonRule,
  PERSONAL_JSON_EVALUATOR_VERSION,
} from "@/lib/agent/benchmark-personal-json";

const id = z.string().trim().min(1).max(96);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const metric = z.number().nonnegative();
const uint = z.number().int().nonnegative();
const seed = uint.max(0xffffffff);
const answer = z.strictObject({
  text: z.string().max(12000),
  ms: metric,
  peakBytes: uint.nullable(),
  effectiveSeed: seed.nullable(),
  finish: z.enum(["stop", "length", "error"]),
  decode: z
    .strictObject({
      inputSha256: digest,
      promptTokens: uint.positive(),
      outputTokens: uint.positive(),
      temperature: metric,
      limit: uint.positive(),
    })
    .optional(),
});
const item = z.strictObject({
  id,
  source: id,
  originalSourceGroupId: id.optional(),
  // Declared task language. Missing labels are not guessed from the UI or text.
  language: z.string().regex(/^[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-(?:[A-Z]{2}|[0-9]{3}))?$/)
    .refine((value) => !["und", "mul", "zxx"].includes(value.split("-")[0])).optional(),
  material: z.string().min(1).max(800),
  instruction: z.string().min(1).max(400),
  expected: z
    .record(id, z.union([z.string().max(800), z.boolean(), z.number().int()]))
    .refine((v) => Object.keys(v).length > 0 && Object.keys(v).length <= 10),
});
export const loraCases = z.array(item).min(1).max(100);
const row = z.strictObject({
  id,
  seed,
  baseline: answer.optional(),
  candidate: answer.optional(),
  rollback: answer.optional(),
});
const receipt = z.strictObject({
  schema: z.enum(["studio.lora-retest.v1", "studio.lora-retest.v2"]),
  restoration: z
    .strictObject({ before: digest, after: digest, trainSeed: seed.nullable(), inputs: z.record(id, digest) })
    .optional(),
  baseSha256: digest,
  baseRevision: z.string().min(1).max(256),
  model: z.string().max(256).optional(),
  checkpoint: id.optional(),
  runAt: id.optional(),
  runnerSha256: digest.optional(),
  promptSetSha256: digest.optional(),
  adapterSha256: digest,
  checkpointSha256: digest,
  templateSha256: digest,
  bits: uint.positive().nullable(),
  mounted: uint,
  mode: z.literal("standard"),
  mlxLm: id,
  limit: uint.positive(),
  temperature: metric,
  audit: z.strictObject({
    train: uint,
    validation: uint,
    dataSha256: digest,
    overlap: z.array(id).max(100),
    custom: z.boolean(),
  }),
  sentinel: z.strictObject({ prompt: z.string().min(1).max(500), before: answer, after: answer, remaining: uint }),
  cost: z.strictObject({ loadMs: metric, mountMs: metric, unloadMs: metric }),
  seeds: z.array(seed).length(3),
  cases: loraCases,
  rows: z.array(row).max(300),
});
export type LoraReceipt = z.infer<typeof receipt>;
type ReceiptRow = z.infer<typeof row>;
type Side = "baseline" | "candidate";

function grade(sample: ReceiptRow[Side], task: LoraReceipt["cases"][number]) {
  if (!sample || sample.finish !== "stop") return null;
  const rule = normalizePersonalJsonRule({
    version: 1,
    exactKeys: true,
    fields: Object.entries(task.expected).map(([key, equals]) => ({ key, type: typeof equals, equals })),
  });
  const result = evaluatePersonalJson(sample.text, rule, task.id);
  const checks = result.evaluation?.checks ?? [];
  const failure = checks.find((check) => check.status === "fail");
  return {
    ...describeLoraAnswer(checks, result.passed ?? null),
    failure,
    // Two failures are not stable if e.g. a wrong value turns into invalid JSON.
    fingerprint: JSON.stringify(
      checks.map((check) => [check.kind, check.key, check.status, check.differencePath]),
    ),
  };
}

function normalized(value: string) {
  return value.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();
}

// Do not let a second declaration silently replace a seed, source, or reference field.
export function readLoraJson(raw: string): unknown {
  const value: unknown = JSON.parse(raw);
  const work = [value];
  let count = 0;
  while (work.length) {
    const obj = work.pop();
    if (!obj || typeof obj !== "object") continue;
    const entries = Object.values(obj);
    if (!Array.isArray(obj)) count += entries.length;
    for (const entry of entries) if (entry && typeof entry === "object") work.push(entry);
  }
  if (count !== countJsonMembers(raw, true)) throw Error("复测记录含重复的 JSON 字段。");
  return value;
}

// The same failed rule can hide a changed value (e.g. 7 -> 8 when 9 was expected).
// Ignore whitespace and key order only for flat, unambiguous JSON objects.
export function sameRollbackValue(before: string, after: string): boolean {
  if (before === after) return true;
  try {
    const flat = (raw: string) => {
      const value = readLoraJson(raw);
      if (!value || typeof value !== "object" || Array.isArray(value)) return null;
      const fields = Object.entries(value);
      if (!fields.every(([, x]) => typeof x === "string" || typeof x === "boolean" || Number.isSafeInteger(x))) return null;
      const keys = fields.map(([key]) => key).sort();
      return JSON.stringify(keys.map((key) => [key, (value as Record<string,unknown>)[key]]));
    };
    const first = flat(before);
    return first !== null && first === flat(after);
  } catch { return false; }
}

/** Recompute from raw answers and the planned Cartesian product. Never trust imported totals. */
export function inspectLoraRetest(value: unknown) {
  const parsed = receipt.safeParse(value);
  if (!parsed.success) throw new Error("复测文件不完整或版本不匹配，请选择本机导出的 LoRA JSON。");
  const data = parsed.data;
  const { cases, seeds, rows, sentinel, audit } = data;
  const ids = new Set(cases.map((c) => c.id));
  const materials = new Set(cases.map((c) => normalized(c.material)));
  if (
    ids.size !== cases.length ||
    materials.size !== cases.length ||
    materials.has("") ||
    new Set(seeds).size !== seeds.length
  )
    throw new Error("题号、材料和种子需要分别去重。");
  const sourceKey = (task: LoraReceipt["cases"][number]) => normalized(task.originalSourceGroupId ?? task.source);
  const aliases = new Map<string, string>();
  const overlapping = new Set<string>();
  if (audit.overlap.some((k) => !ids.has(k)) || new Set(audit.overlap).size !== audit.overlap.length)
    throw Error("材料重合清单与题号不匹配。");
  for (const task of cases) {
    const source = sourceKey(task);
    for (const alias of [normalized(task.source), source]) {
      if (aliases.has(alias) && aliases.get(alias) !== source) throw Error("译本来源组不一致。");
      aliases.set(alias, source);
    }
    if (audit.overlap.includes(task.id)) overlapping.add(source);
  }
  const roundTrip = data.schema === "studio.lora-retest.v2";
  const identity = data.restoration;
  const calls = [sentinel.before, sentinel.after, ...rows.flatMap((r) => [r.baseline, r.candidate, r.rollback])];
  const detailed = calls.some((s) => s?.decode);
  if (!roundTrip && (identity || rows.some((r) => r.rollback) || detailed))
    throw Error("旧档不支持卸载后复测字段。");
  const verifiedInputs =
    !!identity &&
    Object.keys(identity.inputs).length === cases.length &&
    cases.every((c) => Object.hasOwn(identity.inputs, c.id)) &&
    new Set(Object.values(identity.inputs)).size === cases.length;
  function decodeMatches(sample: ReceiptRow["baseline"], taskId?: string) {
    if (!detailed) return true;
    const trace = sample?.decode;
    return (
      !!trace &&
      trace.inputSha256 ===
        (taskId === undefined ? sentinel.before.decode?.inputSha256 : identity?.inputs[taskId]) &&
      trace.limit === data.limit &&
      trace.temperature === (taskId === undefined ? 0 : data.temperature) &&
      trace.outputTokens <= data.limit &&
      (sample?.finish !== "length" || trace.outputTokens === data.limit)
    );
  }
  const slots = new Map<string, ReceiptRow>();
  const key = (id: string, seed: number) => JSON.stringify([id, seed]);
  for (const row of rows) {
    const slot = key(row.id, row.seed);
    if (!ids.has(row.id) || !seeds.includes(row.seed) || slots.has(slot))
      throw new Error("存在计划外或重复的题目与种子组合。");
    slots.set(slot, row);
  }
  const planned = cases.flatMap((task) =>
    seeds.map((seed) => {
      const raw = slots.get(key(task.id, seed));
      const baseline = grade(raw?.baseline, task);
      const candidate = grade(raw?.candidate, task);
      const decoding =
        decodeMatches(raw?.baseline, task.id) &&
        decodeMatches(raw?.candidate, task.id) &&
        raw?.baseline?.decode?.promptTokens === raw?.candidate?.decode?.promptTokens;
      const verified =
        decoding &&
        data.temperature > 0 &&
        raw?.baseline?.effectiveSeed === seed &&
        raw?.candidate?.effectiveSeed === seed;
      const complete = baseline?.strict != null && candidate?.strict != null;
      return {
        task,
        seed,
        raw,
        baseline,
        candidate,
        verified,
        complete,
        decoding,
        independent: !overlapping.has(sourceKey(task)),
      };
    }),
  );
  const pairs = planned.filter((p) => p.complete && p.verified);
  const independent = pairs.filter((p) => p.independent);
  const sources = new Set(independent.map((p) => sourceKey(p.task))).size;
  const missing = planned.filter((p) => !p.complete || !p.verified).map((p) => ({ id: p.task.id, seed: p.seed }));
  const rollback = planned.map((p) => {
    const again = p.raw?.rollback,
      score = grade(again, p.task);
    const decoding =
      decodeMatches(again, p.task.id) &&
      decodeMatches(p.raw?.baseline, p.task.id) &&
      again?.decode?.promptTokens === p.raw?.baseline?.decode?.promptTokens;
    const measured =
      decoding &&
      data.temperature > 0 &&
      again?.effectiveSeed === p.seed &&
      p.raw?.baseline?.effectiveSeed === p.seed &&
      score?.strict != null &&
      p.baseline?.strict != null;
    return {
      id: p.task.id,
      seed: p.seed,
      measured,
      score,
      decoding,
      stable: measured && score?.fingerprint === p.baseline?.fingerprint,
      sameValue: measured && sameRollbackValue(p.raw!.baseline!.text, again!.text),
      exact: measured && again?.text === p.raw?.baseline?.text,
    };
  });
  const coverage = data.seeds.map((seed) => ({
    seed,
    pairs: pairs.filter((p) => p.seed === seed).length,
    sources: new Set(independent.filter((p) => p.seed === seed).map((p) => sourceKey(p.task))).size,
    stable: rollback.filter((r) => r.seed === seed && r.stable).length,
    exact: rollback.filter((r) => r.seed === seed && r.exact).length,
  }));
  const sentinelMatches =
    decodeMatches(sentinel.before) &&
    decodeMatches(sentinel.after) &&
    sentinel.before.decode?.promptTokens === sentinel.after.decode?.promptTokens;
  const decodeVerified =
    detailed && sentinelMatches && planned.every((p) => p.decoding) && rollback.every((r) => r.decoding);
  const restored =
    (!roundTrip ||
      Boolean(verifiedInputs && identity?.before === identity?.after && rollback.every((r) => r.stable && r.sameValue))) &&
    sentinelMatches &&
    sentinel.remaining === 0 &&
    sentinel.before.finish === "stop" &&
    sentinel.after.finish === "stop" &&
    !!sentinel.before.text.trim() &&
    sentinel.before.text === sentinel.after.text;
  function totals(side: Side) {
    const count = (field: "parse" | "types" | "value" | "strict") => pairs.filter((p) => p[side]?.[field]).length;
    const ms = pairs.map((p) => p.raw![side]!.ms).sort((a, b) => a - b);
    const peaks = pairs.map((p) => p.raw![side]!.peakBytes);
    return {
      parse: count("parse"),
      types: count("types"),
      value: count("value"),
      strict: count("strict"),
      unknownValue: pairs.filter((p) => p[side]?.value == null).length,
      medianMs: ms.length ? (ms[Math.floor(ms.length / 2)] + ms[Math.floor((ms.length - 1) / 2)]) / 2 : null,
      peakBytes: peaks.length && peaks.every((x): x is number => x !== null) ? Math.max(...peaks) : null,
    };
  }
  const baseline = totals("baseline"),
    candidate = totals("candidate");
  const unchanged = pairs.filter((p) => p.raw!.baseline!.text === p.raw!.candidate!.text).length;
  // A repeated seed is a robustness check, not a new independent task.
  const grouped = new Map<string, { improved: boolean; regressed: boolean }>();
  for (const pair of independent) {
    const key = sourceKey(pair.task);
    const outcome = grouped.get(key) ?? { improved: false, regressed: false };
    if (!pair.baseline?.strict && pair.candidate?.strict) outcome.improved = true;
    if (pair.baseline?.strict && !pair.candidate?.strict) outcome.regressed = true;
    grouped.set(key, outcome);
  }
  const groups = [...grouped.values()];
  const bySource = {
    improved: groups.filter((o) => o.improved && !o.regressed).length,
    regressed: groups.filter((o) => o.regressed && !o.improved).length,
    mixed: groups.filter((o) => o.improved && o.regressed).length,
  };
  const gaps: string[] = [];
  if (!data.bits || !data.mounted) gaps.push("量化或实际挂载未核实");
  if (detailed && !decodeVerified) gaps.push("实际输入或解码参数不一致");
  if (!restored) gaps.push("卸载未通过检查");
  if (roundTrip && !verifiedInputs) gaps.push("实际输入摘要缺失或重复");
  if (roundTrip && (!identity || identity.before !== identity.after)) gaps.push("挂载前后基座权重未能核对");
  if (roundTrip && rollback.some((r) => !r.measured)) gaps.push("缺少同种子卸载复测");
  if (roundTrip && rollback.some((r) => r.measured && !r.stable)) gaps.push("卸载复测的判分发生变化");
  if (roundTrip && rollback.some(r => r.stable && !r.sameValue)) gaps.push("卸载复测同分但内容不一致");
  if (!audit.train || audit.overlap.length) gaps.push("训练来源未知或材料重叠");
  if (audit.custom) gaps.push("自选材料尚需人工确认未参与训练与挑选检查点");
  if (planned.some((p) => !p.complete)) gaps.push("有缺答、截断或无法判分的记录");
  if (planned.some((p) => p.complete && p.decoding && !p.verified)) gaps.push("两侧生效种子未核实");
  if (sources < 2) gaps.push("可核对的独立来源不足");
  const gains = pairs.filter((p) => p.baseline?.value === false && p.candidate?.value === true).length;
  const losses = pairs.filter((p) => p.baseline?.value === true && p.candidate?.value === false).length;
  const verdict: "unverified" | "regression" | "observed" | "no-gain" = gaps.length
    ? "unverified"
    : losses || pairs.some((p) => p.baseline?.strict && !p.candidate?.strict)
      ? "regression"
      : gains && candidate.strict > baseline.strict
        ? "observed"
        : "no-gain";
  const formatGains = pairs.filter((p) => p.baseline?.format === false && p.candidate?.format === true).length;
  const formatLosses = pairs.filter((p) => p.baseline?.format === true && p.candidate?.format === false).length;
  const delayMs =
    baseline.medianMs != null && candidate.medianMs != null ? candidate.medianMs - baseline.medianMs : null;
  return {
    data,
    planned,
    sources,
    roundTrip,
    coverage,
    rollback,
    formatGains,
    formatLosses,
    decodeVerified,
    detailed,
    delayMs,
    restored,
    missing,
    verified: pairs.length,
    expected: planned.length,
    baseline,
    candidate,
    gains,
    losses,
    gaps,
    verdict,
    unchanged,
    bySource,
    evaluator: "personal-json@" + PERSONAL_JSON_EVALUATOR_VERSION,
  } as const;
}
export type LoraRetest = ReturnType<typeof inspectLoraRetest>;
