import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {once} from "node:events";
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from "node:fs";
import {createServer} from "node:http";
import type {AddressInfo} from "node:net";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import test from "node:test";
import {parseStock,stockSheets} from "../features/benchmark/inventory";
import {inventoryArgs} from "../scripts/inventory-protocol";

test("refuse ambiguous or unintentional execution",()=>{
  for(const flags of [["--run"],["--out","inventory-test.json"],["--run","--out","/tmp/inventory-x.json"],
    ["--port-a","80"],["--order","AB","--order","BA"],["--mode","auto"],["--timeout-ms","NaN"]])
    assert.throws(()=>inventoryArgs(["vllm","one","ollama","two",...flags]));
  assert.throws(()=>inventoryArgs(["vllm","one","vllm","one"]));
  assert.throws(()=>inventoryArgs(["vllm","MODEL_A","vllm","MODEL_B"]));
  assert.throws(()=>inventoryArgs(["vllm","one","ollama","two","--port-a","11434"]));
});

test("loopback fixture runs BA in serial, no private fields, no fallback on interruption",async t=>{
  const cwd=mkdtempSync(join(tmpdir(),"studio-paired-stock-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  let state="normal",requests=0;
  const posts:{model:string;stream:boolean;messages:unknown;response_format?:{type:string}}[]=[];
  const server=createServer(async(req,res)=>{
    requests++;
    res.setHeader("Content-Type","application/json");
    if(req.url==="/v1/models")return res.end(JSON.stringify({data:[{id:"model-one"},{id:"model-two"}]}));
    if(req.url!=="/v1/chat/completions"){res.writeHead(404);res.end();return;}
    let raw="";
    for await(const c of req)raw+=String(c);
    const input=JSON.parse(raw);
    posts.push(input);
    if(state==="stall" || (state==="cancel" && posts.length>1))return;
    if(state==="reject"){res.writeHead(400);res.end("private-fixture");return;}
    const content='{"sku":"0032","units":9}';
    res.end(JSON.stringify({model:state==="drift"?"other":input.model,object:"chat.completion",
      choices:[{index:0,message:{role:"assistant",content,reasoning_content:"private-fixture"},finish_reason:"stop"}]}));
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close();});
  const port=String((server.address() as AddressInfo).port);
  function run(...flags:string[]){
    return new Promise<{code:number|string;stdout:string;stderr:string}>(resolveResult=>{
      const child=execFile(process.execPath,["--import",require.resolve("tsx"),resolve("scripts/compare-inventory.ts"),
        "vllm","model-one","vllm","model-two","--port-a",port,"--port-b",port,
        "--mode","schema","--order","BA",...flags],
        {cwd,env:{...process.env,TSX_TSCONFIG_PATH:resolve("tsconfig.json")},timeout:60000},
        (err,stdout,stderr)=>resolveResult({code:err?.code??0,stdout,stderr}));
      if(state==="cancel")child.stderr?.on("data",(chunk:string)=>{
        if(chunk.includes('"waiting"'))child.kill("SIGINT");
      });
    });
  }
  const preview=await run();
  assert.equal(preview.code,0,preview.stderr);
  assert.equal(JSON.parse(preview.stdout).requests,12);
  assert.deepEqual(readdirSync(cwd),[]);
  writeFileSync(join(cwd,"inventory-exists.json"),"keep");
  assert.equal((await run("--run","--out","inventory-exists.json")).code,2);
  assert.equal(readFileSync(join(cwd,"inventory-exists.json"),"utf8"),"keep");
  assert.equal(requests,0);
  const result=await run("--run","--out","inventory-normal.json");
  assert.equal(result.code,0,result.stderr);
  assert.equal(posts.length,12);
  assert.deepEqual(posts.map(x=>x.model),[...Array(6).fill("model-two"),...Array(6).fill("model-one")]);
  assert.deepEqual(posts.slice(0,6).map(x=>x.messages),posts.slice(6).map(x=>x.messages));
  assert.ok(posts.every(x=>!x.stream && x.response_format?.type==="json_schema"));
  const saved=readFileSync(join(cwd,"inventory-normal.json"),"utf8");
  assert.doesNotMatch(saved+result.stderr+result.stdout,/model-one|model-two|private-fixture|reasoning_content/);
  assert.equal(stockSheets(parseStock(saved)).review!.base.passed,1);
  for(const [mode,reason] of [["drift","identity"],["reject","service"],["stall","timeout"]]){
    state=mode;
    posts.length=0;
    const out="inventory-"+state+".json";
    const runResult=await run("--run","--out",out,"--timeout-ms",mode==="stall"?"800":"6000");
    assert.equal(runResult.code,1,runResult.stderr);
    const interrupted=parseStock(readFileSync(join(cwd,out),"utf8"));
    assert.equal(interrupted.stop,reason);
    assert.equal(posts.length,1);
    assert.equal(stockSheets(interrupted).review,null);
  }
  if(process.platform!=="win32"){
    state="cancel";
    posts.length=0;
    const {stderr,code}=await run("--run","--out","inventory-stop.json","--timeout-ms","30000","--budget-ms","20000");
    assert.equal(code,1,stderr);
    const messages=stderr.trim().split("\n").filter(s=>s.startsWith("{")).map(s=>JSON.parse(s));
    const tick=messages.find(m=>m.stage==="waiting");
    assert.equal(tick.side,"B");
    assert.equal(tick.slot,2);
    assert.equal(tick.completed,1);
    assert.equal(tick.planned,12);
    assert.equal(tick.phase,"request");
    assert.ok(tick.waitedMs>=4900 && tick.budgetLeftMs>0 && tick.requestLeftMs===tick.budgetLeftMs);
    assert.doesNotMatch(stderr,/model-one|model-two|private-fixture|0032/);
    assert.equal(messages.at(-1).stage,"cancelled");
    const interrupted=parseStock(readFileSync(join(cwd,"inventory-stop.json"),"utf8"));
    assert.equal(interrupted.stop,"cancelled");
    assert.equal(interrupted.B.rows.length,1);
    assert.equal(posts.length,2);
  }
});
