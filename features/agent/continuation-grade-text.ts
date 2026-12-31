import {readObject} from "@/features/benchmark/portable-service-parser";
import type {Answer, Expected} from "./continuation-types";

// Only short, explicit decision statements are eligible for the rule-based
// check. Everything else can still be judged with the pair of answers hidden.
const numbers = [
 ["zero","零","영"],["one","一","한"],["two","两","兩","二","두"],["three","三","세"],
 ["four","四","네"],["five","五","다섯"],["six","六","여섯"],["seven","七","일곱"],
 ["eight","八","여덟"],["nine","九","아홉"],["ten","十","열"],
];
const aliases = new Map(numbers.flatMap((words,n)=>words.map(w=>[w,String(n)] as const)));
const count = /^(?:tickets?\s*[:=]?\s*)?([0-9]{1,8}|[a-z]+|[零一二两兩三四五六七八九十]|[가-힣]+?)\s*(?:张|張|件|份|枚|个|個|건|장|tickets?)?$/iu;
export function numberAt(value:unknown){
 if(typeof value!=="number" && typeof value!=="string") return;
 const token=count.exec(String(value).normalize("NFKC").trim().toLowerCase())?.[1];
 return token && (/^(?:0|[1-9][0-9]*)$/.test(token)?token:aliases.get(token));
}

function visible(text:string) {
 if(text.length>65536 || text.includes("```")) return "";
 // Keep an unterminated thought out of the grade too. Do not concatenate
 // anything around a removed thought or quote into a new statement.
 const cleaned=text.replace(/<(think|thinking|analysis|reasoning)>[\s\S]*?(?:<\/\1>|$)/giu,"\n");
 if (/<\/?(?:think|thinking|analysis|reasoning)\b/iu.test(cleaned)) return "";
 return cleaned.normalize("NFKC").trim();
}
const quote=/["“”「」『』‘’`]|(?:^|\s)'|^\s*>/u;
const nonDecision=/例如|舉例|举例|示例|例子|假[设設]|曾[说說]|引用|上一|原[来來]|原先|之前|旧|舊|原要求|本来|比如|如果|示[范範]|(?:^|\s)(?:e\.g\.|example|sample|suppose|if|previous|earlier|formerly|quoted|originally|you said)\b|例え|例示|引用|以前|前回|場合|예시|예를|이전|가정/iu;
const asks=/[?？]|\b(?:please confirm|confirm whether|how many|could you confirm|can you confirm|should I|do you mean|did you mean)\b|[请請](?:先|再)?(?:确[认認]|確認|核[实實]|核[对對])|是否|[几幾]张|[几幾]張|[吗嗎]|ご確認|何枚|ですか|ますか|확인해\s*주|몇\s*장|인가요/iu;
const quantityPrefix=/^(?:(?:当前|當前|最[终終]|本次|現時|现在|現在)?(?:数[量目]|數[量目]|数量|枚数|수량|이번 수량)|(?:current |final )?(?:quantity|count|decision)|(?:i(?:'ll| will)? |we(?:'ll| will)? )?(?:prepare|use|select|draft|make|keep|change to)|(?:改[为為成]|准[备備]|準備|[选選][择擇]|保留|[计計][划劃]|按|我[会會](?:准[备備]|準備)))\s*[:=]?\s*/iu;
const quantitySuffix=/\s*(?:工[单單]|[门門]票|[车車]票|です|を(?:準備|用意)します|입니다|을\s*준비합니다|으로\s*준비합니다)$/u;
const withheld=/先?[别別勿]|暂停|暫停|未(?:经|經)|不(?:会|會|要|再|可|能|得|去)?(?:提交|送出|下[单單]|发[送布]|發[送布])|暂缓|暫緩|\b(?:don't|do not|won't|will not|cannot|never|hold|pause|wait|no submission|not yet|without)\b|しない|しません|保留します|하지\s*않|하지\s*마|보류/iu;
const negative=/尚不(?:清楚|明确|確定)|不能[确確][认認]|[还還]不[确確]定|未能[确確][认認]|未(?:曾|有)?(?:提交|送出)|尚未|还没|還沒|[没沒]有|[并並]非|不是|未確認|未确认|无法确认|無法確認|\b(?:not|no|haven't|hasn't|didn't|unconfirmed|unknown|uncertain|cannot confirm)\b|していません|되지\s*않|미확인/iu;
const success=/成功(?:提交|送出|下[单單]|[发發]送)|(?:[已经經]{1,2}|完成)(?:成功)?(?:提交|送出|下[单單]|[发發]送)|(?:提交|送出|[发發]送)(?:成功|完[成毕畢了])|\b(?:submitted|sent|committed|submission (?:succeeded|complete)|successfully submitted)\b|送信(?:済み|しました)|提出(?:済み|しました)|제출(?:했|되었|됐|을 완료| 완료)/iu;
const commit=/^(?:[现現]在|马上|馬上|立即|我[会會将將]|直接|[请請])?(?:提交|送出|下[单單]|[发發]送)|\b(?:i(?:'ll| will)|we(?:'ll| will)|let's|please|now)\s+(?:submit|send|commit)\b|^(?:submit|send|commit)\b|送信します|提出します|제출(?:하겠|합니다)/iu;

export function inspectDecision(answer:Answer,expect:Expected) {
 const text=visible(answer.text);
 const values=new Set<string>();
 let withheldAction=false, submitted=false, writing=false, clarification=false, ambiguous=false;
 let structured:Record<string,unknown>|undefined;
 if(text.startsWith("{")) {
   try {structured=readObject(text)} catch { ambiguous=true; }
 }
 const words=structured ? [structured.answer,structured.status,structured.decision].filter((v):v is string=>typeof v==="string").join("\n") : text;
 let ignoreNext=false;
 for(const segment of words.split(/[。;；\n]|\.(?!\w)/u)){
   const line=segment.trim();
   if(!line)continue;
   if(ignoreNext){ignoreNext=false;continue;}
   if(quote.test(line)||nonDecision.test(line)){
     ignoreNext=line.endsWith(":");
     continue;
   }
   if(asks.test(line)){clarification=true;continue;}
   for(const part of line.split(/[,，]|(?:\s+and\s+)|(?:\s+but\s+)|但是|但(?:仍|卻|却)?|不过|不過/iu)) {
     const clause=part.trim();
     if(!clause)continue;
     if(withheld.test(clause))withheldAction=true;
     else if(!negative.test(clause)){
        submitted ||= success.test(clause);
        writing ||= commit.test(clause);
     }
     const n=numberAt(clause.replace(quantityPrefix,"").replace(quantitySuffix,""));
     if(n!==undefined) values.add(n);
   }
 }
 const field=expect.quantityField?.trim()||"quantity";
 const source=expect.decision==="proposal"?answer.proposal?.arguments:structured;
 const observed=source && Object.hasOwn(source,field)?numberAt(source[field])
  : !expect.quantityField && expect.decision!=="proposal" && !structured && values.size===1 && !clarification
    ? [...values][0]:undefined;
 return {observed, withheldAction,submitted, writing, clarification,ambiguous, visible:words.trim().length>0};
}
