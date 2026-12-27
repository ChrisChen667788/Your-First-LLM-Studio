// Keep the original token boundaries for local selection and exact decimal
// comparison. Decoded keys live in Maps, never properties on a shared object.
import { BENCHMARK_OUTPUT_LIMIT } from "@/lib/agent/benchmark-personal-json";
import { at } from "./contract-json";

export const personalJsonLimit = BENCHMARK_OUTPUT_LIMIT;
export type JsonProblem = "blank" | "oversize" | "limit" | "syntax" | "incomplete" | "duplicate" | "unicode" | "root" | "fence";
export type SourceSpan = { start: number; end: number };
export type LocalNode = SourceSpan & {
  kind: "object" | "array" | "string" | "number" | "boolean" | "null";
  path: string;
  children: Map<string, LocalNode>;
  value: string;
  token: string;
};
export type LocalDocument = { root: LocalNode; issue?: never } | { issue: JsonProblem; span?: SourceSpan; root?: never };

// Decimal equality without converting through IEEE 754 or expanding exponents.
// Adjacent 64-bit IDs and differences well below Number.EPSILON stay distinct.
function decimal(token: string) {
  const [base, exponent = "0"] = token.split(/[eE]/);
  const [integer, fraction = ""] = base.replace(/^-/, "").split(".");
  const digits = (integer + fraction).replace(/^0+/, "");
  if (!digits) return "0";
  let end=digits.length;
  while (digits[end-1]==="0") end--;
  const coefficient=digits.slice(0,end);
  const shift = BigInt(exponent) + BigInt(digits.length - coefficient.length - fraction.length);
  return (base.startsWith("-") ? "-" : "") + coefficient + "e" + shift.toString();
}

function syntaxProblem(source: string): JsonProblem {
  if (/^[ \r\n\t]*```/.test(source)) return "fence";
  const pending:string[]=[];
  let quoted=false;
  for (let i=0;i<source.length;i++) {
    const char=source[i];
    if (char==='"') quoted=!quoted;
    else if (quoted && char==="\\") i++;
    else if (!quoted) {
      if (char==="[" || char==="{") pending.push(char==="[" ? "]" : "}");
      if ((char==="]" || char==="}") && pending.pop()!==char) return "syntax";
    }
  }
  return quoted || pending.length ? "incomplete" : "syntax";
}

export function readLocalDocument(source: string): LocalDocument {
  if (source.length>personalJsonLimit) return {issue:"limit"};
  if (!source.trim()) return {issue:"blank"};
  // JSON.parse validates the grammar only. Reading its result would discard
  // duplicate keys, order of numeric-looking keys and original number tokens.
  try { JSON.parse(source); } catch { return {issue:syntaxProblem(source)}; }
  const tokens = [...source.matchAll(/"(?:\\.|[^"\\])*"|[{}[\]:,]|[^{}[\]:,\s"]+/gu)]
    .map(m=>({text:m[0],start:m.index,end:m.index+m[0].length}));
  let cursor=0, remaining=1024;
  class Invalid {
    constructor(readonly issue:JsonProblem,readonly span:SourceSpan) {}
  }
  function string(token:typeof tokens[number]):string {
    const decoded:string=JSON.parse(token.text);
    if (/[\uD800-\uDFFF]/u.test(decoded)) throw new Invalid("unicode",token);
    return decoded;
  }
  function visit(path:string,depth:number):LocalNode {
    const token=tokens[cursor++];
    if (--remaining<0 || depth>24) throw new Invalid("limit",token);
    const {start,end,text}=token;
    const children=new Map<string,LocalNode>();
    if (text==="{" || text==="[") {
      const object=text==="{";
      while (tokens[cursor].text!==(object?"}":"]")) {
        if (tokens[cursor].text===",") cursor++;
        const key=object ? string(tokens[cursor++]) : String(children.size);
        if (children.has(key)) throw new Invalid("duplicate",tokens[cursor-1]);
        if (object) cursor++; // colon
        children.set(key,visit(at(path,key),depth+1));
      }
      return {kind:object?"object":"array",start,end:tokens[cursor++].end,children,path,value:"",token:""};
    }
    const kind=text.startsWith('"')?"string":text==="null"?"null":/^[tf]/.test(text)?"boolean":"number";
    return {kind,start,end,children,path,token:text,
      value:kind==="number" ? decimal(text) : kind==="string" ? string(token) : text};
  }
  try {
    const root=visit("",0);
    if (root.kind!=="array" && root.kind!=="object") return {issue:"root"};
    return {root};
  } catch (error) {
    if (error instanceof Invalid) return {issue:error.issue,span:{start:error.span.start,end:error.span.end}};
    return {issue:"syntax"};
  }
}

export function displayLocalPath(path:string) {
  // Show the complete escaped JSON Pointer, including empty keys, and neutralize
  // bidi controls before rendering user labels. A root path displays as "".
  return JSON.stringify(path).replace(/[\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g,
    c=>"\\u"+c.charCodeAt(0).toString(16).padStart(4,"0"));
}
