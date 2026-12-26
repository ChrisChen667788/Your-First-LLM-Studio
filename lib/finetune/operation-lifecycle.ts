import { appendExperimentEvent } from "@/features/experiments/timeline-service";
import type { AppendExperimentEventInput } from "@/features/experiments/contracts";
import { buildFineTuneOperationEventReferences } from "@/features/finetune/experiment-references";
import { saveFineTuneOperation } from "./repository";

type FineTuneOperationInput = Parameters<typeof saveFineTuneOperation>[0];
type FineTuneCompletionEvent = Pick<
  AppendExperimentEventInput,
  "title" | "targetIds" | "metadata"
>;

export function completeFineTuneOperation(input: {
  operation: FineTuneOperationInput;
  event: FineTuneCompletionEvent;
}) {
  const operation = saveFineTuneOperation(input.operation);
  appendExperimentEvent({
    kind: "finetune",
    status: "completed",
    title: input.event.title,
    summary: operation.summary,
    relatedId: operation.id,
    ...buildFineTuneOperationEventReferences(operation),
    ...(input.event.targetIds ? { targetIds: input.event.targetIds } : {}),
    ...(input.event.metadata ? { metadata: input.event.metadata } : {}),
  });
  return operation;
}
