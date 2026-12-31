import {z} from "zod";
import {stockPreviewCommand,stockTasks,type StockReport,type StockSide} from "./inventory";
import type {StockRetry} from "./inventory-retry";
import {inventoryRequests} from "./inventory-requests";
import {canDiagnose,diagnosticOutcome} from "./stock-diagnostic";
import {choiceLifetime,isTrialID} from "./trial-profile";

export const templates=["standard","compact"] as const;
export type Template=typeof templates[number];

// Copy only fixed choices and bounded numbers. Do not retain source fingerprints,
// sample answers, model identifiers or the parent report in the dialog state.
export function diagnosticPlan(report:StockReport|StockRetry,side:StockSide,slot:number){
  if(!canDiagnose(report,side,slot))throw Error("No confirmed failure");
  const {timeoutMs,order,mode}=report;
  const options={A:report.A.service,B:report.B.service,order,mode,timeoutMs,
    budgetMs:Math.min(180000,report.budgetMs,Math.max(1000,4*timeoutMs))};
  stockPreviewCommand(options); // Enforce the same service and numeric limits as the CLI.
  const checks=inventoryRequests(options,1,true,true);
  const catalog=[...new Set([options.A,options.B])].reduce((n,k)=>n+(k==="vllm"?1:2),0);
  const before=(k:StockSide)=>diagnosticOutcome(report[k].rows.find(v=>v.slot===slot));
  return {options,side,slot,checks,catalog,before:{A:before("A"),B:before("B")}};
}
export type DiagnosticPlan=ReturnType<typeof diagnosticPlan>;
export function diagnosticCommand({options,slot}:DiagnosticPlan,mode:StockReport["mode"],template:Template){
  if(!templates.includes(template)||!Number.isInteger(slot)||slot<1||slot>stockTasks.length)throw Error("Invalid experiment");
  return stockPreviewCommand({...options,mode})+" --identity-v2 --observe --explain --diagnose "+slot+" --template "+template;
}

const option=z.strictObject({id:z.string().refine(isTrialID),
  label:z.string().min(1).max(1024).refine(s=>!!s.trim()&&!/[\p{Cc}\p{Cf}]/u.test(s))});
const choices=z.array(option).min(1).max(512);
export const diagnosticChoices=z.strictObject({A:choices,B:choices,ttlMs:z.literal(choiceLifetime)})
  .refine(v=>new Set([...v.A,...v.B].map(c=>c.id)).size===v.A.length+v.B.length);
export type DiagnosticChoices=z.infer<typeof diagnosticChoices>;
