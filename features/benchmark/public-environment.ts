import { interfaceText } from "@/components/layout/workspace-routes";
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
  build: ["构建", "Build", "建置", "빌드", "ビルド"] as const,
  context: ["请求上下文", "Requested context", "要求的上下文", "요청 문맥", "要求コンテキスト"] as const,
  limit: ["输出上限", "Output limit", "輸出上限", "출력 한도", "出力上限"] as const,
  mode: ["思考模式", "Thinking", "思考模式", "추론 모드", "思考モード"] as const,
  rounds: ["轮次", "Rounds", "輪次", "반복 횟수", "反復回数"] as const,
  budgetUnit: ["预算单位", "Budget unit", "預算單位", "예산 단위", "予算の単位"] as const,
  budget: ["预算", "Budget", "預算", "예산", "予算"] as const,
  secondsPerCall: ["预计秒数/次", "Estimated seconds per call", "每次預計秒數", "호출당 예상 초", "1回の予想秒数"] as const,
};
const labels = {
  backend: ["后端", "Engine", "後端", "엔진", "エンジン"] as const,
  location: ["服务地址类型", "Service location", "服務位址類型", "서비스 위치", "サービスの場所"] as const,
  files: ["权重与配置", "Weights and configuration", "權重與設定", "가중치와 설정", "重みと設定"] as const,
  adapter: ["所选适配器", "Selected adapter", "所選適配器", "선택한 어댑터", "選択したアダプター"] as const,
  actualAdapter: ["实际适配器", "Loaded adapter", "實際適配器", "적용된 어댑터", "実際のアダプター"] as const,
  runtime: ["引擎指纹", "Engine fingerprint", "引擎指紋", "엔진 지문", "エンジンの指紋"] as const,
  templateFiles: ["模板文件", "Template files", "範本檔案", "템플릿 파일", "テンプレートファイル"] as const,
  quantization: ["所选量化", "Selected quantization", "所選量化", "선택한 양자화", "選択した量子化"] as const,
  actualTemplate: ["实际模板", "Effective template", "實際範本", "적용된 템플릿", "実際のテンプレート"] as const,
  actualRuntime: ["实际引擎", "Effective engine", "實際引擎", "실제 엔진", "実際のエンジン"] as const,
  actualQuantization: ["实际量化", "Effective quantization", "實際量化", "실제 양자화", "実際の量子化"] as const,
  actualContext: ["实际上下文", "Effective context", "實際上下文", "실제 문맥", "実際のコンテキスト"] as const,
  actualLimit: ["实际输出上限", "Effective output limit", "實際輸出上限", "실제 출력 한도", "実際の出力上限"] as const,
  actualMode: ["实际思考模式", "Effective mode", "實際思考模式", "실제 추론 모드", "実際の思考モード"] as const,
  cache: ["缓存状态", "Cache state", "快取狀態", "캐시 상태", "キャッシュ状態"] as const,
  sampling: ["实际采样参数", "Sampling parameters", "實際抽樣參數", "실제 샘플링 설정", "実際のサンプリング設定"] as const,
};
type Cell = number | string | null;
export function environmentRows(source: Environment, local: Environment | null, english: boolean, ui = interfaceText(english ? "en" : "zh-CN")) {
  if (local && source.selection !== local.selection) throw Error("Different selection");
  const label = (terms: Readonly<Parameters<typeof ui>>) => ui(...terms);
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
    const unitDiff = (key === "budget" || key === "secondsPerCall") && local && local.budgetUnit !== source.budgetUnit;
    add(key, label(general[key]), source[key], unitDiff ? null : (local?.[key] ?? null));
  }
  source.sides.forEach((s, i) => {
    for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
      const name =
        (i ? ui("候选", "Candidate", "候選", "후보", "候補") : ui("当前", "Baseline", "目前", "기준", "現在")) +
        " · " +
        label(labels[key]);
      add(i + "." + key, name, s[key], local?.sides[i][key] ?? null);
    }
  });
  return rows;
}
