import { reviewToolPlan, type PlanReview } from "./reply-tool-plan";
import { compareDocuments, defaultPolicy, previewChecks, type FieldIssue } from "./personal-json-check";
import { readLocalDocument, personalJsonLimit, type LocalNode, type JsonProblem, type SourceSpan } from "./personal-json-document";

export const replyBytes=48*1024;
export type ReplyOptions={index?:number;expected?:string;required?:boolean;unwrap?:boolean;toolPlan?:string};
export type ReplyIssue=JsonProblem|"envelope"|"index"|"encoding"|"read";
export type ReplyFinish="stop"|"length"|"content_filter"|"tool_calls"|"missing"|"other";
export type ReplyFormat="json"|"fence"|"surrounded"|"multiple"|"invalid"|"empty"|"unsupported";
export type ToolProblem="shape"|"id"|"name"|"arguments"|"object"|JsonProblem;
export type ReplyTool={position:number;repeat:boolean;issue?:ToolProblem;source:SourceSpan};
export type ReplyFields={
  count:number;
  failed:number;
  differences:{number:number;issue:FieldIssue;blocking:boolean}[];
};
type Verdict="pass"|"fail"|"pending";
export type ReplyReview={
  index:number; finish:ReplyFinish; empty:boolean; reasoning:boolean; filtered:boolean; truncated:boolean;
  format:ReplyFormat; strict:Verdict; problem?:JsonProblem; fields:ReplyFields|null;
  prefix?:SourceSpan; suffix?:SourceSpan; preview?:JsonProblem|"json";
  toolPlan?:PlanReview;tools:ReplyTool[]; toolConflict:boolean; toolVerdict:Verdict|"optional";
};
export type ReplyInspection={indexes:number[];issue?:ReplyIssue;expectedIssue?:JsonProblem;selected?:ReplyReview};

export async function readReplyFile(file:Blob):Promise<{text:string;issue?:never}|{issue:ReplyIssue;text?:never}> {
  if(file.size>replyBytes)return {issue:"limit"};
  let bytes:ArrayBuffer;
  try { bytes=await file.arrayBuffer(); } catch { return {issue:"read"}; }
  try {
    const text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    return text.length>personalJsonLimit ? {issue:"limit"} : {text};
  } catch { return {issue:"encoding"}; }
}

function value(node?:LocalNode){return node?.kind==="string" ? node.value : undefined;}
function populated(node?:LocalNode) {
  if(!node || node.kind==="null")return false;
  if(node.kind==="string")return !!node.value.trim();
  if(node.kind==="array" || node.kind==="object")return node.children.size>0;
  return node.value!=="false";
}
function checkedTool(node:LocalNode,position:number,seen:Set<string>,ids:Map<string,number>,parameters:Map<number,LocalNode>):ReplyTool {
  const fn=node.children.get("function");
  const id=value(node.children.get("id"));
  const name=value(fn?.children.get("name"));
  const args=fn?.children.get("arguments");
  const repeat=!!name && seen.has(name);
  if(name)seen.add(name);
  const result=(item:LocalNode,issue?:ToolProblem)=>({position,repeat,issue,source:{start:item.start,end:item.end}});
  if(node.kind!=="object" || value(node.children.get("type"))!=="function" || fn?.kind!=="object")
    return result(node,"shape");
  if(!id?.trim() || ids.get(id)!==1)return result(node,"id");
  if(!name?.trim())return result(fn,"name");
  if(args?.kind!=="string")return result(fn,"arguments");
  const doc=readLocalDocument(args.value);
  if(doc.root?.kind==="object")parameters.set(position,doc.root);
  return result(args,doc.issue??(doc.root?.kind==="object"?undefined:"object"));
}
function checkTools(message:LocalNode,finish:ReplyFinish,required:boolean,blocked:boolean,plan?:string) {
  const data=message.children.get("tool_calls");
  const calls=data?.kind==="array"?[...data.children.values()]:[];
  const ids=new Map<string,number>(),names=new Set<string>();
  for(const call of calls){
    const id=value(call.children.get("id"));
    if(id)ids.set(id,(ids.get(id)??0)+1);
  }
  const parameters=new Map<number,LocalNode>();
  const tools=calls.map((node,i)=>checkedTool(node,i+1,names,ids,parameters));
  const invalid=!!data && data.kind!=="array" && data.kind!=="null";
  const toolConflict=invalid || populated(message.children.get("function_call")) ||
    ((finish==="tool_calls")!==(calls.length>0));
  const toolVerdict:ReplyReview["toolVerdict"]=toolConflict || tools.some(item=>item.issue) ? "fail" :
    blocked ? "pending" : calls.length ? "pass" : required ? "fail" : "optional";
  const summary={tools,toolConflict,toolVerdict};
  if(plan===undefined)return summary;
  const actual=calls.map((node,i)=>({
    name:value(node.children.get("function")?.children.get("name")),args:parameters.get(i+1),
  }));
  return {...summary,toolPlan:reviewToolPlan(plan,actual,toolVerdict==="fail" || toolVerdict==="pending")};
}

