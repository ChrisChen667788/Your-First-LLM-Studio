import {z} from "zod";
import type {StockRow} from "./inventory";
import type {LocalNode} from "./personal-json-document";
import type {ReplyReview} from "./reply-inspector";

// Keep transport, visible body and parse outcome independent. Never retain a
// fragment, provider string, generated key, parser message or reasoning text.
export const replyEvidence=z.strictObject({
  finish:z.enum(["stop","length","content_filter","tool_calls","missing","other"]),
  body:z.enum(["missing","null","blank","text","unsupported"]),
  format:z.enum(["empty","unsupported","json","fence","surrounded","multiple","syntax",
    "incomplete","duplicate","unicode","limit","root","invalid"]),
});
export type ReplyEvidence=z.infer<typeof replyEvidence>;

export function stockReplyEvidence(r:ReplyReview,content?:LocalNode):ReplyEvidence {
  const body=!content?"missing":content.kind==="null"?"null":content.kind!=="string"?"unsupported":
    content.value.trim()?"text":"blank";
  const issue=r.problem;
  const format=r.format!=="invalid"?r.format:issue==="oversize"?"limit":!issue||issue==="blank"?"invalid":issue;
  return {finish:r.finish,body,format};
}

export function consistentReply(row:Pick<StockRow,"status">,reply:ReplyEvidence){
  const {body,format,finish}=reply;
  const empty=body==="missing"||body==="null"||body==="blank";
  if(empty!==(format==="empty")||(body==="unsupported")!==(format==="unsupported"))return false;
  // Same precedence as the runner. An explicit filter or truncation flag
  // may override a provider's normal finish, including a missing finish.
  if(row.status==="filtered")return true;
  if(finish==="content_filter")return false;
  if(row.status==="truncated")return true;
  if(finish==="length")return false;
  if(row.status==="tool")return true;
  if(finish==="tool_calls")return false;
  if(row.status==="incomplete")return finish==="missing"||finish==="other";
  if(finish!=="stop")return false;
  if(row.status==="empty")return empty;
  return row.status==="complete"?format==="json":!empty&&format!=="json";
}
