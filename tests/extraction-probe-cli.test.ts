import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { execFile } from "node:child_process";
import { mkdtempSync,readFileSync,rmSync,writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join,resolve } from "node:path";
import { extractionFormat, extractionPrompt } from "../features/benchmark/extraction-contract";
import { extractionLimit, parseExtraction, extractionReview, syntheticTrial } from "../features/benchmark/extraction-probe";
import { probeSlot } from "../features/benchmark/json-probe";

// HTTP fixture only. No production service or model is needed.
test("7.26–27 CLI · exclusive output, no probe before --run, paired schema requests, no fallback or source leakage",async t=>{
  const model="fictional-local-service-id";
  const calls:{model:string;max_tokens:number;messages:{content:string}[];response_format?:unknown}[]=[];
  let paths=0,reject=false;
  const server=createServer(async(req,res)=>{
    paths++;
    if(req.url==="/v1/models") return res.end(JSON.stringify({data:[{id:model}]}));
    if(req.method!=="POST" || req.url!=="/v1/chat/completions") return res.writeHead(404).end();
    const i=calls.length;
    let body="";
    for await(const part of req) body+=part;
    const payload=JSON.parse(body);
    calls.push(payload);
    if(reject && payload.response_format) return res.writeHead(422).end("PRIVATE_SERVICE_ERROR");
    const content=syntheticTrial(probeSlot(i).task,payload.response_format?"reorder":"extra").text;
    const frame=JSON.stringify({model,choices:[{delta:{content},finish_reason:"stop"}]});
    res.writeHead(200,{"Content-Type":"text/event-stream"});
    res.end("data: "+frame+"\n\ndata: [DONE]\n\n");
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const cwd=mkdtempSync(join(tmpdir(),"studio-receipt-"));
  t.after(()=>{server.closeAllConnections();server.close();rmSync(cwd,{recursive:true,force:true});});
  const port=String((server.address() as AddressInfo).port);
  const run=(...args:string[])=>new Promise<{code:number|string;stdout:string;stderr:string}>(done=>{
    execFile(process.execPath,[
      "--import",require.resolve("tsx"),resolve("scripts/extraction-probe.ts"),"vllm",model,port,...args,
    ],{cwd,timeout:30000,env:{...process.env,TSX_TSCONFIG_PATH:resolve("tsconfig.json")}},
    (e,stdout,stderr)=>done({code:e?.code??(e?"killed":0),stdout,stderr}));
  });
  const preview=await run();
  assert.equal(preview.code,0,preview.stderr);
  assert.equal(JSON.parse(preview.stdout).requests,8);
  assert.doesNotMatch(preview.stdout,/fictional|127\.0\.0\.1|vllm/);
  const file="extraction-held.json";
  writeFileSync(join(cwd,file),"untouched");
  for(const flags of [["--out","extraction-notrun.json"],["--run","--out",file],["--run","--out","../private.json"],
    ["--run","--rounds","3"],["--run","--prompt","private"]]) {
    const result=await run(...flags);
    assert.equal(result.code,2,result.stderr);
    assert.equal(result.stdout,"");
  }
  assert.equal(readFileSync(join(cwd,file),"utf8"),"untouched");
  assert.equal(paths,0);
  const normal=await run("--run","--format","v1","--rounds","2","--out","extraction-result.json");
  assert.equal(normal.code,0,normal.stderr);
  assert.equal(normal.stdout,"");
  const text=readFileSync(join(cwd,"extraction-result.json"),"utf8");
  assert.doesNotMatch(text,/fictional|127\.0\.0\.1|USD|PAID|BLUE|MINT|vllm|additionalProperties|amount/);
  const result=extractionReview(parseExtraction(text));
  assert.equal(result.complete,8);
  assert.deepEqual([result.prompt.strict,result.prompt.relaxed,result.schema.strict,result.schema.reordered],[0,8,8,8]);
  assert.equal(calls.length,16);
  for(const [i,c] of calls.entries()) {
    const slot=probeSlot(i);
    assert.equal(c.model,model);
    assert.equal(c.max_tokens,extractionLimit);
    assert.equal(c.messages[1].content,extractionPrompt(slot.task));
    assert.deepEqual(c.response_format,slot.arm==="schema"?extractionFormat:undefined);
  }
  calls.length=0;reject=true;
  const stop=await run("--run","--format","v1");
  assert.equal(stop.code,1,stop.stderr);
  assert.doesNotMatch(stop.stdout+stop.stderr,/PRIVATE_SERVICE_ERROR|fictional/);
  const partial=parseExtraction(stop.stdout);
  assert.equal(partial.stopped,"rejected");
  assert.equal(partial.rows.length,2);
  assert.equal(calls.length,2);
  assert.equal(extractionReview(partial).complete,0);
});
