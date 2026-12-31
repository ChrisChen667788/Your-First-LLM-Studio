import {sides,type StockReport,type StockRow,type StockSide} from "./inventory";
import type {StockRetry} from "./inventory-retry";
import {stockRowFinding,type Fields} from "./stock-correction";
import type {StockObservationsFile} from "./stock-observations";
import type {ReplyEvidence} from "./stock-reply-evidence";

export type ErrorRun={report:StockReport|StockRetry;observation?:StockObservationsFile;attempt?:number};
type Category=Exclude<StockRow["status"],"complete">|keyof Fields|"gap";
type FieldIssue=NonNullable<Fields["sku"]>;
type Incident={category:Category;fieldIssue?:FieldIssue;reply?:ReplyEvidence};
type Group=Incident&{side:StockSide;slot:number;rounds:number[];passes:number[]};

function incidents(row:StockRow,reply?:ReplyEvidence):Incident[]{
  if(row.status!=="complete")return [{category:row.status,reply}];
  const {state,fields}=stockRowFinding(row);
  if(state==="pass")return [];
  const problems:Incident[]=[];
  for(const key of ["shape","sku","units","extra"] as const){
    const reason=fields[key];
    if(reason)problems.push(typeof reason==="string"?{category:key,fieldIssue:reason}:{category:key});
  }
  return problems.length?problems:[{category:"gap"}];
}

// Callers bind each attachment to its own original bytes, validate initial or
// retry settings and de-duplicate reports first. Indexes describe import order.
// Never expand an untouched retry slot from an older answer.
export function groupStockErrors(runs:readonly ErrorRun[]){
  const groups=new Map<string,Group>();
  const passed=new Map<string,number[]>();
  runs.forEach(({report,observation},i)=>{
    if(report.stop==="identity")return;
    for(const side of sides)for(const row of report[side].rows){
      const {slot}=row,position=side+"-"+slot;
      const reply=observation?.[side].rows.find(item=>item.slot===slot)?.reply;
      const findings=incidents(row,reply);
      if(!findings.length)passed.set(position,[...passed.get(position)??[],i]);
      for(const item of findings){
        const info=item.reply;
        const key=[position,item.category,item.fieldIssue,info?.body,info?.finish,info?.format].join(":");
        const group:Group=groups.get(key)??{side,slot,...item,rounds:[],passes:[]};
        group.rounds.push(i);
        groups.set(key,group);
      }
    }
  });
  for(const group of groups.values()){
    group.passes=passed.get(group.side+"-"+group.slot)??[];
  }
  return [...groups.values()].sort((a,b)=>b.rounds.length-a.rounds.length||a.slot-b.slot||a.side.localeCompare(b.side));
}
