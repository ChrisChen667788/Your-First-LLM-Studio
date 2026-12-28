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
import {inventorySchema,parseStock,stockTasks} from "../features/benchmark/inventory";
import {parseRetry,retrySchema} from "../features/benchmark/inventory-retry";

test("9.24–25 · BA retry reads no private input, preserves parent bytes and limits both sides to selected tasks",async t=>{
  const cwd=mkdtempSync(join(tmpdir(),"studio-inventory-retry-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const parent=join(cwd,"inventory-parent.json");
  const original=JSON.stringify({
    schema:inventorySchema,order:"BA",mode:"schema",timeoutMs:60000,budgetMs:360000,
    A:{service:"ollama",rows:[]},B:{service:"ollama",rows:[{slot:1,ms:2,status:"format"}]},stop:"budget",
  })+"\n";
  parseStock(original);
  writeFileSync(parent,original);
  const source=createHash("sha256").update(readFileSync(parent)).digest("hex");
  const names=["fixture-a","fixture-b"];
  let state="normal",requests=0,catalogs=0;
  const posts:{model:string;messages:{content:string}[]}[]=[];
  const server=createServer(async(req,res)=>{
    requests++;
    res.setHeader("Content-Type","application/json");
    if(req.url==="/v1/models"){
      catalogs++;
      const list=state==="missing"?names.slice(1):names;
      res.end(JSON.stringify({data:list.map(id=>({id}))}));
      return;
    }
    if(req.url==="/api/tags"){
      res.end(JSON.stringify({models:names.map(model=>({model}))}));
      return;
    }
    if(req.url!=="/v1/chat/completions"){res.writeHead(404);res.end();return;}
    let raw="";
    for await(const part of req)raw+=String(part);
    const input=JSON.parse(raw);
    posts.push(input);
    const model=state==="drift"&&posts.length===5?"other":input.model;
    const message={role:"assistant",content:'{"load_duration":9876}',reasoning_content:"internal-fixture"};
    const text=JSON.stringify({model,choices:[{index:0,message,finish_reason:"stop"}],measurement:{load_duration:999}});
    // Only the first two entries have an integer top-level duration.
    const ns=["1234","0","1.000000000000000001","1e3","-4","9007199254740993"][(posts.length-1)%6];
    res.end('{"load_duration":'+ns+','+text.slice(1));
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close();});
  const port=String((server.address() as AddressInfo).port);
  const run=(name?:string,flags=["--retry","1,3,6","--source",source])=>new Promise<{code:string|number;stdout:string;stderr:string}>(finish=>{
    posts.length=0;catalogs=0;
    execFile(process.execPath,["--import",require.resolve("tsx"),resolve("scripts/compare-inventory.ts"),
      "ollama",names[0],"ollama",names[1],"--port-a",port,"--port-b",port,"--order","BA","--mode","schema",
      ...(name?["--run","--out",name]:[]),...flags],
      {cwd,env:{...process.env,TSX_TSCONFIG_PATH:resolve("tsconfig.json")},timeout:60000},
      (error,stdout,stderr)=>finish({code:error?.code??0,stdout,stderr}));
  });
  const preview=await run();
  assert.equal(preview.code,0,preview.stderr);
  const plan=JSON.parse(preview.stdout);
  assert.equal(plan.schema,retrySchema);
  assert.equal(plan.requests,6);
  assert.deepEqual(plan.sequence,["B","A"].flatMap(side=>[1,3,6].map(slot=>({side,slot}))));
  assert.equal((await run("inventory-parent.json")).code,2);
  assert.equal(requests,0);
  assert.deepEqual(readdirSync(cwd),["inventory-parent.json"]);
  for(const timing of [false,true]){
    const filename=timing?"inventory-timing.json":"inventory-legacy.json";
    const runResult=await run(filename,timing?["--load-timing"]:[]);
    assert.equal(runResult.code,0,runResult.stderr);
    const full=readFileSync(join(cwd,filename),"utf8");
    const report=parseStock(full);
    assert.equal(posts.length,12);
    assert.equal(report.B.rows[0].loadNs,timing?1234:undefined);
    assert.equal(report.A.rows[1].loadNs,timing?0:undefined);
    if(!timing)assert.doesNotMatch(full,/"loadNs"|"source"|"slots"|"loadTiming"/);
  }
  state="missing";
  assert.equal((await run("inventory-missing.json")).code,1);
  assert.equal(catalogs,2);
  assert.equal(posts.length,0);
  const read=(key:string)=>parseRetry(readFileSync(join(cwd,"inventory-"+key+".json"),"utf8"));
  assert.equal(read("missing").stop,"identity");
  state="normal";
  const result=await run("inventory-first.json");
  assert.equal(result.code,0,result.stderr);
  assert.equal(catalogs,2+plan.requests);
  assert.equal(posts.length,plan.requests);
  for(const [i,input] of posts.entries()){
    const selected=plan.sequence[i];
    assert.equal(input.model,names[selected.side==="A"?0:1]);
    assert.ok(input.messages[1].content.startsWith(stockTasks[selected.slot-1].question));
    assert.ok(!JSON.stringify(input).includes(source));
  }
  const first=read("first");
  assert.equal(first.source,source);
  assert.equal(first.stop,null);
  assert.deepEqual(first.slots,[1,3,6]);
  assert.deepEqual(first.B.rows.map(r=>r.loadNs),[1234,0,undefined]);
  assert.ok(first.A.rows.every(r=>r.loadNs===undefined));
  assert.doesNotMatch(preview.stdout+result.stderr,/internal-fixture|fixture-a|fixture-b|load_duration/);
  assert.ok(!(preview.stdout+result.stderr).includes(source));
  state="drift";
  assert.equal((await run("inventory-next.json")).code,1);
  const next=read("next");
  assert.equal(next.stop,"identity");
  assert.equal(posts.length,5);
  assert.deepEqual(next.A.rows.map(r=>r.slot),[1]);
  assert.deepEqual(next.B.rows.map(r=>r.slot),[1,3,6]);
  assert.deepEqual(read("first"),first);
  assert.equal(readFileSync(parent,"utf8"),original);
});
