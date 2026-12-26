import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";

async function port(t:TestContext,handler?:RequestListener) {
  const server=createServer(handler);
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const {port}=server.address() as {port:number};
  if (handler) t.after(()=>{ server.close(); server.closeAllConnections(); });
  else {
    server.close();
    await once(server,"close");
  }
  return String(port);
}

function fixture(t: TestContext) {
  const root=realpathSync(mkdtempSync(join(tmpdir(),"local web & 选型 ")));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  mkdirSync(join(root,"scripts"));
  mkdirSync(join(root,"lib","agent"),{recursive:true});
  const shared=join("lib","agent","local-data-root.mjs");
  copyFileSync(shared,join(root,shared));
  for (const name of ["doctor-local.mjs","start-web-local.mjs","recover-upgrade-history.mjs","run-next.sh"])
    copyFileSync(join("scripts",name),join(root,"scripts",name));
  const bin=join(root,"node_modules","next","dist","bin");
  mkdirSync(bin,{recursive:true});
  // Only the fixture child reports its own flags here. Never run the user's
  // development server, inspect credentials or depend on an active model.
  const cli=join(bin,"next");
  writeFileSync(cli,`
    (async () => {
      const e=process.env;
      const probe=e.TEST_LISTENER && await (await fetch("http://127.0.0.1:"+e.TEST_LISTENER+"/v1/models")).text();
      console.log(JSON.stringify({
        args:process.argv.slice(2),cwd:process.cwd(),host:e.FIRST_LLM_WEB_HOST,port:e.PORT,
        dist:e.NEXT_DIST_DIR,data:e.LOCAL_AGENT_DATA_DIR,bypass:e.NO_PROXY,lower:e.no_proxy,
        loaded:e.TEST_FROM_DOTENV===undefined ? false : true,probe,
      }));
      process.exitCode=Number(e.TEST_EXIT || 0);
    })();
  `);
  writeFileSync(join(root,".env.local"),"TEST_FROM_DOTENV=never-print-this\nFIRST_LLM_WEB_HOST=0.0.0.0\nNEXT_DIST_DIR=public\n");
  writeFileSync(join(root,"tsconfig.json"),'{"preserve":true}');
  async function run(port:string,args:string[]=[],overrides:Record<string,string>={}) {
    const child=spawn(process.execPath,[join(root,"scripts","start-web-local.mjs"),...args],{
      cwd:tmpdir(),
      env:{
        NODE_ENV:"test",PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,LANG:"en",PORT:port,
        LOCAL_AGENT_DATA_DIR:join(root,"state"),FIRST_LLM_WEB_HOST:"0.0.0.0",
        LOCAL_AGENT_BASE_URL:"https://never-print-this.invalid/v1",...overrides,
      },
      stdio:["ignore","pipe","pipe"],
    });
    const output:Buffer[]=[];
    child.stdout.on("data",chunk=>output.push(chunk));
    child.stderr.on("data",chunk=>output.push(chunk));
    const [code]=await once(child,"close");
    const text=Buffer.concat(output).toString("utf8");
    assert.doesNotMatch(text,/never-print-this/);
    const payload=text.split(/\r?\n/u).find(line=>line.startsWith("{"));
    return {code,text,options:payload && JSON.parse(payload)};
  }
  return {root,cli,run};
}

