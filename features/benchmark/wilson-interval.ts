import type { WilsonInterval } from "./reproducibility-contracts";

export function buildWilsonInterval(correct: number, total: number): WilsonInterval {
  if (total <= 0) return { method: "wilson-95", low: 0, high: 0 };
  const z = 1.959963984540054;
  const p = correct / total;
  const denominator = 1 + (z * z) / total;
  const center = (p + (z * z) / (2 * total)) / denominator;
  const margin = (z / denominator) * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total));
  return {
    method: "wilson-95",
    low: Number(Math.max(0, (center - margin) * 100).toFixed(2)),
    high: Number((Math.min(1, center + margin) * 100).toFixed(2)),
  };
}
