import { interfaceText } from "@/components/layout/workspace-routes";
import { APP_LOCALES, type AppLocale } from "@/lib/i18n";
import { fieldLimit, inspectExtraction, questionKey, taskLimit, type Column, type TaskDraft } from "./extraction-draft";
import { checkInputSize, readLocalTaskFile, readTaskJson, TaskInputError, type Ui } from "./task-input";

export type DraftState = {scenario:string; tasks:TaskDraft[]; draft:TaskDraft|null; at:number|null};
export type DraftFile = {locale:AppLocale; state:DraftState};
export const hasContent = (state:DraftState) => Boolean(state.scenario || state.tasks.length || state.draft);
const format = "first-llm-studio/extraction-draft@1";

function exact(value:unknown, keys:string[]): value is Record<string,unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key=>Object.hasOwn(value,key));
}

function text(value:unknown, size:number, multiline=false): value is string {
  return typeof value === "string" && value.length <= size
    && !/[\uD800-\uDFFF\r]/u.test(value) && (multiline || !value.includes("\n"));
}

function column(value:unknown): value is Column {
  if (!exact(value,["key","type","value"]) || !text(value.key,64) || !text(value.value,256)) return false;
  return value.type === "string" || value.type === "number"
    || (value.type === "boolean" && ["","true","false"].includes(value.value));
}

function task(value:unknown): value is TaskDraft {
  return exact(value,["prompt","source","critical","exact","fields"]) && text(value.prompt,6000,true)
    && text(value.source,80) && typeof value.critical === "boolean" && typeof value.exact === "boolean"
    && Array.isArray(value.fields) && value.fields.length >= 1 && value.fields.length <= fieldLimit
    && value.fields.every(column);
}

function invalid(t:Ui):never {
  throw new TaskInputError(t("草稿内容不完整或格式有误。请重新导出。","This draft is incomplete or invalid. Export it again.","草稿內容不完整或格式有誤。請重新匯出。","초안이 불완전하거나 형식이 잘못되었습니다. 다시 내보내세요.","下書きに不足または形式の誤りがあります。再度書き出してください。"));
}

export function readDraftBackup(source:string, locale:AppLocale):DraftFile {
  const t=interfaceText(locale);
  checkInputSize(new TextEncoder().encode(source).length,t);
  const data=readTaskJson(source,t);
  if (!exact(data,["format","locale","scenario","tasks","draft","editing"]) || data.format!==format)
    throw new TaskInputError(t("请选择支持的字段抽取草稿文件。","Choose a supported extraction draft file.","請選擇支援的欄位擷取草稿檔。","지원하는 필드 추출 초안 파일을 선택하세요.","対応する項目抽出の下書きファイルを選んでください。"));
  const original=APP_LOCALES.find(l=>l===data.locale);
  const {scenario,tasks,draft,editing}=data;
  if (!original || !text(scenario,80) || !Array.isArray(tasks) || tasks.length>taskLimit ||
      !tasks.every(task) || !(draft===null || task(draft))) return invalid(t);
  const seen=new Set<string>();
  for (const [i,item] of tasks.entries()) {
    const key=questionKey(item.prompt);
    if (!inspectExtraction(item,locale).ok || seen.has(key))
      throw new TaskInputError("#"+(i+1)+" · "+t("已加入的题重复或无效。","Invalid or repeated saved task.","已加入的題重複或無效。","저장한 문제가 중복되거나 잘못되었습니다.","登録済みの課題が重複または無効です。"));
    seen.add(key);
  }
  // The file uses one-based decimal strings. Even a hand-edited fractional
  // number rounded by JSON.parse must never select the wrong original row.
  const at=editing===null?null:tasks.findIndex((_,i)=>String(i+1)===editing);
  if (at!==null && (at<0 || !draft) || (at===null && draft && tasks.length===taskLimit)) return invalid(t);
  const state={scenario,tasks,draft,at};
  if (!hasContent(state)) return invalid(t);
  return {locale:original,state};
}

export async function loadDraftBackup(file:File,locale:AppLocale) {
  const {text}=await readLocalTaskFile(file,locale);
  return readDraftBackup(text,locale);
}

export function serializeDraft({scenario,tasks,draft,at}:DraftState,locale:AppLocale) {
  // Include neither practice responses nor the editor's in-memory undo stack.
  const source=JSON.stringify({format,locale,scenario,tasks,draft,editing:at===null?null:String(at+1)});
  readDraftBackup(source,locale);
  return source;
}

function identical(a:TaskDraft,b:TaskDraft) {
  return a.prompt===b.prompt && a.source===b.source && a.critical===b.critical && a.exact===b.exact
    && a.fields.length===b.fields.length && a.fields.every((field,i)=>{
      const other=b.fields[i];
      return field.type===other.type && field.key===other.key && field.value===other.value;
    });
}

export function previewDraft(local:DraftState,incoming:DraftState) {
  const additions:TaskDraft[]=[];
  const matches:{file:number;local:number;same:boolean}[]=[];
  for (const [i,task] of incoming.tasks.entries()) {
    const index=local.tasks.findIndex(q=>questionKey(q.prompt)===questionKey(task.prompt));
    if (index<0) additions.push(task);
    else matches.push({file:i+1,local:index+1,same:identical(task,local.tasks[index])});
  }
  const total=local.tasks.length+additions.length;
  const blocked=local.draft || incoming.draft?"editing":
    !local.scenario.trim() || local.scenario.trim().normalize("NFC")!==incoming.scenario.trim().normalize("NFC")?"scenario":
    matches.some(m=>!m.same)?"conflict":total>taskLimit?"size":!additions.length?"unchanged":null;
  return {
    matches,total,blocked,added:additions.length,
    merged:blocked?null:{...local,tasks:[...local.tasks,...additions]},
    critical:incoming.tasks.filter(q=>q.critical).length,
    sources:new Set(incoming.tasks.map(q=>q.source.trim().normalize("NFC"))).size,
  } as const;
}