type BodyShape={format:ReplyFormat;problem?:JsonProblem;root?:LocalNode;prefix?:SourceSpan;suffix?:SourceSpan;inside?:string};
// Report locations only. A brace inside a quoted JSON string must not split
// a segment. No automatic extraction from prose or concatenated answers.
function segments(s:string) {
  const ranges:SourceSpan[]=[];
  const stack:string[]=[];
  let start=0,quoted=false;
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(quoted && c==="\\"){i++;continue;}
    if(c==='"'){quoted=!quoted;continue;}
    if(quoted)continue;
    if(c==="{" || c==="["){
      if(!stack.length)start=i;
      stack.push(c==="{"?"}":"]");
    }else if(c==="}" || c==="]"){
      if(stack.pop()!==c)return [];
      if(!stack.length)ranges.push({start,end:i+1});
    }
  }
  return stack.length || quoted ? [] : ranges;
}
function bodyShape(content?:LocalNode):BodyShape {
  if(!content || content.kind==="null")return {format:"empty"};
  if(content.kind!=="string")return {format:"unsupported"};
  const s=content.value;
  if(!s.trim())return {format:"empty"};
  const doc=readLocalDocument(s);
  if(doc.root)return {format:"json",root:doc.root};
  // Only an entire, unambiguous Markdown block is eligible for an opt-in trial.
  const fence=/^[ \t\r\n]*```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```[ \t\r\n]*$/i.exec(s);
  if(fence && !/^[ \t]*```/m.test(fence[1])){
    const ranges=segments(fence[1]);
    if(ranges.length>1)return {format:"multiple"};
    return {format:"fence",inside:fence[1]};
  }
  const ranges=segments(s);
  if(ranges.length>1)return {format:"multiple"};
  if(ranges.length===1){
    const {start,end}=ranges[0];
    const prefix=s.slice(0,start).trim()?{start:0,end:start}:undefined;
    const suffix=s.slice(end).trim()?{start:end,end:s.length}:undefined;
    if((prefix||suffix) && readLocalDocument(s.slice(start,end)).root)
      return {format:"surrounded",prefix,suffix};
  }
  return {format:"invalid",problem:doc.issue};
}
function fieldSummary(expected?:LocalNode,observed?:LocalNode):ReplyFields|null {
  if(!expected || !observed)return null;
  const data=previewChecks(compareDocuments(expected,observed),defaultPolicy,"complete");
  return {count:data.rows.length,failed:data.baseline,
    differences:data.rows.filter(r=>r.issue!=="match").map(r=>({number:r.id,issue:r.issue,blocking:!r.base}))};
}
function finishReason(reason?:LocalNode):ReplyFinish {
  if(!reason || reason.kind==="null" || value(reason)==="")return "missing";
  const code=value(reason);
  return code==="stop" || code==="length" || code==="content_filter" || code==="tool_calls" ? code : "other";
}
function review(index:number,choice:LocalNode,options:ReplyOptions,expected?:LocalNode):ReplyReview {
  const message=choice.children.get("message")!;
  const finish=finishReason(choice.children.get("finish_reason"));
  const reasoning=["reasoning_content","reasoning","thinking","reasoning_details"].some(k=>populated(message.children.get(k)));
  const marked=(key:string)=>[choice,message].some(row=>row.children.get(key)?.kind==="boolean" && row.children.get(key)?.value==="true");
  const filtered=finish==="content_filter" || marked("filtered") || populated(message.children.get("refusal"));
  const truncated=finish==="length" || marked("truncated") || marked("input_truncated");
  const blocked=filtered || truncated || finish==="missing" || finish==="other";
  const tools=checkTools(message,finish,!!options.required,blocked,options.toolPlan);
  const shape=bodyShape(message.children.get("content"));
  const trial=options.unwrap && shape.inside!==undefined ? readLocalDocument(shape.inside) : undefined;
  const strict:Verdict=blocked ? "pending" : shape.format!=="json" || finish!=="stop" || tools.toolConflict ? "fail" : "pass";
  return {index,finish,empty:shape.format==="empty",reasoning,filtered,truncated,
    format:shape.format,strict,problem:shape.problem,prefix:shape.prefix,suffix:shape.suffix,
    preview:trial && (trial.issue??"json"),fields:fieldSummary(expected,shape.root??trial?.root),...tools};
}

// A complete non-streaming assistant response only. Never return the envelope,
// free-form values, key names, tool IDs, arguments, reasoning or service errors.
export function inspectReply(raw:string,options:ReplyOptions={}):ReplyInspection {
  const reject=(issue:ReplyIssue):ReplyInspection=>({indexes:[],issue});
  const doc=readLocalDocument(raw.startsWith("\uFEFF")?raw.slice(1):raw);
  if(!doc.root)return reject(doc.issue);
  const top=doc.root.children,choices=top.get("choices");
  if(doc.root.kind!=="object" || (top.has("object") && value(top.get("object"))!=="chat.completion") ||
      ["messages","prompt","input","error","stream"].some(k=>top.has(k)) ||
      choices?.kind!=="array" || !choices.children.size)return reject("envelope");
  const byIndex=new Map<number,LocalNode>();
  for(const row of choices.children.values()){
    const message=row.children.get("message");
    if(row.kind!=="object" || row.children.has("delta") || message?.kind!=="object" ||
        value(message.children.get("role"))!=="assistant")return reject("envelope");
    const token=row.children.get("index");
    if(token?.kind!=="number" || !/^(0|[1-9]\d*)$/.test(token.token))return reject("index");
    const n=Number(token.token);
    if(!Number.isSafeInteger(n) || byIndex.has(n))return reject("index");
    byIndex.set(n,row);
  }
  const indexes=[...byIndex.keys()];
  const index=options.index??(indexes.length===1?indexes[0]:undefined);
  if(index===undefined)return {indexes};
  const row=byIndex.get(index);
  if(!row)return {indexes,issue:"index"};
  const expected=options.expected?.length?readLocalDocument(options.expected):undefined;
  if(expected?.issue)return {indexes,expectedIssue:expected.issue};
  return {indexes,selected:review(index,row,options,expected?.root)};
}
