// macOS only. A separate OS sandbox guards the client, not the model daemon.
// Both listeners and the deliberately disallowed destination are loopback.
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { strict as assert } from "node:assert";
import type { AddressInfo } from "node:net";

async function main() {
  if(process.platform!=="darwin") throw Error("Requires macOS sandbox-exec");
  let requests=0;
  const sink=createServer((_req,res)=>{ requests++;res.end("unexpected"); });
  sink.listen(0,"127.0.0.1");
  await once(sink,"listening");
  const port=(sink.address() as AddressInfo).port;
  const proxy="http://127.0.0.1:"+port;
  const policy='(version 1)(allow default)(deny network-outbound)(allow network-outbound (remote tcp "localhost:11434"))';
  try {
    const child=spawn("/usr/bin/sandbox-exec",["-p",policy,process.execPath,"--import","tsx",
      "scripts/private-network-probe.ts",String(port)],{
      env:{...process.env, NO_PROXY:"",no_proxy:"", http_proxy:proxy, HTTP_PROXY:proxy,
        HTTPS_PROXY:proxy,https_proxy:proxy, NODE_USE_ENV_PROXY:"1",ALL_PROXY:proxy},
      stdio:["ignore","inherit","inherit"]});
    const [code]=await once(child,"exit");
    assert.equal(code,0,"The sandboxed control and local probe must both run");
    assert.equal(requests,0,"Unexpected traffic reached the proxy");
    console.log(JSON.stringify({client:"sandbox-exec",allowedPort:11434,blockedControl:true,proxyRequests:requests}));
  } finally { sink.closeAllConnections();sink.close(); }
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
