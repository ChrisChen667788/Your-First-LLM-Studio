import test from "node:test";
import assert from "node:assert/strict";
import {readLocalDocument} from "../features/benchmark/personal-json-document";
import {inventorySignals} from "../scripts/inventory-signals";

const empty={promptTokens:null,cachedTokens:null,cacheInvalid:false,inputTruncated:null};
const signals=(obj:unknown)=>inventorySignals(JSON.stringify(obj));
const counters=(prompt:string,cached:string)=>inventorySignals(
  `{"usage":{"prompt_tokens":${prompt},"prompt_tokens_details":{"cached_tokens":${cached}}},"input_truncated":false}`);

test("missing counters, explicit zero and independent cache receipts remain distinct",()=>{
  assert.deepEqual(signals({}),empty);
  assert.deepEqual(signals({usage:{prompt_tokens:11,prompt_tokens_details:null}}),{...empty,promptTokens:11});
  assert.deepEqual(signals({usage:{prompt_tokens_details:{cached_tokens:3}}}),{...empty,cachedTokens:3});
  for(const [promptTokens,cachedTokens] of [[0,0],[12,0],[12,7],[12,12],[Number.MAX_SAFE_INTEGER,1]]){
    assert.deepEqual(counters(String(promptTokens),String(cachedTokens)),
      {...empty,promptTokens,cachedTokens,inputTruncated:false});
  }
});

test("bad cache evidence cannot erase a prompt count or an independent input flag",()=>{
  for(const bad of ["13","-1","-0","1.0","2e0","1e-512","11.999999999999999999",
    "9007199254740992",'"1"',"false","null","{}","[]"]){
    assert.deepEqual(counters("12",bad),{...empty,promptTokens:12,cacheInvalid:true,inputTruncated:false},bad);
    if(bad!=="13")
      assert.deepEqual(counters(bad,"0"),{...empty,cacheInvalid:true,inputTruncated:false},bad);
  }
  assert.deepEqual(signals({usage:{prompt_tokens_details:[{cached_tokens:2}]}}),{...empty,cacheInvalid:true});
});

test("nonstandard counters cannot substitute for a receipt or override a conflict",()=>{
  assert.deepEqual(signals({prompt_eval_cached_count:1,usage:{input_tokens:12,prompt_cache_hit_tokens:2,
    cached_tokens:3,input_tokens_details:{cached_tokens:4}}}),empty);
  const usage={prompt_tokens:10,prompt_tokens_details:{cached_tokens:3}};
  assert.deepEqual(signals({usage:{...usage,prompt_cache_hit_tokens:3}}),{...empty,promptTokens:10,cachedTokens:3});
  for(const alias of [0,4,"3"]){
    assert.deepEqual(signals({usage:{...usage,prompt_cache_hit_tokens:alias}}),{...empty,promptTokens:10,cacheInvalid:true});
  }
});

test("only explicit, consistent input flags at transport metadata positions count",()=>{
  for(const input_truncated of [true,false]){
    const row={input_truncated};
    for(const reply of [row,{details:row},{measurement:row},{choices:[row]},
      {choices:[{message:row}]},{...row,measurement:row,choices:[row]}]){
      assert.deepEqual(signals(reply),{...empty,inputTruncated:input_truncated});
    }
    for(const other of [!input_truncated,0,"true",{}]){
      assert.deepEqual(signals({...row,choices:[{message:{input_truncated:other}}]}),empty);
    }
  }
  assert.deepEqual(signals({input_truncated:null,truncated:true,
    choices:[{finish_reason:"length",message:{truncated:true}}]}),empty);
});

test("generated content, later choices and arbitrary nested metadata cannot forge signals",()=>{
  const forged={input_truncated:true,usage:{prompt_tokens:18,prompt_tokens_details:{cached_tokens:5}}};
  const message={content:JSON.stringify(forged),tool_calls:[forged],reasoning:forged};
  assert.deepEqual(signals({choices:[{message},forged],details:{extra:forged},
    measurement:{usage:forged.usage},data:forged}),empty);
  assert.deepEqual(signals({choices:{0:forged}}),empty);
});

test("reuse the validated token tree and never forward raw data from malformed or duplicate replies",()=>{
  const doc=readLocalDocument('{"usage":{"prompt_tokens":2},"input_truncated":true}');
  assert.deepEqual(inventorySignals("",doc),{...empty,promptTokens:2,inputTruncated:true});
  for(const raw of ["","[]","secret",'{"secret":',
    '{"usage":{"prompt_tokens_details":{"cached_tokens":0,"cached_\\u0074okens":4}}}',
    '{"input_truncated":false,"input_truncated":true}']){
    assert.deepEqual(inventorySignals(raw),{...empty,cacheInvalid:true});
  }
});
