import type { AgentCompareResponse } from "@/lib/agent/types";
import { computeTokenOverlap, extractJsonKeys } from "./components/compare-utils";

type CompareLaneResult = AgentCompareResponse["results"][number];

export type CompareReviewRow = {
  lane: CompareLaneResult;
  overlap: number;
  lengthDelta: number;
  schemaStatus: string;
  isBase: boolean;
};

export function buildCompareReviewRows(input: {
  results: CompareLaneResult[] | undefined;
  baseResult: CompareLaneResult | null;
  schemaUnavailableLabel: string;
  schemaMatchLabel: string;
  schemaMismatchLabel: string;
}): CompareReviewRow[] {
  if (!input.results?.length || !input.baseResult) return [];
  const baseResult = input.baseResult;
  const baseJsonKeys = extractJsonKeys(baseResult.content);
  return input.results.map((lane) => {
    const overlap = computeTokenOverlap(baseResult.content, lane.content);
    const candidateJsonKeys = extractJsonKeys(lane.content);
    const schemaStatus =
      !baseJsonKeys || !candidateJsonKeys
        ? input.schemaUnavailableLabel
        : JSON.stringify(baseJsonKeys) === JSON.stringify(candidateJsonKeys)
          ? input.schemaMatchLabel
          : input.schemaMismatchLabel;
    return {
      lane,
      overlap,
      lengthDelta: lane.content.length - baseResult.content.length,
      schemaStatus,
      isBase: lane.targetId === baseResult.targetId,
    };
  });
}
