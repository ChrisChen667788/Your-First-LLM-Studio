import {sides,type StockReport} from "./inventory";
import {bindingIssue,compareStockIdentity,type StockIdentity} from "./stock-identity";
import type {readRecoverySource} from "./stock-recovery";

export type Origin="same"|"other"|"independent"|"unknown";
type Run=Awaited<ReturnType<typeof readRecoverySource>>;
export function compareStockReports(original:Run,other:Run,left:StockIdentity,right:StockIdentity,origin:Origin){
  if(!original.source||!other.source||bindingIssue(left,original.report,original.source)||
    bindingIssue(right,other.report,other.source))return {issue:"binding"} as const;
  if(original.source===other.source||JSON.stringify(original.report)===JSON.stringify(other.report))
    return {issue:"duplicate"} as const;
  const settings=compareStockIdentity(left,right);
  const a=original.report,b=other.report;
  const input=a.mode!==b.mode;
  const order=a.order!==b.order;
  const timeout=a.timeoutMs!==b.timeoutMs;
  const budget=a.budgetMs!==b.budgetMs;
  const changed=sides.filter(side=>settings.rows.some(r=>r.side===side&&r.state==="conflict"));
  // Origin is a user's description. It is never a signed identity or a
  // second-use receipt. Comparing standalone reports must never splice scores.
  return {settings,origin,input,order,timeout,budget,changed,
    rerun:input||timeout||order||settings.conflicts>0} as const;
}

export type StockOriginal={report:StockReport;source:string};
