import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";

export type CacheShape = {layers:number; heads:number; width:number; maxTokens:number};
export type ModelBudget = {
  capacity:number; reserve:number; context:number; parallel:number;
  // Real file size is preferable. Nominal bits omit scale/zero points and mixed precision.
  weights: {gib:number} | {totalB:number; activeB?:number; bits:number};
  shape?:CacheShape; cacheBytes:1|2|4;
};
const gib=2**30;
function integer(n: unknown, max:number): n is number {
  return typeof n==="number" && Number.isSafeInteger(n) && n>0 && n<=max;
}
function positive(n:number) { return Number.isFinite(n) && n>0 && n<=1048576; }
function validShape(s: CacheShape) {
  return integer(s.layers,512) && integer(s.heads,512) && integer(s.width,1024) && integer(s.maxTokens,16777216);
}

// Restrict automatic estimates to full-attention decoders. A hybrid or
// compressed cache cannot be sized by substituting a generic head count.
export function cacheShape(raw:string):CacheShape | null {
  if(raw.length>128*1024) return null;
  try {
    let count=0;
    const c=JSON.parse(raw,(_,v)=>{
      if(v && typeof v==="object" && !Array.isArray(v))count+=Object.keys(v).length;
      return v;
    });
    if (count!==countJsonMembers(raw,true) ||
      !["llama","qwen2","qwen2_moe","qwen3","qwen3_moe","mistral"].includes(c.model_type)
      || c.sliding_window!=null || c.use_sliding_window || c.kv_lora_rank!=null ||
      c.cross_attention_layers!=null || c.layer_types!=null || c.linear_num_key_heads!=null ||
      c.text_config!=null || c.attention_chunk_size!=null) return null;
    if (!integer(c.num_attention_heads,1024) || !integer(c.num_key_value_heads,512)
        || c.num_attention_heads%c.num_key_value_heads || !integer(c.hidden_size,1048576)) return null;
    const shape={layers:c.num_hidden_layers,heads:c.num_key_value_heads,
      width:c.head_dim ?? c.hidden_size/c.num_attention_heads,maxTokens:c.max_position_embeddings};
    return validShape(shape) ? shape : null;
  } catch { return null; }
}

export function modelBudget(input: ModelBudget) {
  const {weights,shape,capacity,reserve,parallel,context,cacheBytes}=input;
  if (!positive(capacity) || !positive(reserve) || reserve>=capacity ||
      !integer(context,16777216) || !integer(parallel,128) || ![1,2,4].includes(cacheBytes) ||
      (shape && !validShape(shape))) return null;
  if ("gib" in weights ? !positive(weights.gib) :
    !positive(weights.totalB) || !integer(weights.bits,32) ||
    (weights.activeB!==undefined && (!positive(weights.activeB) || weights.activeB>weights.totalB))) return null;
  const weightGiB="gib" in weights ? weights.gib : weights.totalB*1e9*weights.bits/8/gib;
  const perToken=shape ? 2*shape.layers*shape.heads*shape.width*cacheBytes/gib : null;
  const headroom=capacity-reserve-weightGiB;
  const cacheGiB=perToken==null?null:perToken*context*parallel;
  const remainder=cacheGiB==null?null:headroom-cacheGiB;
  const limit=shape && perToken ? Math.min(shape.maxTokens,Math.max(0,Math.floor(headroom/perToken/parallel))) : null;
  const state=headroom<=0 ? "weights" : shape && context>shape.maxTokens ? "context" :
    remainder==null?"missing":remainder<=0?"cache":"estimate";
  return {weightGiB,cacheGiB,remainder,limit,state,
    single:perToken===null ? null : perToken*context,
    sensitivity:perToken && shape ? [1,2,4,8].map(width=>({
      width,cache:perToken*context*width,remaining:headroom-perToken*context*width,
    })) : []} as const;
}
