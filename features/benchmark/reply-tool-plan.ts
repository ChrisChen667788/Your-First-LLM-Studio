import { readLocalDocument, type JsonProblem, type LocalNode, type SourceSpan } from "./personal-json-document";
import { compareDocuments, defaultPolicy, previewChecks, type FieldIssue } from "./personal-json-check";

export const callPlanLimit=32;
type PlanIssue=JsonProblem|"array"|"count"|"entry"|"name"|"optional"|"arguments";
type Expected={name:string;optional:boolean;args:LocalNode;source:SourceSpan};
type Input={name?:string;args?:LocalNode};
type Change={number:number;issue:FieldIssue;blocking:boolean;source:SourceSpan};
type PlanRow={
  expected?:number;actual?:number;source?:SourceSpan;optional:boolean;
  status:"matched"|"missing"|"skipped"|"extra"|"invalid"|"mismatch";
  reordered:boolean;differences:Change[];
};
export type PlanReview={issue:PlanIssue;source?:SourceSpan}|{
  issue?:never;rows:PlanRow[];expected:number;actual:number;matched:number;skipped:number;
  pass:boolean;finishBlocked:boolean;
};
function span(node:SourceSpan){return {start:node.start,end:node.end};}

function readPlan(text:string):{items:Expected[]}|Extract<PlanReview,{issue:PlanIssue}> {
  const doc=readLocalDocument(text);
  if(!doc.root)return {issue:doc.issue,source:doc.span};
  if(doc.root.kind!=="array")return {issue:"array",source:span(doc.root)};
  if(doc.root.children.size>callPlanLimit)return {issue:"count"};
  const items:Expected[]=[];
  for(const node of doc.root.children.values()){
    if(node.kind!=="object" || [...node.children.keys()].some(k=>!["name","arguments","optional"].includes(k)))
      return {issue:"entry",source:span(node)};
    const name=node.children.get("name"),args=node.children.get("arguments"),optional=node.children.get("optional");
    if(name?.kind!=="string" || !/^[a-zA-Z0-9._-]{1,128}$/.test(name.value))
      return {issue:"name",source:span(name??node)};
    if(args?.kind!=="object")return {issue:"arguments",source:span(args??node)};
    if(optional && optional.kind!=="boolean")return {issue:"optional",source:span(optional)};
    items.push({name:name.value,args,optional:optional?.value==="true",source:span(node)});
  }
  return {items};
}

// Consume only the response inspector's validated argument trees. Match the nth
// occurrence of each name with the nth expectation, never by best score.
export function reviewToolPlan(text:string,calls:Input[],finishBlocked:boolean):PlanReview {
  const plan=readPlan(text);
  if(!("items" in plan))return plan;
  const byName=new Map<string,number[]>();
  calls.forEach((item,i)=>{
    if(!item.name)return;
    const positions=byName.get(item.name)??[];
    positions.push(i);
    byName.set(item.name,positions);
  });
  const paired=new Set<number>();
  const rows:PlanRow[]=plan.items.map((item,i)=>{
    const index=byName.get(item.name)?.shift();
    const base={expected:i+1,optional:item.optional,source:item.source,reordered:false,differences:[]};
    if(index===undefined)return {...base,status:item.optional?"skipped":"missing"};
    paired.add(index);
    const args=calls[index].args;
    if(!args)return {...base,actual:index+1,status:"invalid"};
    const checks=previewChecks(compareDocuments(item.args,args),defaultPolicy,"complete");
    const differences=checks.rows.filter(row=>row.issue!=="match").map(row=>({
      number:row.id,issue:row.issue,blocking:!row.base,source:span(row.expected??item.args),
    }));
    return {...base,actual:index+1,status:checks.baseline?"mismatch":"matched",differences};
  });
  // Compare only the relative order of aligned calls. A skipped optional
  // call must not shift the order status of every subsequent call.
  rows.forEach((row,i)=>{
    const current=row.actual;
    if(current)row.reordered=rows.some((other,j)=>!!other.actual &&
      (j<i && other.actual>current || j>i && other.actual<current));
  });
  calls.forEach((_,i)=>{
    if(!paired.has(i))rows.push({actual:i+1,status:"extra",optional:false,reordered:false,differences:[]});
  });
  const matched=rows.filter(r=>r.status==="matched" && !r.reordered).length;
  const skipped=rows.filter(r=>r.status==="skipped").length;
  return {rows,expected:plan.items.length,actual:calls.length,matched,skipped,
    finishBlocked,pass:!finishBlocked && matched+skipped===rows.length};
}
