import { z } from "zod";
import { readObject } from "@/features/benchmark/portable-service-parser";
import { validTrialName, validTrialQuant } from "@/features/benchmark/trial-profile";
import type { ConfigReview, InputPair, Message, StudyContext } from "./continuation-types";

export type ConfigSource = Pick<StudyContext, "sessionId"|"turnId"|"step">;
export const localWindow = 4096;
export const localReserve = 128;
const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const installed = z.strictObject({
  model:z.string().refine(validTrialName), version:z.string().regex(/^\d{1,5}\.\d{1,5}\.\d{1,5}$/),
  quantization:z.string().refine(validTrialQuant), fingerprint:digest
});
export type Installed = z.infer<typeof installed>;

const id = z.string().trim().min(1).max(256);
const count=z.int().positive().max(16_777_216);
const option=z.enum(["on","off","low","medium","high"]);
const role=z.enum(["system","user","assistant","tool","document"]);
const observed=z.strictObject({
  tokens:z.int().nonnegative().max(16_777_216),
  roles:z.array(role).max(1024), tools:digest,
  input:digest, dropped:z.array(z.int().min(1).max(1024)).max(1024)
});
const observedPair = z.tuple([observed,observed]);
const side=z.strictObject({
  model:id,window:count,reserve:count,
  preset:z.string().max(4096).optional(), builtin:z.string().max(4096).optional(),
  received:z.string().max(4096).optional(), source:id.optional(),
  thinking:z.strictObject({default:option.optional(),selected:option.optional(),actual:option.optional()}),
  output:z.strictObject({default:count.optional(),selected:count.optional(),actual:count.optional()}),
  history:z.enum(["resent","state","unknown"]), restored:z.tuple([digest,digest]).optional(),
  engine:id.optional(),parser:id.optional(),quantization:id.optional(),hardware:id.optional(),
  artifact:digest.optional(),template:id.optional(),controlTokens:id.optional(),observed:observedPair.optional(),
});
type Profile=z.infer<typeof side>;
export type ProfilePair=[Profile,Profile];
const record=z.strictObject({
  format:z.literal("studio.continuation.config.v1"), origin:z.literal("record"),
  sessionId:id,turnId:id,step:z.int().nonnegative(),sides:z.tuple([side,side])
});
export function readConfig(raw:string,source?:ConfigSource){
  if(!source || raw.length>262144 || /\uFFFD|[\uD800-\uDFFF]/u.test(raw)) throw Error("source");
  const data=record.parse(readObject(raw.replace(/^\uFEFF/,"")));
  if(data.sessionId!==source.sessionId || data.turnId!==source.turnId || data.step!==source.step)throw Error("source");
  return data.sides;
}

export const presets=["matched","bundle","missing","foreign","trim","roles"] as const;
export type Preset=(typeof presets)[number];
export function emptySide(model:string,window=localWindow,reserve=localReserve):Profile {
  return { model,window,reserve,history:"unknown",thinking:{},output:{} };
}
export function localSide(m:Installed):Profile{
  return {...emptySide(m.model),quantization:m.quantization,engine:"Ollama "+m.version,
    thinking:{selected:"off"},output:{selected:localReserve},history:"resent"};
}
export function estimate(input:Message[]){
  // Conservative preflight size proxy. It does not prove tokenizer length.
  return input.reduce((n,m)=>n+new TextEncoder().encode(m.content).length+16,64);
}
export function chatInput(input:Message[]){
  return input.length>0 && input.length<=128 && input.some(m=>m.role==="user") &&
    input.every((m,i)=>m.content.trim() && (m.role==="user"||m.role==="assistant" || (i===0 && m.role==="system"))) &&
    estimate(input)+localReserve<=localWindow;
}
async function hash(value:unknown){
  const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
}
export async function pairHashes(pair:InputPair) {
  const [a,b]=await Promise.all([pair.original,pair.variant].map(seq=>hash(seq.map(({role,content,group})=>[role,content,group??null]))));
  return [a,b] as const;
}

export async function configExample(pair:InputPair,candidate:"B"|"C",preset:Preset,source:ConfigSource){
  const hashes=await pairHashes(pair);
  const originalSystem=pair.original.filter(m=>m.role==="system").map(m=>m.content).join("\n");
  const make=(name:"A"|"B"|"C"):Profile=>{
    const observations=[pair.original,pair.variant].map((seq,i)=>({
      input:hashes[i],roles:seq.map(m=>m.role),tokens:estimate(seq),dropped:[] as number[],tools:"0".repeat(64)
    })) as Profile["observed"];
    return {model:name,window:4096,reserve:128,
      preset:originalSystem,builtin:"",received:originalSystem,source:source.sessionId,
      thinking:{default:"on",selected:"off",actual:"off"},output:{default:256,selected:128,actual:128},
      history:"resent",engine:"sample-1",parser:"p1",hardware:"H1",quantization:"Q4",
      template:"T"+name,controlTokens:"C"+name,artifact:name.toLowerCase().repeat(64),observed:observations};
  };
  const a=make("A"),b=make(candidate);
  switch(preset){
    case "bundle":b.parser="p2";b.quantization="Q8";b.thinking.actual="low";break;
    case "missing":b.history="state";delete b.thinking.actual;break;
    case "foreign":b.source="other-"+source.sessionId;break;
    case "trim":b.observed![1].dropped=[1];break;
    case "roles":b.observed![1].roles=b.observed![1].roles.map(r=>r==="user"?"document":r);break;
  }
  return [a,b] as ProfilePair;
}

