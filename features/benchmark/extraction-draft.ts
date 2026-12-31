import { interfaceText } from "@/components/layout/workspace-routes";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import type { PersonalJsonField, PersonalJsonRule } from "@/lib/agent/types";
import type { AppLocale } from "@/lib/i18n";
import { isPrivateReturnTask } from "./return-material";
import { checkTaskPrivacy } from "./task-input";
import { readPersonalImport } from "./upgrade-import";

export const taskLimit = 12;
export const fieldLimit = 8;
export type Column = { key: string; type: "string" | "number" | "boolean"; value: string };
export type TaskDraft = { prompt: string; source: string; critical: boolean; exact: boolean; fields: Column[] };
export const blankColumn = (): Column => ({ key: "", type: "string", value: "" });
export const newTask = (): TaskDraft => ({ prompt: "", source: "", critical: false, exact: true, fields: [blankColumn()] });

type Issue = "prompt" | "source" | "key" | "duplicate" | "value" | "integer" | "privacy" | "example" | "size";
type Problem = { ok:false; issue: Issue; control:string };
const problem = (issue:Issue, control:string): Problem => ({ok:false, issue, control});
const clean = (value:string) => value.trim().normalize("NFC");
const taskText = (text:string) => clean(text.replace(/\r\n?/g, "\n"));
// Only for duplicate detection. Don't remove joiners or change white space in a real request.
export const questionKey = (text:string) => taskText(text).replace(/\p{Default_Ignorable_Code_Point}/gu,"").replace(/\s+/gu," ").trim();

export function inspectExtraction(item:TaskDraft, locale:AppLocale) {
  const t=interfaceText(locale);
  const prompt=taskText(item.prompt), source=clean(item.source);
  if (!questionKey(prompt) || prompt.length>6000) return problem("prompt","prompt");
  if (!source || source.length>80) return problem("source","source");
  if (!isPrivateReturnTask({prompt,scenario:"",sourceGroupId:"extraction:"+source})) return problem("example","prompt");
  if (!item.fields.length || item.fields.length>fieldLimit) return problem("size","prompt");
  const fields: PersonalJsonField[]=[];
  const sensitive=(value:string) => {
    try {checkTaskPrivacy(value,t);return false;} catch {return true;}
  };
  if (sensitive(prompt)) return problem("privacy","prompt");
  if (sensitive(source)) return problem("privacy","source");
  for (const [i,field] of item.fields.entries()){
    const key=clean(field.key),{value,type}=field;
    if (!key || key.length>64 || /[\p{C}]/u.test(key)) return problem("key","key-"+i);
    if (fields.some(f=>f.key===key)) return problem("duplicate","key-"+i);
    if (sensitive(key)) return problem("privacy","key-"+i);
    if (sensitive(value)) return problem("privacy","value-"+i);
    if (!value.trim() || value.length>256) return problem("value","value-"+i);
    if (type==="number"){
      if (!/^(?:0|-?[1-9][0-9]*)$/.test(value) || !Number.isSafeInteger(Number(value)))
        return problem("integer","value-"+i);
      fields.push({key,type,equals:Number(value)});
    } else if(type==="boolean"){
      if(value!=="true" && value!=="false") return problem("value","value-"+i);
      fields.push({key,type,equals:value==="true"});
    } else fields.push({key,type,equals:value});
  }
  const rule:PersonalJsonRule={version:1,exactKeys:item.exact,fields};
  // Only include names and types in the model request. Neither the answer
  // key nor any attempted historical reply belongs in the prompt.
  const contract=fields.map(f=>JSON.stringify(f.key)+" ("+(f.type==="number"?"integer":f.type)+")").join(", ");
  const instruction=item.exact
    ? t("仅返回一个 JSON 对象，字段严格如下","Return only one JSON object with exactly these fields","僅回傳一個 JSON 物件，欄位嚴格如下","다음 필드만 있는 JSON 객체 하나만 반환하세요","次の項目だけを含む JSON オブジェクトを1つだけ返してください")
    : t("仅返回一个 JSON 对象，至少包含以下字段","Return only one JSON object including these fields","僅回傳一個 JSON 物件，至少包含以下欄位","다음 필드를 포함하는 JSON 객체 하나만 반환하세요","次の項目を含む JSON オブジェクトを1つだけ返してください");
  const answer=JSON.stringify(Object.fromEntries(fields.map(f=>[f.key,f.equals])));
  return {ok:true as const, prompt:prompt+"\n\n"+instruction+"\n"+contract, source, rule, answer};
}

export function tryExtraction(answer:string,rule:PersonalJsonRule) {
  const {passed,evaluation}=evaluatePersonalJson(answer, rule, "local-extraction-preview");
  const failures=evaluation?.checks?.filter(c=>c.status==="fail") ?? [];
  // Missing fields are more actionable than the aggregate key-set failure.
  const first=failures.find(f=>f.key) ?? failures[0];
  return {reason:passed?"pass":first?.kind??"manual",key:first?.key} as const;
}

export function extractionPack(scenario:string,items:TaskDraft[],locale:AppLocale) {
  const t=interfaceText(locale);
  const label=clean(scenario);
  if (!label || label.length>80 || !items.length || items.length>taskLimit) throw Error("Invalid task count or label");
  checkTaskPrivacy(label,t);
  const used=new Set<string>();
  const cases=items.map((item,i)=>{
    const parsed=inspectExtraction(item,locale);
    const id=questionKey(item.prompt);
    if(!parsed.ok || used.has(id)) throw Error("Invalid or repeated question");
    used.add(id);
    return {
      caseId:"extract-"+(i+1),scenario:label,source:parsed.source,sourceGroupId:"extraction:"+parsed.source,
      prompt:parsed.prompt,jsonRule:parsed.rule,critical:item.critical,stratum:label,
      previousRun:{holdout:false},localOnly:true,
    };
  });
  return readPersonalImport(JSON.stringify({label,cases}),"json",locale);
}
