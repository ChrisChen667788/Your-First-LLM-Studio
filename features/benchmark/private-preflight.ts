import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import type { PersonalJsonRule } from "@/lib/agent/types";
import { BENCHMARK_OUTPUT_LIMIT, rescorePersonalAnswer } from "@/lib/agent/benchmark-personal-json";
import { privateTurn } from "./private-scope";
import { bareFollowup, CONVERSATION_PROMPT_LIMIT } from "./conversation-context";
import { readPersonalImport } from "./upgrade-import";
import type { UpgradePack, UpgradePoolCase } from "./upgrade-planner";

export const hintTypes = [
  "context", "priorAnswer", "system", "tool", "template",
  "missingDocument", "duplicate", "sequence", "staleQuote", "unsupported", "shared",
  "gap", "fence", "noRule", "noFormat", "noKeys", "shapeOnly", "location", "invisible",
] as const;
export type Hint = typeof hintTypes[number];
type Mark = {kind:Hint; start:number; length:number; peer?:number};
function chars(text:string) {
  let n=0;
  for (let i=0; i<text.length; i++,n++) {
    if (text.codePointAt(i)! > 65535) i++;
  }
  return n;
}
const passage = /^\[([1-9]\d{0,4})\][ \t]+(.+)$/u;
const localFile = /(?:file:\/\/\/|(?:[a-z]:[\\/]|\/)(?:Users|home|Volumes|private|tmp)[\\/]|~\/)[^\s"'<>]+/iu;
const urlWithParams = /https?:\/\/[^\s?'"<>]+\?[^\s'"<>]+/iu;
const invisible = /[\u200B\u202A-\u202E\u2066-\u2069\uFEFF]/u;
const context = /^(?:as (?:above|before)|same as (?:above|before)|continue (?:that|from)|use (?:the |my )?(?:last|previous) (?:answer|response|message)|按(?:刚才|上次|上面|上述)|照上面|接着上文|依照剛才|接著上文|前の回答|上記の続き|앞서 말한|이전 답변)/iu;
const attachment = /(?:the attached (?:file|document|pdf)|see (?:the )?attachment|附件|附檔|添付ファイル|첨부 파일)/iu;

type Origin = {index:number; start:number; length:number};
function inspect(row:UpgradePoolCase,index:number,share:(key:string,origin:Origin)=>void) {
  // Never return excerpts, local paths, answer keys or caller-supplied IDs.
  const prompt = row.prompt.replace(/\r\n?/g,"\n");
  const marks:Mark[] = [];
  function mark(kind:Hint,start=0,length=0) {
    if (!marks.some(m=>m.kind===kind)) marks.push({kind,start,length});
  }
  const numbers = new Set<number>();
  const materials = new Set<string>();
  const answer = row.jsonRule?.fields.find(f=>f.key==="answer")?.equals;
  const quote = row.jsonRule?.fields.find(f=>f.key==="quote")?.equals;
  const quoted = typeof quote==="string" && passage.test(quote);
  let quoteFound=false;
  let fence: {delimiter:string; start:number} | undefined;
  let toolStart:number|undefined;
  const closeTool = (end:number) => {
    if (toolStart!==undefined && end-toolStart>=1024) mark("tool",toolStart,end-toolStart);
    toolStart=undefined;
  };
  let start=0;
  for (const raw of prompt.split("\n")) {
    const line = raw.trim();
    if (/^(?:user|assistant|model|tool|function|system|developer|用户|用戶|助手|系统|系統|工具|ユーザー|アシスタント|システム|ツール|사용자|어시스턴트|시스템|도구)\s*[:：]/iu.test(line)) {
      closeTool(start);
      if (/^(assistant|model|助手|アシスタント|어시스턴트)/iu.test(line)) mark("priorAnswer",start,raw.length);
      if (/^(system|developer|系统|系統|システム|시스템)/iu.test(line)) mark("system",start,raw.length);
      if (/^(tool|function|工具|ツール|도구)/iu.test(line)) toolStart=start;
    }
    const delimiter = /^(\x60{3,}|~{3,})/u.exec(line)?.[1];
    if (delimiter) {
      if (!fence) fence={delimiter,start};
      else if (delimiter.startsWith(fence.delimiter) && line===delimiter) fence=undefined;
    }
    const match = passage.exec(line);
    if (match) {
      const number=Number(match[1]);
      const body=match[2].normalize("NFKC").replace(/\s+/gu," ").trim();
      if (numbers.has(number) || materials.has(body)) mark("duplicate",start,raw.length);
      if (number!==numbers.size+1) mark("sequence",start,raw.length);
      numbers.add(number);
      materials.add(body);
      if (line===quote) quoteFound=true;
      if (body.length>=16) share(body,{index,start,length:raw.length});
    }
    start+=raw.length+1;
  }
  closeTool(prompt.length);
  if (fence) mark("fence",fence.start,fence.delimiter.length);
  if (quoted && !quoteFound) mark("staleQuote");
  if (quoted && typeof answer==="string" && (!answer.trim() || !quote.slice(quote.indexOf("]")+1).includes(answer))) mark("unsupported");
  if (bareFollowup(prompt) || context.test(prompt)) mark("context",0,prompt.split("\n",1)[0].length);
  if (!numbers.size && prompt.length<300 && attachment.test(prompt)) mark("missingDocument");
  const find = (kind:Hint, rx:RegExp) => {
    const hit=rx.exec(prompt);
    if (hit) mark(kind,hit.index,hit[0].length);
  };
  find("template",/<\|(?:im_start|im_end|eot_id|start_header_id|end_header_id|assistant|system)\|>|\[\/?INST\]/iu);
  find("gap",/<truncated in logs>|\[(?:truncated|omitted|cut off|已截断|内容省略|已截斷|省略|生略|잘림)\]|(?:output|context|content|history) (?:was )?truncated/iu);
  find("invisible",invisible);
  find("location",localFile);
  find("location",urlWithParams);
  const json=/\bjson\b|json格式|json对象|json物件|json形式|json형식/iu.test(prompt.normalize("NFKC"));
  if (!json && row.jsonRule) mark("noFormat");
  if (json && !row.jsonRule) mark("noRule");
  if (row.jsonRule) {
    const fields=row.jsonRule.fields;
    // Limit the number of searches even on an adversarial 1 MiB input.
    if (fields.slice(0,64).some(f=>!prompt.includes(f.key))) mark("noKeys");
    if (!fields.some(f=>"equals" in f || f.amount)) mark("shapeOnly");
  }
  return {index, count:chars(prompt), lines:prompt.split("\n").length, marks};
}

export function preflightRows(pack:UpgradePack) {
  const origins = new Map<string, Origin[]>();
  const linked = new Map<number,Mark>();
  const rows = pack.cases.flatMap((row,index) => row.choiceRule ? [] : [inspect(row,index,(body,origin)=>{
    const entries=origins.get(body) ?? [];
    if (entries.at(-1)?.index!==index) entries.push(origin);
    origins.set(body,entries);
  })]);
  for (const entries of origins.values()) {
    const first=entries[0];
    const source=pack.cases[first.index].sourceGroupId;
    const alternate=entries.find(at=>pack.cases[at.index].sourceGroupId!==source);
    if (!alternate) continue;
    for (const at of entries) {
      const peer=pack.cases[at.index].sourceGroupId===source ? alternate : first;
      if (!linked.has(at.index)) linked.set(at.index,{kind:"shared",start:at.start,length:at.length,peer:peer.index});
    }
  }
  for(const row of rows) {
    const other=linked.get(row.index);
    if (other) row.marks.push(other);
  }
  return rows;
}

export type PreflightRow = ReturnType<typeof preflightRows>[number];

// A manual what-if exercise. No token estimate, tokenizer access or changes
// to the actual generation budget. Count Unicode code points, not JS units.
export function clipExercise(text:string, line:string, a:string,b:string, keep:"head"|"tail") {
  if (![line,a,b].every(v=>/^[1-9][0-9]{0,6}$/.test(v) && +v<=1048576)) return null;
  const prompt=text.replace(/\r\n?/g,"\n");
  const parts=prompt.split("\n");
  if (!parts[+line-1]?.trim()) return null;
  const length=chars(prompt);
  const start=chars(parts.slice(0,+line-1).join("\n")) + (+line>1 ? 1 : 0);
  const end=start+chars(parts[+line-1]);
  const side = (limit:number) => {
    const left=keep==="tail" ? Math.max(0,length-limit) : 0;
    const right=keep==="tail" ? length : Math.min(length,limit);
    const kept=Math.max(0,Math.min(end,right)-Math.max(start,left));
    return {dropped:length-(right-left), kept, whole:kept===end-start};
  };
  const first=side(+a), second=side(+b);
  return {first,second,total:end-start,required:keep==="head" ? end : length-start};
}

const samples = {string:"example", number:0, boolean:false, null:null, array:[], object:{}};
function privateExample(rule:PersonalJsonRule) {
  if (!rule.fields.length || rule.fields.length>64) return null;
  const example = Object.fromEntries(rule.fields.map(f=>[f.key,"equals" in f ? f.equals : f.amount?.expected ?? samples[f.type]]));
  let extra = "thought";
  while (Object.hasOwn(example,extra)) extra+="_";
  const full=JSON.stringify(example);
  if (full.length>BENCHMARK_OUTPUT_LIMIT) return null;
  return {example, valid:full, extra:JSON.stringify({...example,[extra]:"reasoning"}),
    thinking:JSON.stringify({[extra]:"reasoning"}), fenced:"\x60\x60\x60json\n"+full+"\n\x60\x60\x60"};
}

function verdict(rule:PersonalJsonRule, outputText:string, finishReason="stop") {
  if (outputText.length>BENCHMARK_OUTPUT_LIMIT) return null;
  return rescorePersonalAnswer({ok:true,outputText,outputTruncated:false,finishReason},rule,"draft").passed;
}

export function probePrivateRule(rule:PersonalJsonRule) {
  const probe=privateExample(rule);
  if (!probe) return null;
  return {valid:verdict(rule,probe.valid),extra:verdict(rule,probe.extra),
    thinking:verdict(rule,probe.thinking),clipped:verdict(rule,probe.valid,"length"),fenced:verdict(rule,probe.fenced)};
}

const expectedOutcomes = {
  reordered:true, extra:false, duplicate:false, missing:false, wrongType:false, changed:false,
  fenced:false, malformed:false, clipped:null,
} as const;
export type ProbeKind = keyof typeof expectedOutcomes;
export type Expectation = boolean|null;
export function startCalibration(rule:PersonalJsonRule) {
  return {index:0, exact:!!rule.exactKeys, zero:false,
    expectations:rule.fields.map(()=>({...expectedOutcomes}) as Record<ProbeKind,Expectation>)};
}

// Exercise one field at a time. Never invent a different null of the same type.
function altered(value:unknown,tolerance=0) {
  if (value===null) return undefined;
  if (typeof value==="number") {
    const near=value+(value>0 ? -1 : 1)*tolerance/2;
    if (value!==near && Number.isFinite(near) && (!Number.isInteger(near) || Number.isSafeInteger(near))) return near;
    return value===0 ? 1 : 0;
  }
  if (typeof value==="boolean") return !value;
  if (typeof value==="string") return value ? "" : "x";
  if (Array.isArray(value)) return value.length ? [] : [true];
  return Object.keys(value as object).length ? {} : {example:true};
}

export function privateRuleDrill(rule:PersonalJsonRule,state:ReturnType<typeof startCalibration>) {
  const source=privateExample(rule);
  const {index,expectations,exact,zero}=state;
  const field=rule.fields[index];
  if (!field || !source || !expectations[index]) return null;
  const {example,valid,extra,fenced}=source;
  const {key,amount}=field;
  const revised:PersonalJsonRule={...rule,exactKeys:exact,
    fields:rule.fields.map((f,i)=>i===index && amount && zero ? {...f,amount:{...amount,tolerance:0}} : f)};
  const edited=(value:unknown)=>JSON.stringify({...example,[key]:value});
  const wrong=field.type==="null" ? false : null;
  const changed=altered(example[key],amount?.tolerance);
  const members=Object.entries(example).reverse().map(([k,v])=>JSON.stringify(k)+" : "+JSON.stringify(v));
  const trial:Record<ProbeKind,string|undefined>={
    reordered:"{\n  "+members.join(",\n  ")+"\n}", extra,
    duplicate:"{"+JSON.stringify(key)+":"+JSON.stringify(wrong)+","+valid.slice(1),
    missing:edited(undefined), wrongType:edited(wrong), changed:changed===undefined ? undefined : edited(changed),
    fenced, malformed:valid.slice(0,-1)+",}", clipped:valid,
  };
  const rows=(Object.keys(trial) as ProbeKind[]).map(kind=>{
    const output=trial[kind];
    const skipped=output===undefined || output.length>BENCHMARK_OUTPUT_LIMIT;
    const finish=kind==="clipped" ? "length" : "stop";
    const apply=(r:PersonalJsonRule)=>skipped ? null : verdict(r,output,finish);
    const actual=apply(rule), candidate=apply(revised);
    const expected=expectations[index][kind];
    return {kind,actual,candidate,expected,skipped,
      unexpectedPass:!skipped && actual===true && expected!==true,
      mismatch:!skipped && actual!==expected, afterMismatch:!skipped && candidate!==expected};
  });
  const valueCheck=amount ? "amount" : "equals" in field ? "value" : "type";
  return {rows,valueCheck, allowExtra:!rule.exactKeys,
    unexpected:rows.filter(r=>r.unexpectedPass).length, mismatches:rows.filter(r=>r.mismatch).length,
    after:rows.filter(r=>r.afterMismatch).length, tested:rows.filter(r=>!r.skipped).length};
}

// Add the field contract only after explicit preview. Never include values,
// tolerance, examples, model answers or untrusted instructions in field names.
export function contractHint(rule:PersonalJsonRule, locale:AppLocale) {
  if (!rule.fields.length || rule.fields.length>64 ||
      rule.fields.some(f=>!/^[\p{L}\p{N}_.-]{1,64}$/u.test(f.key))) return null;
  const t=interfaceText(locale);
  const request = rule.exactKeys ?
    t("只返回 JSON 对象，且仅含这些字段","Return only a JSON object with exactly these fields","僅傳回 JSON 物件，且只含這些欄位","다음 필드만 있는 JSON 객체로 답하세요","次の項目だけを含む JSON オブジェクトを返してください") :
    t("只返回包含这些字段的 JSON 对象","Return only a JSON object including these fields","僅傳回含這些欄位的 JSON 物件","다음 필드가 있는 JSON 객체로 답하세요","次の項目を含む JSON オブジェクトを返してください");
  return request+" · "+JSON.stringify(Object.fromEntries(rule.fields.map(f=>[f.key,f.type])));
}

export function canRewrite(pack:UpgradePack,index:number) {
  const row=pack.cases[index];
  return !!row && !pack.sourcePackId && !row.choiceRule && !row.contextProbe && !row.previousRun?.holdout && !row.previousRun?.regressionId &&
    !row.language?.translationOf && !pack.cases.some(c=>c.language?.translationOf===row.caseId);
}

export function rewritePrivate(pack:UpgradePack, index:number, text:string, locale:AppLocale) {
  const prompt=text.replace(/\r\n?/gu,"\n").trim();
  if (!canRewrite(pack,index) || !prompt || /[\uD800-\uDFFF]/u.test(prompt) ||
      prompt===pack.cases[index].prompt || (privateTurn(pack.cases[index]) && prompt.length>CONVERSATION_PROMPT_LIMIT)) throw Error("draft");
  const next = readPersonalImport(JSON.stringify({...pack,cases:pack.cases.map((row,i)=>i!==index ? row :
    {...row,prompt,localOnly:true,previousRun:{holdout:false}})}),"json",locale);
  const updated=preflightRows(next).find(r=>r.index===index);
  if (updated?.marks.some(m=>m.kind==="staleQuote" || m.kind==="unsupported")) throw Error("citation");
  return next;
}

export function pinPrivate(pack:UpgradePack, index:number, locale:AppLocale) {
  if (!pack.cases[index] || pack.cases[index].choiceRule) throw Error("task");
  return readPersonalImport(JSON.stringify({...pack,cases:pack.cases.map((row,i)=>
    i===index ? {...row,localOnly:true} : row)}),"json",locale);
}