const compared=["engine","parser","hardware","quantization","window","reserve"] as const;
export type Reason=typeof compared[number]|"model"|"input"|"source"|"system"|"role"|"tools"|"history"|"thinking"|"output"|"observed"|"artifact"|"template"|"pair";
export type Finding={key:Reason;level:"bundle"|"unknown"|"blocked"; side?:number; column?:number; positions?:number[]};
export type ConfigResult={review:ConfigReview;findings:Finding[];profiles:ProfilePair};

export async function reviewConfig(pair:InputPair|undefined,profiles:ProfilePair,source?:ConfigSource,local?:[Installed,Installed]):Promise<ConfigResult>{
  const findings:Finding[]=[];
  const columns = pair && [pair.original,pair.variant];
  const hashes=pair && await pairHashes(pair);
  if(!pair || pair.blocked || !pair.controlled)findings.push({key:"pair",level:"blocked"});
  else if(!pair.verified)findings.push({key:"pair",level:"unknown"});
  const [a,b]=profiles;
  if(!a.model.trim()||!b.model.trim()||a.model===b.model || (a.artifact && a.artifact===b.artifact)||
    (local && local[0].fingerprint===local[1].fingerprint)) findings.push({key:"model",level:"blocked"});
  for(const key of compared){
    if(a[key]===undefined||b[key]===undefined)findings.push({key,level:"unknown"});
    else if(a[key]!==b[key])findings.push({key,level:"bundle"});
  }
  for(const key of ["thinking","output","history"] as const){
    const left=key==="history"?a.history:a[key].actual;
    const right=key==="history"?b.history:b[key].actual;
    if(left!==undefined && right!==undefined && left!==right)findings.push({key,level:"bundle"});
  }
  for(const [i,s] of profiles.entries()){
    const add=(key:Reason,level:Finding["level"],column?:number,positions?:number[])=>findings.push({side:i,key,level,column,positions});
    if(!count.safeParse(s.window).success || !count.safeParse(s.reserve).success || s.reserve>=s.window)add("window","blocked");
    if(!s.artifact)add("artifact","unknown");
    if(!s.template)add("template","unknown");
    if(!s.thinking.actual)add("thinking","unknown");
    if(!s.output.actual)add("output","unknown");
    else if(s.output.actual!==s.reserve)add("output","bundle");
    if(!s.source || !source)add("source","unknown");
    else if(s.source!==source.sessionId)add("source","blocked");
    if(s.history==="unknown" || (s.history==="state" && !s.restored))add("history","unknown");
    if(s.received===undefined)add("system","unknown");
    if(!s.observed)add("observed","unknown");
    columns?.forEach((seq,column)=>{
      const obs=s.observed?.[column];
      if(s.history==="state" && s.restored && s.restored[column]!==hashes?.[column])add("history","blocked",column);
      if(s.received!==undefined && s.received!==seq.filter(m=>m.role==="system").map(m=>m.content).join("\n"))add("system","blocked",column);
      if(obs?.dropped.length)add("window","blocked",column,obs.dropped);
      if((obs?.tokens??estimate(seq))+Math.max(s.reserve,s.output.actual??0)>s.window)add("window","blocked",column);
      if(!obs)return;
      if(obs.input!==hashes?.[column])add("input","blocked",column);
      if(obs.roles.length!==seq.length || obs.roles.some((r,j)=>seq[j]?.role!==r))add("role","blocked",column);
      if(obs.tools!==s.observed?.[0].tools || obs.tools!==profiles[1-i].observed?.[column].tools && profiles[1-i].observed)add("tools","blocked",column);
    });
  }
  const level=["blocked","unknown","bundle"].find(v=>findings.some(f=>f.level===v)) as Finding["level"]|undefined;
  const sides=await Promise.all(profiles.map(async (s,i)=>({model:s.model,window:s.window,reserve:s.reserve,
    fingerprint:local?.[i].fingerprint??await hash(side.parse(s))}))) as ConfigReview["sides"];
  const runnable=!!(local && pair && level!=="blocked" && local.every((item,i)=>item.model===profiles[i].model &&
    profiles[i].reserve===localReserve && profiles[i].window===localWindow) &&
    chatInput(pair.original) && chatInput(pair.variant));
  return {profiles,findings,review:{sides,level:level??"model",runnable}};
}
