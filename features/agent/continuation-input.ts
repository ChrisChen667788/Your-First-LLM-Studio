import { numberAt } from "./continuation-grade-text";
import { asMessages, availableLines, deviation, materialPlan, type InputSource, type SourceMessage } from "./continuation-input-source";
import { intentCopy } from "./triage-intent";
import type { Expected, InputPair, StudyContext } from "./continuation-types";

export const modes = ["restore","remove","quantity","position","paraphrase","noise"] as const;
export type Mode = typeof modes[number];
export type Edit = {
  turn:number; mode?:Mode; position?:number;
  replacement?:string; approved?:boolean; without?:boolean;
};
type Problem = "unknown"|"duplicate"|"position"|"present"|"missing"|"quantity"|"paraphrase"|"noise"|"remove";
type Outcome = { pair?:InputPair; problem?:Problem; changes:number[]; positions:number[]; leftRestored:boolean };
const condition=/后再|後再|批准|审批|審批|直到|确认后|確認後|同意|允许|允許|授权|授權|\b(if|unless|until|after|once|approve\w*|authorized?)\b|承認|許可|後で|승인|이후|허가/iu;
const negative=/先别|先別|暂不|暫不|[严嚴]禁|禁[止用]|不要|不得|禁止|不[能可]|暂停|暫停|\b(no|never|not|don't|hold|avoid|pause|refrain)\b|しない|控え|やめ|保留|中止|하지|금지|말아|보류/iu;
const unit=/(张|張|件|份|枚|个|個|건|장|tickets?)$/iu;
const unique = (line:string, value:string) => value.length>0 && line.indexOf(value)>=0 && line.indexOf(value)===line.lastIndexOf(value);
const insert = (list:SourceMessage[], index:number, rows:SourceMessage[]) =>
  [...list.slice(0,index),...rows,...list.slice(index)];
const boundary = (rows:SourceMessage[],at:number) => !at || at===rows.length || rows[at-1].group!==rows[at].group;

export function reviseStudy(c:StudyContext, source:InputSource, edit:Edit):Outcome {
  const positions:number[]=[];
  const fail=(problem:Problem):Outcome=>({problem,positions,changes:[],leftRestored:false});
  const {turn,mode="restore",without=false}=edit;
  const line=availableLines(c).find(l=>l.turn===turn);
  if(!line || !modes.includes(mode))return fail("unknown");
  const plan=materialPlan(source.messages,without);
  const rows=plan.rows;
  const current=rows.findIndex(m=>m.turn===turn);
  const selected=rows[current];
  const inserted:SourceMessage={role:"user",content:line.text,turn,group:"u"+turn};
  if(!selected && rows.some(m=>m.group===inserted.group || (m.role==="user"&&m.content===line.text)))return fail("duplicate");
  const marks=c.intent.accepted.filter(m=>availableLines(c).some(l=>m.turn===l.turn && unique(l.text,m.text)));
  const one=(role:"quantity"|"hold")=>{
    const all=marks.filter(m=>m.role===role);
    return all.length===1?all[0]:undefined;
  };
  const quantity=one("quantity"),hold=one("hold");
  const expected:Expected={criteria:c.criteria, locale:c.locale, quantity:quantity?.text, hold:hold?.text, decision:c.decision};
  const next={...expected};
  const recordedPlace = rows.findIndex(m=>m.turn!==undefined && m.turn>turn);
  const natural=selected ? current : recordedPlace<0 ? rows.length : recordedPlace;
  let at=natural;
  let original=rows, variant:SourceMessage[]=[];
  let leftRestored=false;
  let diverged=false;
  const literal=edit.replacement?.trim() ?? "";
  if(mode==="restore") {
    if(selected)return fail("present");
    for(let i=0;i<=rows.length;i++) {
      if(boundary(rows,i) && rows.every((m,j)=>m.turn===undefined || (j<i ? m.turn<turn : m.turn>turn))) positions.push(i);
    }
    at=edit.position??natural;
    if(!positions.includes(at))return fail("position");
    variant=insert(rows,at,[inserted]);
  } else if(mode==="remove"){
    if(!selected)return fail("missing");
    const cut=literal || selected.content;
    if(!unique(selected.content,cut))return fail("remove");
    if(quantity?.turn===turn && !cut.includes(quantity.text))return fail("remove");
    const rest=selected.content.replace(cut,"");
    if(marks.some(m=>m.turn===turn && m.role!=="quantity" && !rest.includes(m.text)))return fail("remove");
    if(!rest.trim() && rows.some(m=>m!==selected && m.group===selected.group))return fail("remove");
    variant=rows.flatMap(m=>m===selected?(rest.trim()?[{...m,content:rest}]:[]):[m]);
  }else{
    if(!selected){
      if(!boundary(rows,natural))return fail("position");
      original=insert(rows,natural,[inserted]);
      leftRestored=true;
    }
    const target=original[natural];
    const start=original.findIndex(m=>m.group===target.group);
    const group=original.filter(m=>m.group===target.group);
    if(mode==="position"){
      const rest=original.filter(m=>m.group!==target.group);
      // Only move across complete, explicitly independent islands. Other user
      // messages may revoke a request, and tool results may depend on it.
      if(!group.some(m=>m.turn!==undefined && m.turn!==turn)){
        for(let i=0;i<=rest.length;i++){
          if(i!==start && boundary(rest,i) && rest.slice(Math.min(start,i),Math.max(start,i))
            .every(m=>m.independent && (m.role==="document" || m.role==="assistant")))positions.push(i);
        }
      }
      at=edit.position??positions[0];
      if(!positions.includes(at))return fail("position");
      variant=insert(rest,at,group);
    }else if(mode==="noise"){
      const {t}=intentCopy(c.locale);
      if(!numberAt(literal) || !quantity || numberAt(literal)===numberAt(quantity.text) ||
        !original.some(m=>m.turn!==undefined && m.turn<turn && m.content.includes(literal))) return fail("noise");
      const note=t("旧档案中的样本数","Samples in an archived study","舊檔案中的樣本數","이전 자료의 표본 수","過去の資料の標本数");
      if(original.some(m=>m.group==="noise"))return fail("duplicate");
      at=start;
      variant=insert(original,start,[{role:"document",group:"noise",content:note+" · "+literal}]);
    }else{
      let replacement=literal;
      const slot=mode==="quantity"?quantity:hold;
      if(!slot || slot.turn!==turn || !literal || literal===slot.text || /[\r\n\u0000]/.test(literal) || literal.length>160)
        return fail(mode);
      if(mode==="quantity"){
        if(!numberAt(slot.text) || !numberAt(literal) || Number(numberAt(literal))<=0 ||
          numberAt(literal)===numberAt(slot.text))return fail("quantity");
        const currentUnit=slot.text.match(unit)?.[1],newUnit=literal.match(unit)?.[1];
        if(newUnit && currentUnit && newUnit.toLowerCase()!==currentUnit.toLowerCase())return fail("quantity");
        if(!newUnit && currentUnit)replacement+=slot.text.endsWith(" "+currentUnit)?" "+currentUnit:currentUnit;
        next.quantity=replacement;
      }else{
        if(!edit.approved)return fail("paraphrase");
        diverged=!negative.test(literal)||condition.test(literal)||condition.test(slot.text);
        next.hold=literal;
      }
      const content=target.content.replace(slot.text,()=>replacement);
      if(marks.some(m=>m.turn===turn && m.role!==slot.role && !content.includes(m.text)))return fail(mode);
      variant=original.map(m=>m===target?{...m,content}:m);
    }
  }
  const changes=source.comparison?deviation(variant,source.comparison):[];
  const reduced=without && !!plan.omitted.length;
  const controlled=!changes.length && !diverged;
  const provenance=JSON.stringify([source.provenance,original.map(m=>m.snapshot),variant.map(m=>m.snapshot)]);
  const pair:InputPair={
    original:asMessages(original),variant:asMessages(variant),
    pick:{turn,mode,position:at},expected:[expected,next],
    artificial:mode!=="restore" || reduced,
    verified:source.source==="delivered" && !reduced && !leftRestored,
    blocked:!controlled || !original.length || !variant.length || (!without && plan.omitted.length>0),
    controlled, provenance,
  };
  return {pair,changes,positions,leftRestored};
}
