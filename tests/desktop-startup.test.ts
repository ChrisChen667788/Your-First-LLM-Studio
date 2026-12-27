import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import test from "node:test";
import { saveInstallEvidence } from "../scripts/desktop-install-evidence.mjs";

test("failed installer keeps a bounded summary after cleanup without paths, exception text or inherited fields", async t => {
  const directory = mkdtempSync(join(tmpdir(), "studio-summary-"));
  t.after(() => rmSync(directory, { recursive:true, force:true }));
  const profile = join(directory, "private-path");
  mkdirSync(profile);
  const dmg = join(directory,"fixture");
  writeFileSync(dmg, "fixture");
  const options = { directory,profile,dmg,stage:"launch",result:18,port:3499,build:"0123456789abcdef",seconds:2,routes:0 };
  const failure = { schema:1, stage:"child-exit", port:3499, launcherExit:18, elapsedMs:535,
    spawnMs:1, firstHttpMs:-1, attempts:2, lastHttp:0, spawnError:0, childExit:43, childSignal:0 };
  writeFileSync(join(profile,"desktop-server.log"),"secret-prompt: "+profile+" EADDRINUSE");
  const json = join(profile,"desktop-startup-failure.json");
  writeFileSync(json, JSON.stringify({...failure, secret:"secret-prompt"}));
  const file = await saveInstallEvidence(options);
  writeFileSync(json,JSON.stringify({...failure,stage:"secret-prompt"}));
  const second = await saveInstallEvidence(options);
  assert.notEqual(file,second);
  assert.equal(JSON.parse(readFileSync(second,"utf8")).startup,null);
  rmSync(profile,{recursive:true});
  const text=readFileSync(file,"utf8");
  const event=JSON.parse(text);
  assert.doesNotMatch(text,/secret-prompt|private-path/);
  assert.equal(event.serverError,"EADDRINUSE");
  assert.equal(event.startup.childExit,43);
  assert.match(event.dmgSha256,/^[a-f0-9]{64}$/);
  if(process.platform!=="win32") assert.equal(statSync(file).mode & 0o077,0);
});

async function bind(socket: Server) {
  socket.listen(0,"127.0.0.1");
  await once(socket,"listening");
  const address = socket.address();
  assert.ok(address && typeof address === "object");
  return address.port;
}

test("macOS preview launcher retains early-exit evidence, rejects busy ports and survives a transient negative probe",
  {skip:process.platform!=="darwin",timeout:90000},async t=>{
    const dir=mkdtempSync(join(tmpdir(),"studio startup "));
    t.after(()=>rmSync(dir,{recursive:true,force:true}));
    const bundle=join(dir,"Studio.app","Contents");
    const launcher=join(bundle,"MacOS","start");
    const app=join(bundle,"Resources","app");
    const runtime=join(bundle,"Resources","runtime","bin");
    const profile=join(dir,"profile");
    for(const dest of [app,runtime,join(bundle,"MacOS"),profile])mkdirSync(dest,{recursive:true});
    execFileSync("/usr/bin/xcrun",["clang",'-DSTUDIO_PREVIEW_MARKER="preview-fixture.txt"',
      "-framework","AppKit","-fobjc-arc","scripts/desktop-window.m","-framework","CoreFoundation",
      "-mmacosx-version-min=13.0","scripts/desktop-launcher.c","-o",launcher]);
    symlinkSync(process.execPath,join(runtime,"node"));
    const server=join(app,"server.js");
    const portOwner=createServer();
    const port=await bind(portOwner);
    const run=()=>spawnSync(launcher,[],{stdio:"ignore",timeout:60000,
      env:{NODE_ENV:"test",HOME:dir,PATH:"/usr/bin:/bin",FIRST_LLM_STUDIO_NO_BROWSER:"1",FIRST_LLM_PREVIEW_DATA_DIR:profile,
        FIRST_LLM_STUDIO_PORT:String(port)}});
    const summary=(name:string)=>JSON.parse(readFileSync(join(profile,"desktop-startup-"+name+".json"),"utf8"));
    try {
      assert.equal(run().status,19);
      assert.equal(summary("failure").stage,"port");
      const dmg=join(dir,"local-asset.dmg");
      writeFileSync(dmg,"fixture");
      const temporary=join(dir,"temporary");
      mkdirSync(temporary);
      const receipts=join(dir,"checks");
      const blocked=spawnSync("/bin/bash",["scripts/test-desktop-install.sh",dmg],{
        env:{NODE_ENV:"test",PATH:process.env.PATH,HOME:dir,TMPDIR:temporary,FIRST_LLM_DESKTOP_REPORT_DIR:receipts,
          FIRST_LLM_DESKTOP_VERIFY_PORT:String(port)},encoding:"utf8",timeout:20000});
      assert.equal(blocked.status,2,blocked.stderr);
      assert.deepEqual(readdirSync(temporary),[]);
      const receipt=JSON.parse(readFileSync(blocked.stdout.trim(),"utf8"));
      assert.equal(receipt.exitCode,2);
      assert.equal(receipt.stage,"port");
      assert.equal(receipt.startup,null);
    } finally { await new Promise<void>(resolve=>portOwner.close(()=>resolve())); }
    writeFileSync(server,"process.exit(43)");
    assert.equal(run().status,18);
    const failed=summary("failure");
    assert.equal(failed.stage,"child-exit");
    assert.equal(failed.childExit,43);
    assert.equal(failed.launcherExit,18);
    // A 200 followed by a 503 previously aborted startup. A redirect cannot count
    // toward readiness, and only the final two consecutive 200s should pass.
    writeFileSync(server,`
      const replies=[200,503,302,200,200];
      const server=require('node:http').createServer((req,res)=>{
        res.writeHead(replies.shift(), {Connection:'close'}); res.end('marker');
        if(!replies.length)server.close();
      });
      const keepAlive=setTimeout(()=>process.exit(0),20000);
      server.on("close",()=>{clearTimeout(keepAlive);setTimeout(()=>process.exit(0),2000)});
      server.listen(Number(process.env.PORT),'127.0.0.1');
    `);
    const result=run();
    assert.equal(result.status,0,JSON.stringify(summary("failure")));
    const ready=summary("ready");
    assert.equal(ready.stage,"ready");
    assert.equal(ready.lastHttp,200);
    assert.ok(ready.attempts>=5);
    assert.ok(ready.elapsedMs>=ready.firstHttpMs && ready.firstHttpMs>=ready.spawnMs);
    assert.deepEqual(summary("failure"),failed);
  });
