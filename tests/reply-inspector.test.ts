import assert from "node:assert/strict";
import test from "node:test";
import { inspectReply, readReplyFile, replyBytes, type ReplyOptions } from "../features/benchmark/reply-inspector";

function choice(content:unknown,finish:unknown="stop",message={},index=0) {
  return {index,finish_reason:finish,message:{role:"assistant",content,...message}};
}
function response(...choices:unknown[]){
  return JSON.stringify({object:"chat.completion",id:"private-id",choices});
}
function review(content:unknown,options:ReplyOptions={},finish:unknown="stop",message={}) {
  const result=inspectReply(response(choice(content,finish,message)),options);
  assert.ok(result.selected);
  return result.selected;
}
function call(id:string,args:unknown) {
  return {id,type:"function",function:{name:"private-name",arguments:args}};
}

test("8.24 · whole non-streaming assistant response only",()=>{
  const choices=[choice("{}")];
  for(const x of [{messages:[],choices},{stream:false,choices},{prompt:"",choices},{input:{},choices},
    {error:{},choices},{choices:[]},{choices:[{delta:{},...choices[0]}]},{object:"chat.completion.chunk",choices},
    {choices:[choice("{}",null,{role:"user"})]},choices]){
    assert.equal(inspectReply(JSON.stringify(x)).issue,"envelope");
  }
  assert.equal(inspectReply(JSON.stringify({choices})).selected?.strict,"pass");
});
test("8.24 · bound before reading, decode strict UTF-8 and handle IO failure without exposing paths",async()=>{
  assert.deepEqual(await readReplyFile({size:replyBytes+1,arrayBuffer:()=>assert.fail()} as unknown as Blob),{issue:"limit"});
  assert.deepEqual(await readReplyFile(new Blob([" ".repeat(12001)])),{issue:"limit"});
  assert.deepEqual(await readReplyFile(new Blob([new Uint8Array([0x80])])),{issue:"encoding"});
  assert.deepEqual(await readReplyFile(Object.assign(new Blob(["test"]),{arrayBuffer:async()=>{throw Error("private-path");}})),{issue:"read"});
  const s=response(choice("[]"));
  assert.deepEqual(await readReplyFile(new Blob(["\ufeff"+s])),{text:s});
  assert.equal(inspectReply("\ufeff"+s).selected?.strict,"pass");
  assert.equal(inspectReply(s.padEnd(12001)).issue,"limit");
});
test("8.24 · duplicate keys, invalid escapes and nesting are rejected even in unknown fields",()=>{
  const s=response(choice('{"x":1}'));
  assert.equal(inspectReply(s.replace('"index"',String.raw`"i\u006edex":3,"index"`)).issue,"duplicate");
  assert.equal(inspectReply(s.replace('private-id','\\ud800')).issue,"unicode");
  assert.equal(inspectReply(s.replace('"private-id"',"[".repeat(25)+"]".repeat(25))).issue,"limit");
  assert.equal(review('{"a":1,"a":1}').problem,"duplicate");
});
test("8.24 · multiple candidates require selection by exact index, independent of source order",()=>{
  const raw=response(choice("{}",null,{},7),choice("[]","stop",{},2));
  assert.deepEqual(inspectReply(raw),{indexes:[7,2]});
  assert.equal(inspectReply(raw,{index:7}).selected?.strict,"pending");
  assert.equal(inspectReply(raw,{index:2}).selected?.strict,"pass");
  assert.equal(inspectReply(raw,{index:0}).issue,"index");
  for(const token of ["-2","2.0","1e2","9007199254740993","true",'"1"']){
    assert.equal(inspectReply(raw.replace('"index":7','"index":'+token)).issue,"index");
  }
  assert.equal(inspectReply(response(choice("{}"),choice("[]"))).issue,"index");
});
test("8.24 · multipart or non-string content cannot be coerced into an answer",()=>{
  for(const content of [[],[{type:"text",text:'{"x":1}'}],32,true,{x:1}]) {
    const report=review(content);
    assert.equal(report.format,"unsupported");
    assert.equal(report.strict,"fail");
  }
});
test("8.24 · preserve adjacent integers beyond 53 bits and numeric spelling, without emitting values or keys",()=>{
  const expected='{"private-field":9007199254740993,"cost":2.50}';
  const result=review('{"private-field":9007199254740992,"cost":2.5}',{expected});
  assert.deepEqual(result.fields,{count:2,failed:1,differences:[
    {number:1,issue:"value",blocking:true},{number:2,issue:"notation",blocking:false},
  ]});
  assert.doesNotMatch(JSON.stringify(result),/private|900719|cost|2\.5/);
  assert.equal(inspectReply(response(choice("{}")),{expected:"{"}).expectedIssue,"incomplete");
});
test("8.25 · stop and a reasoning channel never turn missing, null or whitespace content into success",()=>{
  for(const content of [null,undefined,"","\n \t"]){
    for(const key of ["reasoning_content","reasoning","thinking","reasoning_details"]){
      const r=review(content,{expected:"{}"},"stop",{[key]:'{"private-canary":7}'});
      assert.ok(r.empty && r.reasoning);
      assert.equal(r.strict,"fail");
      assert.equal(r.fields,null);
      assert.doesNotMatch(JSON.stringify(r),/private|canary/);
    }
  }
});
test("8.25 · missing or unknown finish reason blocks acceptance without echoing the raw code",()=>{
  const raw=response({index:3,message:{content:"[]",role:"assistant"}});
  assert.equal(inspectReply(raw).selected?.finish,"missing");
  for(const finish of [null,"","private-code",false]) {
    const r=review("[]",{},finish);
    assert.equal(r.strict,"pending");
    assert.doesNotMatch(JSON.stringify(r),/private/);
  }
});
test("8.25 · keep simultaneous refusal, truncation, reasoning and blank signals",()=>{
  const r=review(" ",{},"length",{reasoning:"private",refusal:"private"});
  assert.ok(r.filtered && r.truncated && r.empty && r.reasoning);
  assert.equal(r.strict,"pending");
  assert.doesNotMatch(JSON.stringify(r),/private/);
  const filter=review("{}",{expected:"{}"},"content_filter",{truncated:true});
  assert.ok(filter.filtered && filter.truncated);
  assert.equal(filter.fields?.failed,0);
  assert.equal(filter.strict,"pending");
  assert.equal(review("{}",{},"stop",{input_truncated:true}).strict,"pending");
});
test("8.26 · removing a complete outer fence is explicit and never overwrites strict results",()=>{
  const s='  ```JSON\r\n{"amount":2.51}\r\n```\n';
  const opts={expected:'{"amount":2.50}'};
  const first=review(s,opts);
  assert.equal(first.format,"fence");
  assert.equal(first.fields,null);
  assert.equal(first.strict,"fail");
  const second=review(s,{...opts,unwrap:true});
  assert.equal(second.strict,"fail");
  assert.equal(second.preview,"json");
  assert.equal(second.fields?.failed,1);
  assert.equal(review('```\n{"a":1,"a":1}\n```',{unwrap:true}).preview,"duplicate");
});
test("8.26 · report prefix and suffix positions in decoded content, skipping quoted delimiters",()=>{
  const body='{"memo":"\\"{[]}"}';
  const text="📦."+body+".";
  const r=review(text,{unwrap:true,expected:body});
  assert.equal(r.format,"surrounded");
  assert.equal(r.fields,null);
  assert.deepEqual(r.prefix,{start:0,end:3});
  assert.deepEqual(r.suffix,{start:text.length-1,end:text.length});
  assert.equal(review("."+body).suffix,undefined);
  assert.equal(review(body+".").prefix,undefined);
});
test("8.26 · ambiguous text never guesses a body, including multiple fences and arrays",()=>{
  for(const body of ["{}[]","```\n{}\n```\n```json\n{}\n```","```\n{} {}\n```"]){
    const r=review(body,{unwrap:true});
    assert.equal(r.format,"multiple");
    assert.equal(r.preview,undefined);
  }
  for(const body of ["```\n{}","```xml\n{}\n```","```\n{}\n``` extra"]){
    assert.equal(review(body,{unwrap:true}).preview,undefined);
  }
});
test("8.27 · distinguish required, optional, empty and contradictory tool claims",()=>{
  assert.equal(review("{}").toolVerdict,"optional");
  assert.equal(review("{}",{required:true}).toolVerdict,"fail");
  for(const tool_calls of [undefined,null,[],{}]){
    const r=review("{}",{},"tool_calls",{tool_calls});
    assert.equal(r.toolVerdict,"fail");
    assert.equal(r.strict,"fail");
    assert.equal(r.toolConflict,true);
  }
  assert.equal(review("{}",{},"stop",{tool_calls:[call("x","{}")]}).toolConflict,true);
  assert.equal(review("{}",{},"stop",{function_call:{name:"legacy"}}).toolConflict,true);
});
test("8.27 · repeated names remain separate, and duplicate IDs are invalid on both sides",()=>{
  const c=review(null,{required:true},"tool_calls",{tool_calls:[call("a","{}"),call("b","{}")]});
  assert.equal(c.toolVerdict,"pass");
  assert.equal(c.strict,"fail");
  assert.deepEqual(c.tools.map(t=>t.repeat),[false,true]);
  const d=review(null,{},"tool_calls",{tool_calls:[call("a","{}"),call("a","{}")]});
  assert.deepEqual(d.tools.map(t=>t.issue),["id","id"]);
});
test("8.27 · argument failures are isolated and point to the escaped file token, omitting all private text",()=>{
  const bad='{"private-arg":1,"private-arg":2}';
  const args=[call("a","{}"),call("b",bad),call("c","["),call("d","[]"),call("e",{})];
  const raw=response(choice(null,"tool_calls",{tool_calls:args}));
  const r=inspectReply(raw).selected!;
  assert.equal(r.toolVerdict,"fail");
  assert.deepEqual(r.tools.map(t=>t.issue),[undefined,"duplicate","incomplete","object","arguments"]);
  const span=r.tools[1].source;
  assert.equal(JSON.parse(raw.slice(span.start,span.end)),bad);
  assert.doesNotMatch(JSON.stringify(r),/private/);
});
