import type { StructuredMeta } from "../features/benchmark/structured-report";
import type { CatalogArtifact } from "../features/runtime/user-managed-catalog";
import type { runUserManagedChat } from "../features/runtime/user-managed-chat";
import { EndpointRefreshConflict } from "../features/runtime/user-managed-endpoints";
import { stableGeneration } from "./load-observations";

type Reply=Awaited<ReturnType<typeof runUserManagedChat>>;
export function observation(reply:Reply) {
  const r=reply.runtimeEvidence;
  return {revision:!!r.actualArtifactRevision,quantization:!!r.actualQuantization,
    context:r.effectiveContextWindow??null,mode:r.effectiveThinkingMode??null,
    submitted:r.submittedInputTokens??null,inputCut:r.inputTruncated??null};
}

// Keep raw identity evidence only in memory for the lifetime of this invocation.
// Same tag or identical availability flags alone never prove matching weights.
export function pairedGuard(model:string) {
  const stable=stableGeneration(model);
  let first:CatalogArtifact|undefined;
  const conflict=()=>new EndpointRefreshConflict("Changed selection between measurements");
  return {
    catalog(artifact:CatalogArtifact|undefined,meta:StructuredMeta) {
      const item=artifact??{model};
      if(first){
        for(const k of ["model","selectedVariant","artifactRevision","quantizationLabel","bytes","sourceRepoId","maxContext","parameters","loadedContext"] as const){
          if(first[k]!==undefined && first[k]!==item[k]) throw conflict();
        }
      }else first=item;
      meta.catalog={revision:!!item.artifactRevision,quantization:!!item.quantizationLabel,variant:!!item.selectedVariant,
        loaded:item.loadedContext??null,maximum:item.maxContext??null};
    },
    accept(reply:Reply) {
      if(!stable(reply)) throw conflict();
      return observation(reply);
    },
  };
}
