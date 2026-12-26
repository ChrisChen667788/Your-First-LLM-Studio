import { z } from "zod";
import type { UpgradeSettings } from "./upgrade-session";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const size = z.number().int().positive().max(1_000_000_000);
const mode = z.enum(["standard", "thinking"]);
const quant = z.string().regex(/^(?:[1-9][0-9]?-bit|[ibf]?fp(?:8|16|32)|q[2-8](?:_[0-9kms]){0,3})$/);
const side = z
  .object({
    backend: z.enum(["MLX", "Ollama", "LM Studio", "llama.cpp", "vLLM", "OpenAI-compatible"]).nullable(),
    location: z.enum(["loopback", "network"]).nullable(),
    files: digest.nullable(),
    actualAdapter: digest.or(z.literal("none")).nullable(),
    adapter: digest.or(z.literal("none")).nullable(),
    runtime: digest.nullable(),
    templateFiles: digest.nullable(),
    quantization: quant.nullable(),
    actualTemplate: digest.nullable(),
    actualRuntime: digest.nullable(),
    actualQuantization: quant.nullable(),
    actualContext: size.nullable(),
    actualLimit: size.nullable(),
    actualMode: mode.nullable(),
    cache: z.literal(null),
    sampling: z.literal(null),
    evidence: z.enum(["planned", "no-answers", "observed", "incomplete"]),
  })
  .strict();
export const environmentSchema = z
  .object({
    format: z.literal("first-llm-studio/public-environment/1"),
    selection: digest,
    build: digest.nullable(),
    context: size,
    limit: size,
    mode,
    rounds: size,
    secondsPerCall: z.number().positive().nullable(),
    budgetUnit: z.enum(["minutes", "calls"]),
    budget: z.number().positive().max(1_000_000_000),
    sides: z.tuple([side, side]),
  })
  .strict();
export type Environment = z.infer<typeof environmentSchema>;
export type LocalComparison = {
  targets: string[];
  settings: UpgradeSettings;
  rounds: number;
  budgetUnit: "minutes" | "calls";
  budget: number;
  secondsPerCall: number | null;
};

export function parseEnvironment(raw: unknown, fingerprint: string) {
  const value = environmentSchema.parse(raw);
  if (value.selection !== fingerprint) throw Error("Different selection");
  return value;
}

const general = {
  build: ["构建", "Build"],
  context: ["请求上下文", "Requested context"],
  limit: ["输出上限", "Output limit"],
  mode: ["思考模式", "Thinking"],
  rounds: ["轮次", "Rounds"],
  budgetUnit: ["预算单位", "Budget unit"],
  budget: ["预算", "Budget"],
  secondsPerCall: ["预计秒数/次", "Estimated seconds per call"],
};
const labels = {
  backend: ["后端", "Engine"],
  location: ["服务地址类型", "Service location"],
  files: ["权重与配置", "Weights and configuration"],
  adapter: ["所选适配器", "Selected adapter"],
  actualAdapter: ["实际适配器", "Loaded adapter"],
  runtime: ["引擎指纹", "Engine fingerprint"],
  templateFiles: ["模板文件", "Template files"],
  quantization: ["所选量化", "Selected quantization"],
  actualTemplate: ["实际模板", "Effective template"],
  actualRuntime: ["实际引擎", "Effective engine"],
  actualQuantization: ["实际量化", "Effective quantization"],
  actualContext: ["实际上下文", "Effective context"],
  actualLimit: ["实际输出上限", "Effective output limit"],
  actualMode: ["实际思考模式", "Effective mode"],
  cache: ["缓存状态", "Cache state"],
  sampling: ["实际采样参数", "Sampling parameters"],
};
type Cell = number | string | null;
export function environmentRows(source: Environment, local: Environment | null, english: boolean) {
  if (local && source.selection !== local.selection) throw Error("Different selection");
  const rows: Array<{
    key: string;
    name: string;
    from: Cell;
    to: Cell;
    state: "unknown" | "same" | "different";
  }> = [];
  function add(key: string, name: string, from: Cell, to: Cell) {
    rows.push({
      key,
      name,
      from,
      to,
      state: from === null || to === null ? "unknown" : from === to ? "same" : "different",
    });
  }
  for (const key of Object.keys(general) as (keyof typeof general)[]) {
    if (key === "secondsPerCall" && source.budgetUnit === "calls" && local?.budgetUnit !== "minutes")
      continue;
    const unitDiff = key === "budget" && local && local.budgetUnit !== source.budgetUnit;
    add(key, general[key][+english], source[key], unitDiff ? null : (local?.[key] ?? null));
  }
  source.sides.forEach((s, i) => {
    for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
      const name =
        (i ? (english ? "Candidate" : "候选") : english ? "Baseline" : "当前") +
        " · " +
        labels[key][+english];
      add(i + "." + key, name, s[key], local?.sides[i][key] ?? null);
    }
  });
  return rows;
}
