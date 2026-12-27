import type { LocalNode, SourceSpan } from "./personal-json-document";

export type Completion = "complete" | "unknown" | "partial";
export type FieldIssue = "match" | "missing" | "extra" | "short" | "long" | "null" | "type" | "value" |
  "keys" | "notation" | "permutation" | "whitespace";
type Location = SourceSpan & {path:string};
export type FieldCheck = { id:number; issue:FieldIssue; expected?:Location; observed?:Location };
export const switches = ["extras","arrays","trim","notation","keys"] as const;
export type JsonPolicy = Record<typeof switches[number],boolean> & { optional:number[] };
export const defaultPolicy:JsonPolicy = { extras:false, arrays:false, trim:false, notation:false, keys:false, optional:[] };

// Use structural signatures only for identifying permutations. A tuple of typed
// values avoids delimiter collisions. Nested values are never re-serialized as
// quoted JSON strings. Order inside nested arrays remains significant.
function identity(n:LocalNode):unknown {
  if (n.kind==="object") return ["object",[...n.children.keys()].sort().map(k=>[k,identity(n.children.get(k)!)])];
  if (n.kind==="array") return ["array",Array.from(n.children.values(),identity)];
  return [n.kind,n.value];
}
function permutation(a:LocalNode,b:LocalNode) {
  if (a.children.size!==b.children.size || a.children.size<2) return;
  const groups=new Map<string,LocalNode[]>();
  for (const item of b.children.values()) {
    const key=JSON.stringify(identity(item));
    const group=groups.get(key);
    if (group) group.push(item);
    else groups.set(key,[item]);
  }
  const items:LocalNode[]=[];
  let moved=false;
  for (const [key,item] of a.children) {
    const other=groups.get(JSON.stringify(identity(item)))?.shift();
    if (!other) return;
    if (b.children.get(key)!==other) moved=true;
    items.push(other);
  }
  return moved ? items : undefined;
}

function location(n?:LocalNode) {
  return n && {path:n.path,start:n.start,end:n.end};
}

export function compareDocuments(expected:LocalNode,observed:LocalNode) {
  const checks:FieldCheck[]=[];
  function add(issue:FieldIssue,a?:LocalNode,b?:LocalNode) {
    checks.push({id:checks.length+1,issue,expected:location(a),observed:location(b)});
  }
  function compare(a:LocalNode,b:LocalNode) {
    if (a.kind!==b.kind) return add(a.kind==="null" || b.kind==="null" ? "null" : "type",a,b);
    if (a.kind==="object" || a.kind==="array") {
      const object=a.kind==="object";
      if (!a.children.size && !b.children.size) return add("match",a,b);
      if (object) {
        const shared=[...b.children.keys()].filter(key=>a.children.has(key));
        if ([...a.children.keys()].filter(key=>b.children.has(key)).some((key,i)=>shared[i]!==key))
          add("keys",a,b);
      }
      const moved=object ? undefined : permutation(a,b);
      if (moved) add("permutation",a,b);
      for (const [key,item] of a.children) {
        const other=moved ? moved[Number(key)] : b.children.get(key);
        if (other) compare(item,other);
        else add(object?"missing":"short",item);
      }
      for (const [key,item] of b.children) {
        if (!a.children.has(key)) add(object?"extra":"long",undefined,item);
      }
      return;
    }
    if (a.value===b.value) return add(a.kind==="number" && a.token!==b.token ? "notation" : "match",a,b);
    add(a.kind==="string" && a.value.trim()===b.value.trim() ? "whitespace" : "value",a,b);
  }
  compare(expected,observed);
  return checks;
}

function accepted(row:FieldCheck,rule:JsonPolicy) {
  switch (row.issue) {
    case "match": return true;
    case "notation": return !rule.notation;
    case "keys": return !rule.keys;
    case "extra": return rule.extras;
    case "missing": return rule.optional.includes(row.id);
    case "permutation": return rule.arrays;
    case "whitespace": return rule.trim;
    default: return false;
  }
}

export function previewChecks(checks:FieldCheck[],rule:JsonPolicy,completion:Completion) {
  const rows=checks.map(row=>({...row,base:accepted(row,defaultPolicy),trial:accepted(row,rule)}));
  const baseline=rows.filter(r=>!r.base).length;
  const remaining=rows.filter(r=>!r.trial).length;
  const waived=rows.filter(r=>!r.base && r.trial).length;
  const added=rows.filter(r=>r.base && !r.trial).length;
  const verdict=(n:number)=>completion==="complete" && rows.length ? n ? "fail" : "pass" : "pending";
  return {rows,baseline,remaining,waived,added,base:verdict(baseline),trial:verdict(remaining)};
}

export const checkViews=["differences","blocking","changed","all"] as const;
export type CheckView=typeof checkViews[number];
export type CheckPreview=ReturnType<typeof previewChecks>;
export function reviewRows(view:CheckView,summary:CheckPreview) {
  switch (view) {
    case "all":return summary.rows;
    case "differences":return summary.rows.filter(r=>r.issue!=="match");
    case "blocking":return summary.rows.filter(r=>!r.trial);
    case "changed":return summary.rows.filter(r=>r.trial!==r.base);
  }
}

export function anonymousChecks(summary:CheckPreview) {
  // Reconstruct only fixed aggregate counts. No free-text fields, raw inputs,
  // optional field IDs, timestamps, verdict overrides or device details.
  if (summary.trial==="pending") throw Error("Incomplete response");
  return {
    schema:"studio.json-example-counts.v1",
    checks:summary.rows.length,
    baselineFailures:summary.baseline,
    trialFailures:summary.remaining,
    waived:summary.waived,
    added:summary.added,
  };
}