test("launcher pins the host, bypasses a proxy for local requests and preserves paths with shell characters",async t=>{
  const {run,root}=fixture(t);
  const requests:string[]=[];
  const service=await port(t,(req,res)=>{requests.push(req.url!);res.end("local");});
  const proxy=await port(t,(_,res)=>{requests.push("proxy");res.end("proxy");});
  const data=join(root,"data & 外置盘");
  const selected=await port(t);
  const {code,text,options}=await run(service,["--lang","zh","--port",selected,"--data-dir",data],{
    TEST_LISTENER:service,HTTP_PROXY:"http://127.0.0.1:"+proxy,NO_PROXY:"example.invalid",
  });
  assert.equal(code,0,text);
  assert.ok(text.includes("就绪后打开 http://127.0.0.1:"+selected+"/benchmarks/upgrade"));
  assert.deepEqual(options.args,["dev","-H","127.0.0.1","-p",selected]);
  assert.equal(options.cwd,root);
  assert.equal(options.port,selected);
  assert.equal(options.host,"127.0.0.1");
  assert.equal(options.dist,".next-local-dev");
  assert.equal(options.data,data);
  assert.equal(options.loaded,false);
  assert.equal(options.lower,options.bypass);
  for (const name of ["example.invalid","localhost","127.0.0.1","[::1]","::1"])
    assert.ok(options.bypass.split(",").includes(name));
  assert.equal(options.probe,"local");
  assert.deepEqual(requests,["/v1/models"]);
  assert.equal(readFileSync(join(root,"tsconfig.json"),"utf8"),'{"preserve":true}');
});

test("launcher honors process overrides and passes the Next exit code through",async t=>{
  const {run,root}=fixture(t);
  const selected=await port(t);
  const {code,options}=await run(selected,[],{NEXT_DEV_DIST_DIR:".next-dev",TEST_EXIT:"7"});
  assert.equal(code,7);
  assert.equal(options.port,selected);
  assert.equal(options.data,join(root,"state"));
  assert.equal(options.dist,".next-dev");
});

test("launcher refuses a busy port, unsafe paths, arbitrary arguments or missing dependencies before starting Next",async t=>{
  const {run,root,cli}=fixture(t);
  const selected=await port(t);
  const busy=await port(t,(_,res)=>res.end());
  for (const result of [
    await run(busy),
    await run(selected,["--data-dir",join(root,"public","history")]),
    await run(selected,["--data-dir",join(root,".next-local-dev","history")]),
    await run(selected,["--data-dir",join(root,".next-build","history")]),
    await run(selected,["--data-dir",join(root,"custom-build","history")],{NEXT_BUILD_DIST_DIR:"custom-build"}),
    await run(selected,[],{NEXT_DIST_DIR:"../public"}),
    await run(selected,[],{NEXT_DIST_DIR:".next-build"}),
  ]) {
    assert.equal(result.code,1,result.text);
    assert.equal(result.options,undefined);
  }
  assert.equal((await run("65536")).code,2);
  assert.equal((await run(selected,["--host","0.0.0.0"])).code,2);
  rmSync(cli);
  const missing=await run(selected);
  assert.equal(missing.code,1);
  assert.match(missing.text,/npm ci/);
});

// Run the actual entry points, substituting only the version string or OS
// reported to them. These checks do not attest to another machine or binary.
function simulatedRuntime(root: string, version: string) {
  const preload = join(root, "simulate.cjs");
  writeFileSync(preload, `
    Object.defineProperty(process.versions, "node", {value:${JSON.stringify(version)}});
    Object.defineProperty(process, "platform", {value:"linux"});
  `);
  return {
    NODE_ENV:"test" as const, LANG:"en", HOME:root, PATH:process.env.PATH, NODE22_BIN:process.execPath,
    NODE_OPTIONS:"--import=" + pathToFileURL(preload).href,
  };
}

test("simulated Node 22.12 is stopped at all startup and recovery entry points and 22.13 launches the same checked path",
  {skip:process.platform==="win32"}, async t => {
    const {root}=fixture(t);
    const selected=await port(t);
    const data=join(root,"本机 ①", "data");
    const scripts=join(root,"scripts");
    for (const version of ["22.12.0","22.13.0"]) {
      const env={...simulatedRuntime(root,version), LOCAL_AGENT_DATA_DIR:data};
      const run=(script:string,args:string[]=[]) => spawnSync(script.endsWith(".sh") ? "bash" : process.execPath,
        [join(scripts,script),...args], {cwd:tmpdir(),encoding:"utf8",env});
      const doctor=run("doctor-local.mjs",["--port",selected,"--json"]);
      const report=JSON.parse(doctor.stdout);
      assert.equal(report.canStartWeb,version==="22.13.0");
      assert.equal(report.storageSource,"environment");
      assert.ok(!doctor.stdout.includes(data));
      const web=run("start-web-local.mjs",["--port",selected]);
      const bash=run("run-next.sh",["dev",selected]);
      for (const result of [web,bash]) {
        if (version==="22.12.0") {
          assert.equal(result.status,1,result.stderr);
          assert.match(result.stderr,/22\.13/);
          assert.ok(!result.stdout.includes(data));
        } else {
          assert.equal(result.status,0,result.stderr);
          assert.equal(JSON.parse(result.stdout.trim().split("\n").at(-1)!).data,data);
        }
      }
      if (version==="22.12.0") assert.match(run("recover-upgrade-history.mjs",["--restore"]).stderr,/22\.13/);
    }
  });

