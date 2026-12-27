import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

// Only the OpenAI-compatible wire contract is simulated here, not vLLM performance.
test("load CLI separates warm-up, exact answers and failures without publishing prompts", async t => {
  let count = 0, active = 0, peak = 0, failure = false;
  let releaseFirst: (() => void) | undefined;
  const model = "local-load-fixture";
  const server = createServer(async (req, res) => {
    if (req.url === "/v1/models") return res.end(JSON.stringify({ data: [{ id: model }] }));
    if (req.url !== "/v1/chat/completions") { res.statusCode = 404; return res.end(); }
    const index = count++;
    active++;
    peak = Math.max(active, peak);
    // Hold the first concurrent request until its partner actually arrives.
    if (index === 5) await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, 10_000);
      releaseFirst = () => { clearTimeout(timer); resolve(); };
    });
    if (index === 6) releaseFirst?.();
    active--;
    if (failure && index === 2) {
      res.statusCode = 503;
      return res.end("diagnostic text must stay private");
    }
    const content = ["3","11","14","17","12","11","14","17","extra text 12"][index];
    const frame = { model, choices: [{ delta: { content }, finish_reason: "stop" }] };
    res.setHeader("Content-type", "text/event-stream");
    res.end("data: " + JSON.stringify(frame) + "\n\ndata: [DONE]\n\n");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const { port } = server.address() as AddressInfo;
  const args = ["--import","tsx","scripts/measure-local-load.ts","vllm",model,String(port),"--format","v1"];
  const run = () => new Promise<{code: number | string; stdout: string}>((resolve, reject) => {
    execFile(process.execPath, args, { timeout: 90_000 }, (error, stdout, stderr) => {
      if (!stdout.trim()) { reject(Error(stderr)); return; }
      resolve({ code: error?.code ?? 0, stdout });
    });
  });
  const result = await run();
  assert.equal(result.code, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.protocol, "compatible");
  assert.equal(report.warmup.index, -1);
  assert.equal(count, 9);
  assert.equal(peak, 2);
  assert.equal(report.batches[0].correct, 4);
  assert.equal(report.batches[1].completed, 4);
  assert.equal(report.batches[1].correct, 3);
  assert.doesNotMatch(result.stdout, /Calculate|extra text|local-load-fixture/);
  count = 0;
  failure = true;
  const stopped = await run();
  assert.equal(stopped.code, 1);
  assert.equal(count, 3);
  const { batches } = JSON.parse(stopped.stdout);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].planned, 4);
  assert.equal(batches[0].completed, 1);
  assert.equal(batches[0].rows.length, 2);
  assert.doesNotMatch(stopped.stdout, /diagnostic text/);
});

