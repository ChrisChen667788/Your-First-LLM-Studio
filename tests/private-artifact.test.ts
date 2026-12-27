import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync,readFileSync,symlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import path from "node:path";
import {installModelFixture} from "./fixtures/ollama-files";
import {verifyPrivateFiles} from "@/features/benchmark/private-artifact";
import {describeRecoveryTargets} from "@/features/benchmark/upgrade-recovery";
import {privateLoopback} from "@/features/runtime/private-loopback";
import type {ResolvedTarget} from "@/lib/agent/types";

test("private loopback denies every alternate destination or transport before connecting",async()=>{
  for(const url of ["https://127.0.0.1:11434/v1/chat/completions","http://localhost:11434/v1/chat/completions",
    "http://127.0.0.1:1234/v1/chat/completions","http://127.0.0.1:11434/v1/chat/completions?next=1",
    "http://127.0.0.1:4000/v1/models","http://127.0.0.1:11434/api/pull"]) {
    await assert.rejects(privateLoopback(url,{method:"POST",body:"synthetic"}),/LOCAL_SCOPE/);
  }
});
test("MLX private dispatch rechecks weights and templates at the same path, even for same-size replacements",async t=>{
  const root=mkdtempSync(path.join(tmpdir(),"studio-mlx-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,"model.safetensors"), template=path.join(root,"tokenizer.json");
  writeFileSync(file,"aaa"); writeFileSync(template,"bbb");
  const target={sourcePath:root,artifactRevision:"ref",id:"fixture",runtimeFingerprint:"runtime"} as ResolvedTarget;
  const [frozen]=describeRecoveryTargets([target]);
  await verifyPrivateFiles(target,frozen);
  await assert.rejects(verifyPrivateFiles(target),/ARTIFACT/);
  writeFileSync(file,"ccc");
  await assert.rejects(verifyPrivateFiles(target,frozen),/ARTIFACT/);
  writeFileSync(file,"aaa");
  writeFileSync(template,"ddd");
  await assert.rejects(verifyPrivateFiles(target,frozen),/ARTIFACT/);
});

test("an Ollama manifest cannot authorize a changed config, missing template or linked blob", async t => {
  const root = mkdtempSync(path.join(tmpdir(), "studio-ollama-"));
  const prior = process.env.OLLAMA_MODELS;
  t.after(() => {
    if (prior === undefined) delete process.env.OLLAMA_MODELS;
    else process.env.OLLAMA_MODELS = prior;
    rmSync(root, {recursive:true, force:true});
  });
  process.env.OLLAMA_MODELS = root;
  const { digest, weights } = installModelFixture(root, "fixture");
  const target = { runtimeOwnership:"user-managed", artifactRevision:digest,
    resolvedModel:"fixture:tiny" } as ResolvedTarget;
  const filename = path.join(root, "manifests/registry.ollama.ai/library/fixture/tiny");
  const manifest = JSON.parse(readFileSync(filename, "utf8"));
  const blob = (hash:string) => path.join(root,"blobs",hash.replace(":","-"));
  await verifyPrivateFiles(target);
  writeFileSync(blob(manifest.config.digest), "[]");
  await assert.rejects(verifyPrivateFiles(target), /LOCAL_SCOPE_BLOCKED:ARTIFACT/);
  installModelFixture(root, "fixture");
  rmSync(blob(manifest.layers[1].digest));
  await assert.rejects(verifyPrivateFiles(target), /LOCAL_SCOPE_BLOCKED:ARTIFACT/);
  installModelFixture(root, "fixture");
  const other = path.join(root, "linked");
  writeFileSync(other, readFileSync(weights));
  rmSync(weights);
  symlinkSync(other, weights);
  await assert.rejects(verifyPrivateFiles(target), /LOCAL_SCOPE_BLOCKED:ARTIFACT/);
  rmSync(weights);
  installModelFixture(root, "fixture");
  writeFileSync(filename, JSON.stringify(manifest) + "\n");
  await assert.rejects(verifyPrivateFiles(target), /LOCAL_SCOPE_BLOCKED:ARTIFACT/);
});
