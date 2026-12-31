import {sides,type StockReport} from "./inventory";
import {stockCorrection,type CorrectionRetry} from "./stock-correction";
import type {compareStockIdentity} from "./stock-identity";
import {stockConstraintsMatch,taskSlots,type StockRecipe} from "./stock-recovery";

export type StockCheck=ReturnType<typeof compareStockIdentity>;
export type ScopeEvidence={check?:StockCheck;retry?:CorrectionRetry;pending?:boolean};

// The budget is a runtime limit. Changing it alone should never invalidate an
// otherwise compatible pair. A change of input or of either lane requires
// a new full report, which must not be attached to the original as a retry.
export function scopeChange(check?:StockCheck){
  const conflicts=check?.rows.filter(r=>r.state==="conflict")??[];
  const changed=sides.filter(side=>conflicts.some(r=>r.side===side));
  return {
    full:check?.status==="conflict"||changed.length>0,
    template:conflicts.some(r=>r.field==="templateHash"),
    changed,
  };
}

export function recipeDelta(report:StockReport,plan:StockRecipe,prior:Pick<StockRecipe,"slots"|"critical"|"budgetMs">){
  const minus=(a:number[],b:number[])=>a.filter(slot=>!b.includes(slot));
  return {
    compatible:stockConstraintsMatch(report,plan),
    added:minus(plan.slots,prior.slots),removed:minus(prior.slots,plan.slots),
    requiredAdded:minus(plan.critical,prior.critical),requiredRemoved:minus(prior.critical,plan.critical),
    skipped:minus(plan.critical,plan.slots),budgetChanged:prior.budgetMs!==plan.budgetMs,
  };
}

// Only remove a selected task when both current answers pass the fixed
// reference and neither side changed its verdict. Keep every critical task
// that was in the selection. Non-selected critical tasks are called out by
// the caller and are only added with explicit approval.
export function narrowSelection(report:StockReport,slots:number[],critical:number[],evidence:ScopeEvidence={}){
  if(evidence.pending||scopeChange(evidence.check).full)return null;
  const result=stockCorrection(report,critical,evidence.retry);
  if(!result)return null;
  const keep=result.rows.filter(row=>slots.includes(row.slot)&&(
    critical.includes(row.slot)||sides.some(k=>{
      const {before,after}=row[k];
      return (after??before).state!=="pass"||(!!after&&after.state!==before.state);
    })
  )).map(row=>row.slot);
  return keep.length>0&&keep.length<slots.length?keep:null;
}

export function sortedSlots(slots:number[]){
  return taskSlots.filter(slot=>slots.includes(slot));
}
