import type { Receipt, Stage } from "../features/benchmark/device-receipt";

type DeviceOptions = {
  recipe: Receipt["recipe"];
  endpoint: URL;
  model: string;
  local: boolean;
  remote: boolean;
  verifyArtifact: boolean;
  keepAnswers: boolean;
  out?: string;
  details?: string;
  saveRecipe?: string;
  requireLocalGuard?: boolean;
  repeat?: Receipt["repeat"];
  expectedArtifact?: { digest: string; quantization: string; version: string };
};

export function options(args: string[]): DeviceOptions | null;
export function readPressure(): {
  sensor: "darwin-vm" | "available-ratio";
  level: "normal" | "warning" | "critical";
} | null;
export function check(input: DeviceOptions, stop?: AbortSignal, sample?: typeof readPressure): Promise<{
  summary: Receipt;
  details: Record<string, unknown>;
}>;
export function portableRecipe(summary: Receipt): Record<string, unknown>;
export function summarize(rows: ReadonlyArray<Record<string, unknown>>, durationMs: number): Partial<Stage>;