test("v2 uses native local requests with validated clocks, defaults, timeouts and no proxy fallback", async t => {
  const { parseLocalLoad } = await import("@/features/benchmark/local-load-import");
  let count = 0, hits = 0;
  let mode: "normal" | "timeout" | "busy" | "redirect" | "identity" | "budget" = "normal";
  const sink = createServer((_req,res) => { hits++; res.end(); });
  sink.listen(0,"127.0.0.1");
  await once(sink,"listening");
  const proxy = "http://127.0.0.1:" + (sink.address() as AddressInfo).port;
  const model = "private-service-fixture";
  const server = createServer(async (req,res) => {
    if (req.url === "/v1/models") return res.end(JSON.stringify({data:[{id:model}]}));
    assert.equal(req.url,"/v1/chat/completions");
    count++;
    if (mode === "redirect") { res.writeHead(307,{Location:proxy}); return res.end(); }
    if (mode === "busy") { res.statusCode=503; return res.end("sensitive error"); }
    if (mode === "timeout" || mode === "budget") return;
    let raw = "";
    for await (const chunk of req) raw+=chunk;
    const prompt = JSON.parse(raw).messages[1].content;
    const [a,b] = prompt.match(/[0-9]+/g).map(Number);
    const content = JSON.stringify({total:a+b});
    res.writeHead(200,{"Content-Type":"text/event-stream"});
    res.end("data: "+JSON.stringify({model:mode==="identity"?"replacement":model,choices:[{delta:{content},finish_reason:"stop"}]})+"\n\ndata: [DONE]\n\n");
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(() => {
    for (const s of [server,sink]) { s.closeAllConnections();s.close(); }
  });
  const run = (...options:string[]) => new Promise<{code:number|string; stdout:string; stderr:string}>(resolve => {
    execFile(process.execPath, ["--import","tsx","scripts/measure-local-load.ts","vllm",model,
      String((server.address() as AddressInfo).port), ...options], {
        timeout:60_000, env:{...process.env, HTTP_PROXY:proxy, http_proxy:proxy, ALL_PROXY:proxy, NODE_USE_ENV_PROXY:"1", NO_PROXY:"", no_proxy:""},
      }, (error,stdout,stderr) => resolve({code:error?.code ?? 0,stdout,stderr}));
  });
  const preview = await run("--dry-run","--rounds","2","--warmups","3");
  assert.equal(JSON.parse(preview.stdout).maxCalls,19);
  const bad = await run("--widths","5");
  assert.equal(bad.code,2);
  assert.equal(count,0);
  const good = await run("--workload","json","--widths","1,3","--rounds","2","--warmups","2");
  assert.equal(good.code,0,good.stderr);
  assert.equal(JSON.parse(good.stdout).schema,"studio.local-load.v3");
  const valid = parseLocalLoad(good.stdout);
  assert.equal(valid.schema,"studio.local-load.v2");
  assert.deepEqual(valid.warmup.map(r => r.index),[-1,-2]);
  assert.equal(valid.batches[1].width,3);
  assert.equal(valid.batches[1].rows.length,8);
  assert.equal(valid.batches.flatMap(b=>b.rows).filter(r=>r.outcome==="correct").length,16);
  assert.equal(JSON.parse(good.stdout).batches[0].metrics.end.p95,null);
  assert.equal(count,18);
  assert.doesNotMatch(good.stdout,/private-service-fixture|Return only|total"|127\.0\.0\.1/);
  for (const [selected,category] of [
    ["timeout","timeout"],["budget","budget"],["busy","busy"],["redirect","transport"],["identity","identity"],
  ] as const) {
    mode = selected;
    count = 0;
    const options = selected === "timeout" ? ["--timeout-ms","500","--deadline-ms","400"]
      : selected === "budget" ? ["--budget-ms","1000"] : [];
    const attempt = await run("--warmups","0",...options);
    assert.equal(attempt.code,1);
    assert.doesNotMatch(attempt.stdout,/sensitive error/);
    assert.equal(count,1);
    assert.equal(parseLocalLoad(attempt.stdout).batches[0].rows[0].outcome,category);
  }
  assert.equal(hits,0);
});

test("6.1 · interrupting an in-flight probe preserves the receipt and stops the next wave",
  { skip: process.platform === "win32" }, async t => {
    const { parseLocalLoad } = await import("@/features/benchmark/local-load-import");
    const model = "cancel-probe";
    let count = 0;
    let interrupt = () => {};
    const server = createServer((req,res) => {
      if (req.url === "/v1/models") return res.end(JSON.stringify({data:[{id:model}]}));
      count++;
      interrupt();
    });
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    t.after(() => { server.closeAllConnections();server.close(); });
    const result = await new Promise<{code:number|string;stdout:string}>(resolve=>{
      const probe=execFile(process.execPath,["--import","tsx","scripts/measure-local-load.ts","vllm",model,
        String((server.address() as AddressInfo).port),"--warmups","0"],{timeout:60_000},(error,stdout)=>{
        resolve({code:error?.code ?? 0,stdout});
      });
      interrupt = () => { probe.kill("SIGINT"); };
    });
    assert.equal(count,1);
    assert.equal(result.code,130);
    const report=parseLocalLoad(result.stdout);
    assert.equal(report.status,"cancelled");
    assert.deepEqual(report.batches[0].rows.map(r=>r.outcome),["cancelled"]);
  });

test("Ollama reports resident context only across matching snapshots outside the measured waves", async t=>{
  const model="synthetic:tiny";
  const native={ model, name:model, digest:"a".repeat(64), details:{ quantization_level:"Q4_K_M" } };
  let observations:number[]=[], sent=0;
  const server=createServer((req,res)=>{
    if(req.url==="/v1/models") return res.end(JSON.stringify({data:[{ id:model }]}));
    if(req.url==="/api/tags") return res.end(JSON.stringify({models:[native]}));
    if(req.url==="/api/ps") return res.end(JSON.stringify({models:[{...native,context_length:observations.shift()}]}));
    assert.equal(req.url,"/v1/chat/completions");
    sent++;
    res.writeHead(200,{"Content-Type":"text/event-stream"});
    res.end("data: "+JSON.stringify({model,choices:[{delta:{content:"3"},finish_reason:"stop"}]})+"\n\ndata: [DONE]\n\n");
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close();});
  const { promisify }=await import("node:util");
  const args=["--import","tsx","scripts/measure-local-load.ts","ollama",model,String((server.address() as AddressInfo).port)];
  for(const values of [[32768,32768,32768],[32768,32768,2048],[32768,4096,32768],[]]) {
    observations=values.slice();
    sent=0;
    const {stdout}=await promisify(execFile)(process.execPath,args,{timeout:30000});
    assert.equal(sent,9);
    assert.equal(JSON.parse(stdout).loadedContext,values.length && values.every(v=>v===32768)?32768:null);
    assert.doesNotMatch(stdout,/synthetic:tiny|context_length/);
  }
});
