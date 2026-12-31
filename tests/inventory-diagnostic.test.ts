import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {createHash} from "node:crypto";
import {once} from "node:events";
import {mkdtempSync,readFileSync,readdirSync,rmSync} from "node:fs";
import {createServer} from "node:http";
import type {AddressInfo} from "node:net";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import test from "node:test";
import {parseStock,stockTasks} from "../features/benchmark/inventory";
import {parseRetry} from "../features/benchmark/inventory-retry";
import {diagnosticSchema,parseStockDiagnostic,type StockDiagnostic} from "../features/benchmark/stock-diagnostic";
import {parseStockFailure} from "../features/benchmark/stock-failure";
import {parseStockIdentity} from "../features/benchmark/stock-identity";
import {matchesObservationIdentity,parseStockObservations} from "../features/benchmark/stock-observations";
import {InventoryConflict} from "../scripts/inventory-conflict";
import {inventoryArgs} from "../scripts/inventory-protocol";
import {runInventory} from "../scripts/inventory-run";

const names=["private-first","private-second"];
const targets=["vllm",names[0],"vllm",names[1]];
const flags=["--identity-v2","--observe","--explain"];
const task=["--diagnose","3"];
const hash=(value:string)=>createHash("sha256").update(value).digest("hex");

test("diagnostics reject invalid task numbers, unbound evidence and mixed execution paths",()=>{
  for(const invalid of ["","0","03","3,4","3.0","3e0","-1","+3"," 3","3 ","7","03\n","9".repeat(45)])
    assert.throws(()=>inventoryArgs([...targets,...flags,"--diagnose",invalid]));
  for(const exclude of flags)assert.throws(()=>inventoryArgs([...targets,...flags.filter(f=>f!==exclude),...task]));
  for(const extra of [task,["--retry","3"],["--source",hash("private")],["--retry","3","--source",hash("private")],
    ["--warmup-only"],["--check-context"],["--list-instances"],["--identity"]])
    assert.throws(()=>inventoryArgs([...targets,...flags,...task,...extra]));
  assert.equal(inventoryArgs([...targets,...flags,...task]).diagnose,3);
  assert.equal(inventoryArgs([...targets,...flags]).diagnose,undefined);
});

