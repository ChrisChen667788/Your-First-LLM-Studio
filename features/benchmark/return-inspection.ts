import type { AuditRow, BatchAudit } from "./return-audit";
import type { Observation } from "./follow-up";

type Difference = "kind" | "timing" | "help" | "block" | "outcome" | "reply" | "feedback" |
  "cause" | "retries" | "before" | "after" | "coverage" | "consent" | "denial" |
  "report" | "job" | "log" | "size" | "json" | "invalid" | "conflict" | "copy";
type Entry = { index:number; record:Observation };
type Finding = { reason:Difference; files:number[] };
type Correction = { kind:"fix" | "copy"; files:number[]; findings:Finding[] };
type Advice = "unfinished" | "unanswered" | "noOrigin" | "lost" | "none" | "assisted" |
  "declined" | "noProof" | "legacy" | "missing" | "decision" | "self" | "reminded";
type Review = {
  kind:"gap" | "ready" | "excluded"; files:number[]; advice:Advice;
  first:number; answer?:number; evidence?:number; verify?:number;
  coverage?:{privateCommon:number;required:number;covered:number};
};
export type InspectionGroup = Correction | Review;

const ascending=(a:number,b:number)=>a-b;

// Only describe discrepancies in groups already blocked by the authoritative audit.
// Compare like observations: a separate answer and a pair without an answer are complementary.
function differences(entries:Entry[]):Finding[] {
  const findings:Finding[]=[];
  function compare(reason:Difference, value:(record:Observation)=>unknown) {
    const supplied=entries.flatMap(({index,record})=>{
      const v=value(record);
      return v===undefined ? [] : [{index,key:JSON.stringify(v)}];
    });
    if(new Set(supplied.map(s=>s.key)).size>1)
      findings.push({reason,files:supplied.map(s=>s.index)});
  }
  const initial=(r:Observation)=>r.first.attempt==="first"?r.first:undefined;
  compare("kind",r=>initial(r)?.kind);
  compare("timing",r=>initial(r)?.seconds);
  compare("help",r=>initial(r)?.helped);
  compare("block",r=>initial(r)&&[r.first.blockedAt,r.first.problem]);
  compare("outcome",r=>initial(r)?.outcome);
  compare("reply",r=>r.result??undefined);
  compare("feedback",r=>r.first.kind==="participant"&&r.first.seconds.length>=4?r.feedback:undefined);
  compare("cause",r=>r.interruption?.cause);
  compare("retries",r=>r.interruption?.retries);
  compare("before",r=>"pair" in r?r.pair.before:undefined);
  compare("after",r=>"pair" in r?r.pair.after:undefined);
  compare("coverage",r=>"pair" in r?[r.pair.common,r.pair.coverage]:undefined);
  compare("consent",r=>"pair" in r&&r.schema==="studio.follow-up.v4"?r.decision??null:undefined);
  const proof=entries.filter(e=>"pair" in e.record);
  const denied=entries.filter(e=>["declined","none","lost"].includes(e.record.result??""));
  if(proof.length&&denied.length)
    findings.push({reason:"denial",files:[...proof,...denied].map(e=>e.index).sort(ascending)});
  return findings;
}

// One entry per distinct eligible identity, including unresolved and declined
// opportunities. All eligibility and verification targets come from auditBatch.
function review(entries:Entry[],person:BatchAudit["people"][number]):Review {
  const answer=entries.find(e=>e.record.result);
  const evidence=entries.find(e=>"pair" in e.record);
  const proof=evidence?.record;
  const coverage=proof&&"pair" in proof?proof.pair.coverage:undefined;
  const first=entries.find(e=>!e.record.result&&!("pair" in e.record))??entries[0];
  function advice():Advice {
    if(person.stage==="unfinished")return "unfinished";
    if(!person.result)return proof?"noOrigin":"unanswered";
    if(person.result!=="self"&&person.result!=="reminded")return person.result;
    if(!proof)return "noProof";
    if(!coverage)return "legacy";
    if(coverage.covered<coverage.required)return "missing";
    if(!("decision" in proof&&proof.decision?.final))return "decision";
    return person.result;
  }
  const guidance=advice();
  const kind=person.eligible&&["self","reminded","assisted","declined"].includes(guidance)
    ?"ready":guidance==="none"||guidance==="lost"?"excluded":"gap";
  return {kind,files:person.files,advice:guidance,first:first.index,answer:answer?.index,
    evidence:evidence?.index,verify:person.replyFile,
    coverage:coverage&&{privateCommon:coverage.privateCommon,required:coverage.required,covered:coverage.covered}};
}

// The source has at most 100 files. Group collisions even when A shares a
// report with B and B shares a job with C. Never expose a join key to the UI.
export function inspectReturnGroups(rows:readonly AuditRow[],audit:BatchAudit):InspectionGroup[] {
  const groups:InspectionGroup[]=[];
  const byPerson=new Map<string,Entry[]>(), copies=new Map<string,number[]>();
  const shared=new Map<string,{entry:Entry;field:"report"|"job"|"log"}[]>();
  const byFile=new Map<number,Entry>();
  for(const {index,record} of rows){
    if(!record){
      const issue=audit.issues.get(index);
      const reason=issue==="size"||issue==="json"?issue:"invalid";
      groups.push({kind:"fix", files:[index], findings:[{reason,files:[index]}]});
      continue;
    }
    const entry={index,record}, id=record.first.participant;
    byFile.set(index,entry);
    const key=JSON.stringify(record);
    const duplicates=copies.get(key)??[];
    duplicates.push(index);
    copies.set(key,duplicates);
    const list=byPerson.get(id)??[];
    list.push(entry);
    byPerson.set(id,list);
    if("pair" in record)for(const run of [record.pair.before,record.pair.after]){
      for(const field of ["report","job","log"] as const){
        const references=shared.get(run[field])??[];
        references.push({entry,field});
        shared.set(run[field],references);
      }
    }
  }
  for(const files of copies.values())if(files.length>1)
    groups.push({kind:"copy",files,findings:[{reason:"copy",files}]});

  const blocks:Correction[]=[];
  for(const entries of byPerson.values()){
    if(!entries.some(e=>audit.issues.has(e.index)))continue;
    blocks.push({kind:"fix",files:entries.map(e=>e.index),findings:differences(entries)});
  }
  for(const occurrences of shared.values()){
    if(new Set(occurrences.map(o=>o.entry.record.first.participant)).size<2)continue;
    const files=[...new Set(occurrences.map(o=>o.entry.index))].sort(ascending);
    const matched=blocks.filter(b=>files.some(i=>b.files.includes(i)));
    const target=matched[0];
    if(!target)continue;
    for(const other of matched.slice(1)){
      target.files.push(...other.files);
      target.findings.push(...other.findings);
      blocks.splice(blocks.indexOf(other),1);
    }
    for(const field of new Set(occurrences.map(o=>o.field))){
      if(!target.findings.some(f=>f.reason===field&&f.files.join()===files.join()))
        target.findings.push({reason:field,files});
    }
  }
  for(const block of blocks){
    block.files.sort(ascending);
    if(!block.findings.length)block.findings.push({reason:"conflict",files:block.files});
  }
  groups.push(...blocks);
  if(audit.summary&&!audit.issues.size)for(const person of audit.people){
    groups.push(review(person.files.map(i=>byFile.get(i)!),person));
  }
  return groups.sort((a,b)=>a.files[0]-b.files[0] || Number(b.kind==="fix")-Number(a.kind==="fix"));
}
