import { assessBatch, pairBatch, type BatchAnalysis, type BatchPair, type BatchSide } from "./personal-json-batch";
import { defaultPolicy, type CheckPreview, type JsonPolicy } from "./personal-json-check";

export type DualSide=BatchSide|"candidate";
export type DualInput={A:BatchPair[];B:BatchPair[]};
export const changes=["regression","recovery","persistent","passed","gap"] as const;
export const filters=["all",...changes,"changed"] as const;
type Change=typeof changes[number];
export type DualFilter=typeof filters[number];
type Reply=BatchAnalysis["rows"][number];

// Resolve IDs independently: a repeated ID in B doesn't erase the valid
// assessment in A. The immutable expected line is the join key in memory.
// Neither IDs nor raw values need to be retained by the review pane.
export function pairDual(expected:string,A:string,B:string):DualInput {
  return {A:pairBatch(expected,A),B:pairBatch(expected,B)};
}

function classify(a:Reply,b:Reply,key:"base"|"trial"):Change {
  const left=a.result?.[key],right=b.result?.[key];
  if(!left || !right || left==="pending" || right==="pending") return "gap";
  if(left==="pass") return right==="pass"?"passed":"regression";
  return right==="pass"?"recovery":"persistent";
}

export function compareDual(input:DualInput,rule:JsonPolicy=defaultPolicy) {
  const a=assessBatch(input.A,rule), b=assessBatch(input.B,rule);
  const left=a.rows.filter(r=>r.expected),right=b.rows.filter(r=>r.expected);
  if(!left.length || left.length!==right.length) throw Error("Inconsistent reference rows");
  const rows=left.map((A,i)=>{
    const B=right[i], expected=A.expected!;
    if(expected.line!==B.expected!.line) throw Error("Inconsistent reference lines");
    const base=classify(A,B,"base"),trial=classify(A,B,"trial");
    // A previously unpaired row may change on the one scorable side.
    // Keep it in gaps even when the rule-sensitivity filter surfaces it.
    const changed=[A,B].some(r=>r.result?.base!==r.result?.trial);
    return {expected,A,B,base,trial,changed};
  });
  function tally(key:"base"|"trial") {
    const counts={passed:0,persistent:0,regression:0,recovery:0,gap:0};
    for(const row of rows) counts[row[key]]++;
    return counts;
  }
  return {
    rows,base:tally("base"),trial:tally("trial"),changed:rows.filter(r=>r.changed).length,
    A:a.counts,B:b.counts,
    unpaired:{A:a.rows.filter(r=>!r.expected),B:b.rows.filter(r=>!r.expected)},
  };
}

export type DualReview=ReturnType<typeof compareDual>;
export function dualView(analysis:DualReview,filter:DualFilter) {
  if(filter==="all") return analysis.rows;
  return analysis.rows.filter(r=>filter==="changed" ? r.changed : r.trial===filter);
}

type Check=CheckPreview["rows"][number];
type Difference={index:number;path:string;A?:Check;B?:Check};

// An error on another field must remain visible even if both answers fail.
// Paths are local to the open review and never enter the portable counts.
export function differences(row:DualReview["rows"][number]) {
  const map=new Map<string,Difference>();
  for(const side of ["A","B"] as const) {
    for(const check of row[side].result?.rows??[]) {
      const path=(check.expected??check.observed)!.path;
      const item:Difference=map.get(path)??{index:map.size+1,path};
      item[side]=check;
      map.set(path,item);
    }
  }
  return [...map.values()].filter(item=>[item.A,item.B].some(c=>c && c.issue!=="match"));
}

// Export only aggregate counts over the full reference, regardless of
// the current filter, visible field names or row position.
export function dualSummary(review:DualReview) {
  function totals(key:"base"|"trial") {
    const {passed,persistent,regression,recovery,gap}=review[key];
    return {passed,persistent,regression,recovery,gap,
      A:key==="base"?review.A.baselinePassed:review.A.trialPassed,
      B:key==="base"?review.B.baselinePassed:review.B.trialPassed};
  }
  return {schema:"studio.dual-json-counts.v1",expected:review.rows.length,
    comparable:review.rows.length-review.trial.gap,
    changed:review.changed,base:totals("base"),trial:totals("trial")};
}

type Position={filter:DualFilter;index:number};
export type Trial=Position & {rule:JsonPolicy;origin?:Position};
export const initialTrial:Trial={rule:defaultPolicy,filter:"all",index:0};
export function reviseTrial(state:Trial,rule:JsonPolicy):Trial {
  return {rule,filter:state.filter,index:0,origin:state.origin??{filter:state.filter,index:state.index}};
}
export function restoreTrial(state:Trial):Trial {
  return {...(state.origin??state),rule:defaultPolicy};
}
