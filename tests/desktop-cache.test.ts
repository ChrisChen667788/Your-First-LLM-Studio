import test from "node:test";
import assert from "node:assert/strict";
import { desktopServerSource } from "../scripts/desktop-interface.mjs";

test("the signed desktop bundle uses memory for page regeneration and bypasses the image disk cache",()=>{
  const config={experimental:{isrFlushToDisk:true,other:true},images:{unoptimized:false},data:"$&"};
  const source="const nextConfig = "+JSON.stringify(config)+"\nstart(nextConfig)";
  const patched=desktopServerSource(source);
  assert.deepEqual(JSON.parse(patched.split("\n")[0].slice("const nextConfig = ".length)),{
    experimental:{isrFlushToDisk:false,other:true},images:{unoptimized:true},data:"$&"
  });
  assert.equal(desktopServerSource(patched),patched);
  assert.ok(patched.endsWith("\nstart(nextConfig)"));
  for(const bad of ["",source+"\n"+source,"const nextConfig = {}"])assert.throws(()=>desktopServerSource(bad));
});
