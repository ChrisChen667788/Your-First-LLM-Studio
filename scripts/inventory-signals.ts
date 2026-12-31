import {readLocalDocument,type LocalDocument,type LocalNode} from "../features/benchmark/personal-json-document";

// Check the original spelling before conversion. JSON.parse alone can round
// fractional counters to integers or turn tiny nonzero numbers into zero.
function count(node:LocalNode|undefined) {
  if(node?.kind!=="number" || !/^\d+$/.test(node.token))return null;
  const n=Number(node.token);
  return Number.isSafeInteger(n)?n:null;
}

function inputTruncation(root:LocalNode) {
  const top=root.children,choices=top.get("choices");
  const choice=choices?.kind==="array"?choices.children.get("0"):undefined;
  const metadata=[root,top.get("details"),top.get("measurement"),choice,choice?.children.get("message")];
  let observed:boolean|null=null;
  for(const row of metadata){
    const flag=row?.children.get("input_truncated");
    if(!flag || flag.kind==="null")continue;
    if(flag.kind!=="boolean")return null;
    const value=flag.value==="true";
    if(observed!==null && observed!==value)return null;
    observed=value;
  }
  return observed;
}

// Non-streaming inventory replies only. Reuse the protocol's token tree, and
// never descend into generated content or return any part of the raw response.
export function inventorySignals(text:string,doc:LocalDocument=readLocalDocument(text)) {
  const {root}=doc;
  if(root?.kind!=="object")
    return {promptTokens:null,cachedTokens:null,cacheInvalid:true,inputTruncated:null};
  const usage=root.children.get("usage")?.children;
  const prompt=usage?.get("prompt_tokens"),promptTokens=count(prompt);
  const details=usage?.get("prompt_tokens_details");
  const cached=details?.children.get("cached_tokens"),cachedTokens=count(cached);
  // A provider-specific counter can contradict the standard one, but cannot
  // establish a cache observation by itself.
  const alias=usage?.get("prompt_cache_hit_tokens");
  const cacheInvalid=(!!details && details.kind!=="object" && details.kind!=="null") ||
    (!!cached && (cachedTokens===null || (!!prompt && promptTokens===null) ||
      (promptTokens!==null && cachedTokens>promptTokens) || (!!alias && count(alias)!==cachedTokens)));
  return {promptTokens,cachedTokens:cacheInvalid?null:cachedTokens,cacheInvalid,
    inputTruncated:inputTruncation(root)};
}
