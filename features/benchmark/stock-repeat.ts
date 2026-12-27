import {
  inventoryBytes,openStock,sides,stockSheets,stockTasks,
  type StockReport,type StockRow,type StockSide,
} from "./inventory";
import { assessBatch,pairBatch } from "./personal-json-batch";

export type StockMismatch="same"|"identity"|"serviceA"|"serviceB"|"mode"|"timeout"|"budget";
export type StockReadIssue=StockMismatch|"size"|"format";
export const runChanges=["passed","persistent","regression","recovery","gap"] as const;
export const repeatFilters=["all","attention","reversed",...runChanges] as const;
export type RepeatFilter=typeof repeatFilters[number];
type Outcome=Exclude<StockRow["status"],"complete">|"missing"|"pass"|"fail";
type Pair={A:Outcome;B:Outcome};
type Change=typeof runChanges[number];

function gradeRun(report:StockReport) {
  const sheets=stockSheets(report);
  function side(key:StockSide):Outcome[] {
    // If a run stopped before the other arm started, the completed arm
    // still has useful evidence. Never synthesize a reply for the other arm.
    const grades=sheets.review?sheets.review.rows.map(r=>r[key].result?.base):
      sheets[key]?assessBatch(pairBatch(sheets.expected,sheets[key])).rows.map(r=>r.result?.base):[];
    return stockTasks.map((_,i)=>{
      const row=report[key].rows[i];
      if(!row)return "missing";
      if(row.status!=="complete")return row.status;
      const result=grades[i];
      return result==="pass"||result==="fail"?result:"format";
    });
  }
  return {A:side("A"),B:side("B")};
}

function graded(outcome:Outcome){return outcome==="pass"||outcome==="fail";}
function change(first:Outcome,second:Outcome):Change {
  if(!graded(first)||!graded(second))return "gap";
  if(first==="pass")return second==="pass"?"passed":"regression";
  return second==="pass"?"recovery":"persistent";
}
function advantage({A,B}:Pair):StockSide|"tie"|"gap" {
  if(!graded(A)||!graded(B))return "gap";
  if(A===B)return "tie";
  return A==="pass"?"A":"B";
}

function timing(first:StockRow[],second:StockRow[]) {
  const common=Math.min(first.length,second.length);
  function measure(rows:StockRow[]){
    const sum=(n:number)=>n?rows.slice(0,n).reduce((s,r)=>s+r.ms,0):null;
    return {count:rows.length,totalMs:sum(rows.length),firstMs:rows[0]?.ms??null,commonMs:sum(common)};
  }
  const old=measure(first),next=measure(second);
  const delta=(a:number|null,b:number|null)=>a===null||b===null?null:b-a;
  return {old,next,common,firstDelta:delta(old.firstMs,next.firstMs),commonDelta:delta(old.commonMs,next.commonMs)};
}

function analysis(first:StockReport,second:StockReport) {
  const before=gradeRun(first),after=gradeRun(second);
  const rows=stockTasks.map((_,i)=>{
    const left=advantage({A:before.A[i],B:before.B[i]}),right=advantage({A:after.A[i],B:after.B[i]});
    const reversed=(left==="A"&&right==="B")||(left==="B"&&right==="A");
    const comparable=left!=="gap"&&right!=="gap";
    function transitions(k:StockSide){
      return {before:before[k][i],after:after[k][i],change:change(before[k][i],after[k][i])};
    }
    return {slot:i+1,A:transitions("A"),B:transitions("B"),left,right,reversed,comparable};
  });
  function stats(key:StockSide) {
    const counts={passed:0,persistent:0,regression:0,recovery:0,gap:0};
    for(const row of rows)counts[row[key].change]++;
    return {service:first[key].service,counts,time:timing(first[key].rows,second[key].rows)};
  }
  return {
    rows,A:stats("A"),B:stats("B"),reversed:rows.filter(r=>r.reversed).length,
    comparable:rows.filter(r=>r.comparable).length,order:[first.order,second.order],
    stops:[first.stop,second.stop],mode:first.mode,timeoutMs:first.timeoutMs,budgetMs:first.budgetMs,
  };
}
export type RepeatReview=ReturnType<typeof analysis>;
export type RepeatRead={issues:StockReadIssue[];review?:never}|{review:RepeatReview;issues?:never};

export function compareStockRuns(first:StockReport,second:StockReport):RepeatRead {
  // openStock returns normalized schema objects. Reformatting or moving a
  // report does not turn it into a second independent observation.
  const issues:StockMismatch[]=[];
  if(JSON.stringify(first)===JSON.stringify(second))issues.push("same");
  if(first.stop==="identity"||second.stop==="identity")issues.push("identity");
  for(const key of sides)if(first[key].service!==second[key].service)issues.push(key==="A"?"serviceA":"serviceB");
  if(first.mode!==second.mode)issues.push("mode");
  if(first.timeoutMs!==second.timeoutMs)issues.push("timeout");
  if(first.budgetMs!==second.budgetMs)issues.push("budget");
  if(issues.length)return {issues};
  return {review:analysis(first,second)};
}

export function repeatView(review:RepeatReview,filter:RepeatFilter) {
  return review.rows.filter(row=>{
    if(filter==="all")return true;
    if(filter==="reversed")return row.reversed;
    if(filter==="attention")return row.A.change!=="passed"||row.B.change!=="passed";
    return row.A.change===filter||row.B.change===filter;
  });
}

export async function readStockRepeat(current:StockReport,file:Blob):Promise<RepeatRead> {
  if(!file.size||file.size>inventoryBytes)return {issues:["size"]};
  try {return compareStockRuns(current,await openStock(file));}
  catch {return {issues:["format"]};}
}
