import {validModelId} from "../features/runtime/user-managed-catalog";
import type {planLoad} from "./local-load-plan";

export const extendedFlags=["--instance-a","--instance-b","--alias-a","--alias-b",
  "--template","--temperature","--top-p","--max-tokens","--stop"];
export const standardSystem="Only return a JSON object. No explanation or markdown.";

export type InventoryTarget=ReturnType<typeof planLoad>&{
  instance?:string;
  alias?:string;
  settings?:ReturnType<typeof inventorySettings>;
};

// The CLI only accepts known prompt and stop presets. No private task text
// can become part of a model request or the command preview.
export function inventorySettings(opts:Map<string,string>){
  const preset=opts.get("--template")??"standard";
  const stop=opts.get("--stop");
  const temperature=opts.get("--temperature")??"0";
  const topP=opts.get("--top-p");
  const max=opts.get("--max-tokens")??"224";
  const decimal=/^\d(?:\.\d{1,4})?$/;
  if(!["standard","compact"].includes(preset) || (stop!==undefined&&!["line","paragraph"].includes(stop)) ||
    !decimal.test(temperature)||Number(temperature)>2||
    (topP!==undefined&&(!decimal.test(topP)||Number(topP)<=0||Number(topP)>1))||
    !/^[1-9]\d{0,3}$/.test(max)||Number(max)>1024)throw Error("Invalid generation setting");
  return {
    preset,
    system:preset==="compact"?"Reply with a single JSON object.":standardSystem,
    sampling:{temperature:Number(temperature),max_tokens:Number(max),
      ...(topP!==undefined?{top_p:Number(topP)}:{}),
      ...(stop?{stop:[stop==="line"?"\n":"\n\n"]}:{})},
  };
}

export function selection(opts:Map<string,string>,side:"a"|"b",service:InventoryTarget["service"]){
  const instance=opts.get("--instance-"+side),alias=opts.get("--alias-"+side);
  if((instance&&service!=="lm-studio")||(alias&&service!=="vllm"))throw Error("Invalid service option");
  for(const id of [instance,alias]){
    if(id!==undefined&&(!validModelId(id)||id.startsWith("-")||/^(?:INSTANCE|ALIAS)_[AB]$/.test(id)||
      /(?:-|:)cloud(?::latest)?$/i.test(id)))
      throw Error("Invalid selection");
  }
  return {instance,alias};
}