test("simulated Linux keeps one legacy store and stops all entry points on two histories until explicitly selected",
  {skip:process.platform==="win32"},async t=>{
    const {root}=fixture(t);
    const selected=await port(t);
    const suffix=join("local-agent-lab","observability");
    const old=join(root,"Library","Application Support",suffix), current=join(root,".local","share",suffix);
    mkdirSync(old,{recursive:true});
    mkdirSync(current,{recursive:true});
    const name="benchmark-upgrades-v1.json";
    writeFileSync(join(old,name),"legacy");
    const env=simulatedRuntime(root,process.versions.node);
    const run=(file:string,...args:string[])=>spawnSync(file.endsWith(".sh")?"bash":process.execPath,
      [join(root,"scripts",file),...args],{cwd:tmpdir(),env,encoding:"utf8"});
    const report=(...args:string[])=>JSON.parse(run("doctor-local.mjs","--json","--port",selected,...args).stdout);
    const web=(...args:string[])=>run("start-web-local.mjs","--port",selected,...args);
    const preview=report();
    assert.equal(preview.storageSource,"legacy");
    assert.ok(!JSON.stringify(preview).includes(root));
    const legacy=web();
    assert.equal(legacy.status,0,legacy.stderr);
    assert.match(legacy.stdout,/previous data directory/i);
    assert.equal(JSON.parse(legacy.stdout.trim().split("\n").at(-1)!).data,old);
    writeFileSync(join(current,name),"current");
    assert.equal(report().canStartWeb,false);
    for(const result of [web(),run("run-next.sh","dev",selected),run("recover-upgrade-history.mjs","--restore")]){
      assert.equal(result.status,1,result.stderr);
      assert.match(result.stderr,/Both data directories/);
      assert.ok(!result.stderr.includes(root));
    }
    assert.equal(report("--data-dir",current).storageSource,"argument");
    const chosen=web("--data-dir",current);
    assert.equal(JSON.parse(chosen.stdout.trim().split("\n").at(-1)!).data,current);
    assert.equal(readFileSync(join(old,name),"utf8"),"legacy");
    assert.equal(readFileSync(join(current,name),"utf8"),"current");
  });

test("doctor and both web launchers keep answers out of public files and disposable build output",
  {skip:process.platform==="win32"}, async t=>{
    const {root}=fixture(t);
    const selected=await port(t);
    for(const leaf of ["public",".next-local-dev","custom-build"]){
      const env={NODE_ENV:"test" as const,PATH:process.env.PATH,NODE22_BIN:process.execPath,LANG:"en",NEXT_BUILD_DIST_DIR:"custom-build",
        LOCAL_AGENT_DATA_DIR:join(root,leaf,"answers")};
      for(const file of ["doctor-local.mjs","start-web-local.mjs","run-next.sh"]){
        const bash=file.endsWith(".sh");
        const result=spawnSync(bash?"bash":process.execPath,
          [join(root,"scripts",file),bash?"dev":"--port",selected],{cwd:tmpdir(),env,encoding:"utf8"});
        assert.equal(result.status,1,file+" "+leaf+" "+result.stderr);
        assert.match(result.stderr+result.stdout,/public/);
        assert.ok(!result.stdout.includes(root));
      }
    }
  });
