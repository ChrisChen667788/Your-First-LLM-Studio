import assert from "node:assert/strict";
import test from "node:test";
import type {StockRow} from "../features/benchmark/inventory";
import {readLocalDocument} from "../features/benchmark/personal-json-document";
import {inspectReply} from "../features/benchmark/reply-inspector";
import {consistentReply,replyEvidence,stockReplyEvidence,type ReplyEvidence} from "../features/benchmark/stock-reply-evidence";

function evidence(content:unknown,finish:unknown="stop",extra:Record<string,unknown>={}){
  const raw=JSON.stringify({model:"private-model",choices:[{index:0,finish_reason:finish,
    message:{role:"assistant",content,reasoning_content:"private-reasoning",...extra}}]});
  const {selected}=inspectReply(raw);
  assert.ok(selected);
  const body=readLocalDocument(raw).root!.children.get("choices")!.children.get("0")!
    .children.get("message")!.children.get("content");
  const result=stockReplyEvidence(selected,body);
  assert.deepEqual(replyEvidence.parse(result),result);
  assert.doesNotMatch(JSON.stringify(result),/private/i);
  return result;
}

function fits(status:StockRow["status"],reply:ReplyEvidence){
  const row:StockRow=status==="complete"?{slot:3,ms:2,status,output:"{}"}:{slot:3,ms:2,status};
  return consistentReply(row,reply);
}

test("stock diagnostics retain the first visible parse issue without extracting or repairing answers",()=>{
  const cases:[string,ReplyEvidence["format"]][]=[
    ['{"private-field":"private-answer",}',"syntax"],
    ['{"private-field":',"incomplete"],
    ['{"private-field":1,"private-\\u0066ield":2}',"duplicate"],
    ['{"private-field":"\\ud800"}',"unicode"],
    ["[".repeat(26)+"]".repeat(26),"limit"],
    ['"private-text"',"root"],
    ['```json\n{"private-field":3}\n```',"fence"],
    ['private-prefix {"private-field":"}{"} private-suffix',"surrounded"],
    ['{"private-field":3}\n{}',"multiple"],
  ];
  for(const [text,format] of cases){
    const reply=evidence(text);
    assert.deepEqual(reply,{finish:"stop",body:"text",format});
    assert.ok(fits("format",reply));
    for(const status of ["complete","empty","incomplete"] as const)assert.ok(!fits(status,reply));
  }
  // Transport success says nothing about the correctness of the business fields.
  for(const text of ["[]",'{"sku":"private-wrong","units":false,"input_truncated":true,"filtered":true}']){
    const reply=evidence(text);
    assert.deepEqual(reply,{finish:"stop",body:"text",format:"json"});
    assert.ok(fits("complete",reply));
    assert.ok(!fits("format",reply));
  }
});

test("missing, null, blank and unsupported content stay distinct even with reasoning",()=>{
  for(const [content,body] of [[undefined,"missing"],[null,"null"],["","blank"],[" \n\t","blank"]] as const){
    const reply=evidence(content);
    assert.deepEqual(reply,{finish:"stop",body,format:"empty"});
    assert.ok(fits("empty",reply));
    assert.ok(!fits("complete",reply)&&!fits("format",reply));
  }
  for(const content of [[{type:"text",text:"private-value"}],{sku:"private-sku"},false,0]){
    const reply=evidence(content);
    assert.deepEqual(reply,{finish:"stop",body:"unsupported",format:"unsupported"});
    assert.ok(fits("format",reply));
    assert.ok(!fits("empty",reply)&&!fits("complete",reply));
  }
});

test("missing and unknown finish codes never promote an empty or JSON answer",()=>{
  for(const content of [undefined,null,"{}","private-text"]){
    for(const [finish,expected] of [[null,"missing"],["","missing"],["private-code","other"],[false,"other"]] as const){
      const reply=evidence(content,finish);
      assert.equal(reply.finish,expected);
      assert.ok(fits("incomplete",reply));
      for(const status of ["complete","format","empty"] as const)assert.ok(!fits(status,reply));
    }
  }
});

test("filtering, truncation and tool calls outrank completion and body shape",()=>{
  const tools={tool_calls:[{type:"function",id:"private-id",
    function:{name:"private-tool",arguments:'{"private-arg":"private-value"}'}}]};
  const filtered=evidence(null,"content_filter",tools);
  assert.ok(fits("filtered",filtered));
  for(const status of ["truncated","tool","incomplete","empty"] as const)assert.ok(!fits(status,filtered));
  const length=evidence("{}","length",tools);
  assert.ok(fits("truncated",length));
  assert.ok(!fits("tool",length)&&!fits("complete",length)&&!fits("incomplete",length));
  const tool=evidence(null,"tool_calls",tools);
  assert.ok(fits("tool",tool));
  assert.ok(!fits("incomplete",tool)&&!fits("empty",tool));
  // Explicit flags can outrank the finish code. The evidence never copies
  // refusals, tool arguments, IDs or provider-specific finish strings.
  assert.ok(fits("filtered",evidence(" ","length",{refusal:"private-refusal"})));
  assert.ok(fits("truncated",evidence("{}","tool_calls",{...tools,input_truncated:true})));
  assert.ok(fits("tool",evidence("{}","stop",tools)));
});

test("reject contradictory body labels even on a filtered answer and reject raw fields",()=>{
  const valid=evidence("private-answer","content_filter");
  for(const patch of [{body:"missing"},{body:"unsupported"},{format:"empty"},{format:"unsupported"}] as const)
    assert.ok(!fits("filtered",{...valid,...patch}));
  for(const patch of [{raw:"private"},{reasoning:"private"},{finish:"private"},{body:"private"},{format:"private"}])
    assert.equal(replyEvidence.safeParse({...valid,...patch}).success,false);
});
