import { createHash,randomUUID } from "node:crypto";
import { dispatchManifest, type UpgradeCase } from "@/features/benchmark/upgrade-planner";
import { buildUpgradeReport, defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { reportInput, type UpgradeDetail } from "@/features/benchmark/upgrade-session";
import { upgradeReportFixture, scoreFrozenFixture } from "./upgrade-report";

export function sealDecision(detail:UpgradeDetail) {
  const {plan,identities,settings,policy}=detail.session;
  plan.manifestDigest=createHash("sha256").update(dispatchManifest(plan,settings,policy,
    identities.map(id=>id.variantKey))).digest("hex");
}

export function returnFixture(prior?:UpgradeDetail,blind=false):UpgradeDetail {
  const input=upgradeReportFixture(6,blind,2);
  const {log,baselineId,candidateId,runs:rounds}=input;
  log.id=randomUUID();
  log.runId=randomUUID();
  const snapshot=log.personalCaseSnapshot!;
  for(const [index,row] of snapshot.entries()) {
    row.prompt="private-test-canary-"+index;
    input.cases[index].prompt=row.prompt;
    row.scenario="Work";input.cases[index].scenario="Work";
  }
  for(const group of log.results) for(const sample of group.samples) sample.dispatched=true;
  if(!blind) scoreFrozenFixture(input);
  const selected:UpgradeCase[]=snapshot.map((row,i)=>({
    ...row,source:"private-source",critical:false,stratum:i%2?"edge":"ordinary",partition:"holdout",
  }));
  const scope={projectId:"private-project",lineageId:"work"};
  const pack={scope,cases:selected,label:"Personal return"};
  const createdAt=new Date().toISOString();
  const policy={...defaultUpgradePolicy(),minGain:prior?.session ? 0.5 : 0.1};
  const data:UpgradeDetail={pilot:null,progress:null,evaluation:log,
    session:{
      id:randomUUID(),createdAt,votes:[],revisions:[],policy,
      settings:{changeKind:"model",contextWindow:4096,maxTokens:128,thinkingMode:"standard"},
      identities:[log.results[0].modelIdentity!,log.results[1].modelIdentity!],
      jobs:{evaluation:{runId:log.runId,pid:1,startedAt:createdAt,status:"completed"}},
      plan:{version:1,baselineId,candidateId,rounds,mode:"stratified",seed:"fixed",
        totalCalls:24,selected,population:selected,sourceCount:6,
        input:{baselineId,candidateId,rounds,mode:"stratified",seed:"fixed",pack,
          holdoutPercent:100,subset:"all",budget:{kind:"calls",calls:24},
          ...(prior && {reuseOf:{id:prior.session.id,runId:prior.evaluation!.runId!}}),
        }},
    }};
  sealDecision(data);
  return data;
}
export function visibleScene(detail:UpgradeDetail) {
  const {session,evaluation}=detail;
  const input=reportInput(session,evaluation!);
  const scene=buildUpgradeReport(input,session.policy,session.votes).scenarios[0];
  return {session,input,scene};
}
