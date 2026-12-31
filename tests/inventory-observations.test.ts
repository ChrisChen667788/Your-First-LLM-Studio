import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {createHash} from "node:crypto";
import {once} from "node:events";
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from "node:fs";
import {createServer} from "node:http";
import type {AddressInfo} from "node:net";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import test from "node:test";
import {parseStock,sides,stockTasks} from "../features/benchmark/inventory";
import {parseRetry} from "../features/benchmark/inventory-retry";
import {parseStockFailure} from "../features/benchmark/stock-failure";
import {parseStockIdentity} from "../features/benchmark/stock-identity";
import {matchesObservationIdentity,parseStockObservations} from "../features/benchmark/stock-observations";

const hash=(text:string)=>createHash("sha256").update(text).digest("hex");
const family="private-family",a="private-first",b="private-second";

test("loopback CLI checks fresh windows, isolates observations per report and discards drifted evidence",async t=>{
  const cwd=mkdtempSync(join(tmpdir(),"inventory-observations-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const read=(name:string)=>readFileSync(join(cwd,"inventory-"+name+".json"),"utf8");
  const sent:{model:string;messages:{content:string}[]}[]=[];
  let calls=0,loaded=2048,drift=false,interrupt=false,explain=false;
  const server=createServer(async(req,res)=>{
    calls++;
    function send(body:unknown){
      res.setHeader("Content-Type","application/json");
      // Make each measured phase observable even on a fast loopback.
      setTimeout(()=>res.end(JSON.stringify(body)),5);
    }
    if(req.method==="GET" && req.url==="/v1/models"){
      if(interrupt && sent.length===2){res.writeHead(503).end();return;}
      return send({data:[{id:family},{id:a},{id:b}]});
    }
    if(req.method==="GET" && req.url==="/api/v1/models")return send({models:[{
      type:"llm",key:family,max_context_length:8192,loaded_instances:[
        {id:a,config:{context_length:loaded}},{id:b,config:{context_length:4096}}],
    }]});
    if(req.method!=="POST" || req.url!=="/v1/chat/completions"){res.writeHead(404).end();return;}
    const chunks:Buffer[]=[];
    for await(const chunk of req)chunks.push(chunk);
    const body=JSON.parse(Buffer.concat(chunks).toString());
    sent.push(body);
    if(drift)loaded=1024;
    const slot=stockTasks.findIndex(r=>body.messages[1].content.startsWith(r.question))+1;
    if(explain){
      const content=[undefined,null,'{"private-unclosed":10'," ",undefined,'["private-qa"]'][slot-1];
      const finish_reason=["content_filter","length","stop","stop",undefined,"tool_calls"][slot-1];
      send({model:body.model,choices:[{index:0,finish_reason,message:{
        role:"assistant",content,reasoning_content:"never-save",
      }}]});
      return;
    }
    const cached=[undefined,0,3,13,-1,12][slot-1];
    send({model:body.model,usage:{prompt_tokens:12,prompt_tokens_details:{cached_tokens:cached}},
      measurement:{input_truncated:slot===2?true:slot===3?false:undefined},
      choices:[{index:0,finish_reason:slot===1?"length":"stop",
        message:{role:"assistant",content:'{"sku":"secret-output","units":9}'}}]});
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close();});
  const port=String((server.address() as AddressInfo).port);
  const common=["lm-studio",family,"lm-studio",family,"--port-a",port,"--port-b",port,
    "--identity-v2","--instance-a",a,"--instance-b",b,"--observe","--expect-context-a","10000"];
  function run(name?:string,...flags:string[]){
    calls=0;sent.length=0;
    return new Promise<{code:number|string;stdout:string;stderr:string}>(done=>{
      execFile(process.execPath,["--import",require.resolve("tsx"),resolve("scripts/compare-inventory.ts"),
        ...common,...flags,...(name?["--run","--out","inventory-"+name+".json"]:[])],
        {cwd,env:{...process.env,TSX_TSCONFIG_PATH:resolve("tsconfig.json")},timeout:30000},
        (error,stdout,stderr)=>done({code:error?.code??0,stdout,stderr}));
    });
  }

  const preview=await run();
  assert.equal(preview.code,0,preview.stderr);
  assert.equal(JSON.parse(preview.stdout).observationsSuffix,"-observations.json");
  assert.equal(calls,0);
  const check=await run(undefined,"--check-context");
  assert.equal(check.code,0,check.stderr);
  assert.deepEqual(JSON.parse(check.stdout),{localOnly:true,generations:0,
    A:{expectedContext:10000,maxContext:8192,loadedContext:2048,exceedsDeclared:true,shortfall:7952},
    B:{expectedContext:null,maxContext:8192,loadedContext:4096,exceedsDeclared:null,shortfall:null}});
  assert.equal(calls,4);
  assert.equal(sent.length,0);
  assert.deepEqual(readdirSync(cwd),[]);
  const existing="inventory-taken-observations.json";
  writeFileSync(join(cwd,existing),"keep");
  assert.equal((await run("taken")).code,2);
  assert.equal(calls,0);
  assert.equal(read("taken-observations"),"keep");
  assert.deepEqual(readdirSync(cwd),[existing]);

  loaded=3072;
  const first=await run("first");
  assert.equal(first.code,0,first.stderr);
  const events=first.stderr.trim().split("\n").map(line=>JSON.parse(line));
  assert.deepEqual(events.filter(e=>e.stage==="context-warning"),[{stage:"context-warning",side:"A",
    expectedContext:10000,maxContext:8192,loadedContext:3072,exceedsDeclared:true,shortfall:6928}]);
  assert.ok(events.findIndex(e=>e.stage==="context-warning")<events.findIndex(e=>e.stage==="request"));
  assert.equal(sent.length,stockTasks.length*2);
  assert.doesNotMatch(JSON.stringify(sent),/10000|expect.context|context_length|num_ctx/i);
  const bytes=read("first"),report=parseStock(bytes),source=hash(bytes);
  const raw=read("first-observations"),data=parseStockObservations(raw,report,source);
  assert.ok(data.A.rows.every(row=>!("reply" in row)));
  assert.equal(data.condition,"unspecified");
  assert.equal(data.A.loadedContext,3072);
  assert.ok(matchesObservationIdentity(data,parseStockIdentity(read("first-identity"))));
  assert.doesNotMatch(raw+first.stderr+check.stdout,/private-|secret-output|127\.0\.0\.1/);
  assert.throws(()=>parseStockObservations(raw,report,hash(bytes.trimEnd())));
  for(const side of sides){
    assert.ok(data[side].preflightMs>0);
    assert.deepEqual(report[side].rows.map(r=>r.status),["truncated","truncated","complete","complete","complete","complete"]);
    const rows=data[side].rows;
    assert.deepEqual(rows.map(r=>r.inputTruncated),[null,true,false,null,null,null]);
    assert.deepEqual(rows.map(r=>r.cachedTokens),[null,0,3,null,null,12]);
    assert.deepEqual(rows.map(r=>r.cacheInvalid),[false,false,false,true,true,false]);
    rows.forEach((row,i)=>{
      assert.equal(row.promptTokens,12);
      assert.ok(row.beforeMs>0 && row.afterMs>0 && row.requestMs>0);
      assert.ok(row.requestMs<report[side].rows[i].ms);
    });
  }

  const second=await run("retry","--order","BA","--retry","2,6","--source",source,"--after-warmup");
  assert.equal(second.code,0,second.stderr);
  assert.deepEqual(sent.map(r=>r.model),[b,b,a,a]);
  const retry=read("retry"),again=parseRetry(retry);
  assert.equal(again.source,source);
  const attached=parseStockObservations(read("retry-observations"),again,hash(retry));
  assert.notEqual(attached.source,source);
  assert.equal(attached.condition,"after-warmup");
  assert.ok(matchesObservationIdentity(attached,parseStockIdentity(read("retry-identity"))));
  for(const side of sides)assert.deepEqual(attached[side].rows.map(r=>[r.slot,r.cachedTokens]),[[2,0],[6,12]]);

  // The second response arrived, but its final catalog check failed. Neither
  // the score nor the observation may include the unverified row.
  interrupt=true;
  const stopped=await run("partial");
  assert.equal(stopped.code,1,stopped.stderr);
  assert.equal(sent.length,2);
  const partial=read("partial"),prefix=parseStock(partial);
  assert.equal(prefix.stop,"service");
  assert.equal(parseStockFailure(read("partial-failure"),prefix,hash(partial)).phase,"after-response");
  const verified=parseStockObservations(read("partial-observations"),prefix,hash(partial));
  assert.deepEqual(verified.A.rows.map(r=>r.slot),[1]);
  assert.deepEqual(verified.B.rows,[]);

  interrupt=false;
  drift=true;
  const conflict=await run("conflict");
  assert.equal(conflict.code,1,conflict.stderr);
  assert.equal(sent.length,1);
  assert.match(conflict.stderr,/"observationsSaved":false/);
  assert.equal(parseStock(read("conflict")).stop,"identity");
  assert.equal(parseStock(read("conflict")).A.rows.length,0);
  assert.equal(JSON.parse(read("conflict-failure")).reason,"instance-changed");
  assert.deepEqual(readdirSync(cwd).filter(n=>n.includes("conflict")).sort(),
    ["inventory-conflict-failure.json","inventory-conflict.json"]);

  drift=false;loaded=3072;explain=true;
  assert.notEqual((await run(undefined,"--check-context","--explain")).code,0);
  assert.equal(calls,0);
  const detail=await run("explained","--explain");
  assert.equal(detail.code,0,detail.stderr);
  const original=read("explained"),result=parseStock(original);
  const input=read("explained-observations");
  const explained=parseStockObservations(input,result,hash(original));
  assert.equal(explained.schema,"studio.stock-observations.v2");
  assert.equal(sent.length,12);
  assert.doesNotMatch(JSON.stringify(sent),/explain/);
  assert.doesNotMatch(original+detail.stderr+detail.stdout+input,/private-|never-save/);
  for(const side of sides){
    assert.deepEqual(result[side].rows.map(r=>r.status),["filtered","truncated","format","empty","incomplete","tool"]);
    assert.deepEqual(explained[side].rows.map(r=>r.reply),[
      {finish:"content_filter",body:"missing",format:"empty"},
      {finish:"length",body:"null",format:"empty"},
      {finish:"stop",body:"text",format:"incomplete"},
      {finish:"stop",body:"blank",format:"empty"},
      {finish:"missing",body:"missing",format:"empty"},
      {finish:"tool_calls",body:"text",format:"json"},
    ]);
  }
  for(const reply of [null,undefined,{body:"text",format:"json",finish:"stop"},
      {...explained.B.rows[2].reply,fragment:"private-secret"}]){
    const forged=structuredClone(explained);
    Object.assign(forged.B.rows[2],{reply});
    assert.throws(()=>parseStockObservations(JSON.stringify(forged),result,hash(original)));
  }
  assert.throws(()=>parseStockObservations(input.replace("observations.v2","observations.v1"),result,hash(original)));
  assert.throws(()=>parseStockObservations(input,result,source));
  const one=await run("detail-retry","--retry","3","--source",hash(original),"--explain");
  assert.equal(one.code,0,one.stderr);
  assert.equal(sent.length,2);
  const follow=read("detail-retry");
  const obs=parseStockObservations(read("detail-retry-observations"),parseRetry(follow),hash(follow));
  assert.deepEqual(obs.B.rows.map(r=>[r.slot,r.reply]),[[3,explained.B.rows[2].reply]]);
});