test("single-task CLI is offline in preview, checks both targets, and never saves a score or expands a failure",async t=>{
  const cwd=mkdtempSync(join(tmpdir(),"studio-diagnose-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const read=(file:string)=>readFileSync(join(cwd,"inventory-"+file+".json"),"utf8");
  let calls=0,fail="none";
  const controller=new AbortController();
  const sent:{model:string;messages:{content:string}[];temperature:number}[]=[];
  const server=createServer(async(req,res)=>{
    calls++;
    res.setHeader("Content-Type","application/json");
    if(req.url==="/v1/models"){
      if(fail==="catalog"&&calls>2){res.writeHead(503).end();return;}
      res.end(JSON.stringify({data:names.map(id=>({id}))}));return;
    }
    if(req.url==="/version"){res.end(JSON.stringify({version:"1.2.3"}));return;}
    if(req.url!=="/v1/chat/completions"||req.method!=="POST"){res.writeHead(404).end();return;}
    const chunks:Buffer[]=[];
    for await(const chunk of req)chunks.push(chunk);
    const {model,...input}=JSON.parse(Buffer.concat(chunks).toString());
    sent.push({model,...input});
    if(fail==="abort")controller.abort();
    if(fail==="response"&&sent.length===2){res.writeHead(503).end("private-error");return;}
    const content=model===names[1]?'{"private-unclosed":1':'{"sku":"0136","units":21}';
    res.end(JSON.stringify({model,choices:[{index:0,finish_reason:"stop",
      message:{role:"assistant",content,reasoning_content:"private-reason"}}]}));
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close();});
  const port=String((server.address() as AddressInfo).port);
  const common=[...targets,"--port-a",port,"--port-b",port,...flags,...task,"--mode","schema"];
  function run(name?:string,...extra:string[]){
    calls=0;sent.length=0;
    return new Promise<{code:string|number;stdout:string;stderr:string}>(done=>{
      execFile(process.execPath,["--import",require.resolve("tsx"),resolve("scripts/compare-inventory.ts"),
        ...common,...extra,...(name?["--run","--out","inventory-"+name+".json"]:[])],
        {cwd,env:{...process.env,TSX_TSCONFIG_PATH:resolve("tsconfig.json")},timeout:30000},
        (err,stdout,stderr)=>done({code:err?.code??0,stdout,stderr}));
    });
  }
  const change=["--order","BA","--template","compact","--temperature","0.3"];
  const preview=await run(undefined,...change);
  assert.equal(preview.code,0,preview.stderr);
  const plan=JSON.parse(preview.stdout);
  assert.equal(plan.schema,diagnosticSchema);
  assert.deepEqual(plan.sequence,[{side:"B",slot:3},{side:"A",slot:3}]);
  assert.equal(plan.requests,2);
  assert.equal(plan.requestPlan.generations,2);
  assert.equal(plan.scored,0);
  assert.equal(plan.warmupPlan,undefined);
  assert.equal(plan.source,undefined);
  assert.doesNotMatch(preview.stdout+preview.stderr,/private-|127\.0\.0\.1|[a-f0-9]{64}/);
  assert.equal(calls,0);
  assert.equal((await run("denied","--source",hash("private"))).code,2);
  assert.equal(calls,0);
  assert.deepEqual(readdirSync(cwd),[]);

  const result=await run("changed",...change);
  assert.equal(result.code,0,result.stderr);
  assert.match(result.stderr,/"scored":0/);
  assert.deepEqual(sent.map(r=>r.model),[names[1],names[0]]);
  assert.ok(sent.every(r=>r.temperature===0.3&&r.messages[1].content.startsWith(stockTasks[2].question)));
  assert.ok(calls<=plan.requestPlan.extraMax+2);
  const raw=read("changed"),report=parseStockDiagnostic(raw);
  assert.throws(()=>parseStock(raw));
  assert.throws(()=>parseRetry(raw));
  assert.deepEqual(report.slots,[3]);
  assert.equal(report.order,"BA");
  assert.equal(report.B.rows[0].status,"format");
  assert.equal(report.A.rows[0].status,"complete");
  assert.ok(!("source" in report));
  const observed=read("changed-observations"),identity=read("changed-identity");
  assert.doesNotMatch(raw+observed+identity+result.stdout+result.stderr,/private-|127\.0\.0\.1/);
  const evidence=parseStockObservations(observed,report,hash(raw));
  assert.equal(evidence.B.rows[0].reply?.format,"incomplete");
  assert.ok(matchesObservationIdentity(evidence,parseStockIdentity(identity)));
  assert.equal((await run("changed")).code,2);
  assert.equal(calls,0);
  assert.equal(read("changed"),raw);

  fail="response";
  const interrupted=await run("partial");
  assert.equal(interrupted.code,1);
  assert.deepEqual(sent.map(r=>r.model),names);
  const partial=read("partial"),prefix=parseStockDiagnostic(partial);
  assert.equal(prefix.stop,"service");
  assert.equal(prefix.A.rows.length,1);
  assert.equal(prefix.B.rows.length,0);
  const stop=parseStockFailure(read("partial-failure"),prefix,hash(partial));
  assert.equal(stop.side,"B");
  assert.equal(stop.slot,3);
  assert.doesNotMatch(interrupted.stderr+partial,/private-/);

  fail="catalog";
  assert.equal((await run("catalog")).code,1);
  const bytes=read("catalog"),empty=parseStockDiagnostic(bytes);
  const preflight=parseStockFailure(read("catalog-failure"),empty,hash(bytes));
  assert.equal(preflight.slot,null);
  assert.equal(preflight.side,"B");
  assert.equal(preflight.phase,"catalog");
  assert.equal(sent.length,0);

  // The web launcher shares this runner. Interruption must not register CLI
  // process listeners, poll a different catalog or try a larger workload.
  fail="none";calls=0;
  const options=inventoryArgs(common);
  function blank():StockDiagnostic{
    return {schema:diagnosticSchema,slots:[3],order:"AB",mode:"schema",timeoutMs:60000,budgetMs:360000,stop:null,
      A:{service:"vllm",rows:[]},B:{service:"vllm",rows:[]}};
  }
  await assert.rejects(runInventory(options,blank(),["A","B"],[3,4],controller.signal));
  await assert.rejects(runInventory(options,blank(),["B","A"],[3],controller.signal));
  const cancelled=await runInventory(options,blank(),["A","B"],[3],AbortSignal.abort());
  assert.equal(cancelled.failure?.stop,"cancelled");
  assert.equal(calls,0);
  const listeners=process.listenerCount("SIGINT"),seen:string[]=[];
  const drift=await runInventory(options,blank(),["A","B"],[3],controller.signal,(side,catalog)=>{
    seen.push(side);
    assert.equal(process.listenerCount("SIGINT"),listeners);
    assert.equal(catalog.compatible.length,2);
    if(side==="B")throw new InventoryConflict("catalog-changed");
  });
  assert.deepEqual(seen,["A","B"]);
  assert.equal(drift.failure?.reason,"catalog-changed");
  assert.equal(sent.length,0);
  fail="abort";
  const active=await runInventory(options,blank(),["A","B"],[3],controller.signal);
  assert.equal(active.failure?.stop,"cancelled");
  assert.equal(active.failure?.slot,3);
  assert.equal(active.failure?.side,"A");
  assert.deepEqual(sent.map(r=>r.model),[names[0]]);
  assert.equal(process.listenerCount("SIGINT"),listeners);
});
