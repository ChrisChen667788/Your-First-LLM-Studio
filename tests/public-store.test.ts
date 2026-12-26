import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, linkSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { GET, POST } from "@/app/api/benchmarks/public-packs/route";
import { publicShards } from "@/features/benchmark/public-catalog";
import { checkPin, PublicPackError } from "@/features/benchmark/public-store-http";
import {
  importPublicPack, installPublicPack, publicPackStatus, withPublicFiles, packFailure, removePublicPack,
} from "@/features/benchmark/public-store";
import type { PublicShard } from "@/features/benchmark/public-catalog";

const signal = new AbortController().signal;
const payload = "日本語\nEvaluation\n";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const fixtureShard = { ...publicShards[0], bytes: Buffer.byteLength(payload), sha256: sha(payload) };
const install = (s: PublicShard = fixtureShard) => installPublicPack(s, signal);
const failure = (code: string) => (e: unknown) => e instanceof PublicPackError && e.code === code;
const rawRequest = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request("http://localhost/api/benchmarks/public-packs", {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
  }));

const context = { "x-studio-context": sha("local project") };
async function operationHeaders(operation: string, id: string, extra: Record<string,string>={}) {
  const review = await rawRequest({action:"review",operation,id}, {...context,...extra});
  return {...context, "x-studio-operation": (await review.json()).id ?? ""};
}
async function request(body: unknown, headers: Record<string,string>={}) {
  const data = body as {action:string;id:string};
  if(data.action==="install" && !Object.keys(headers).length && data.id===fixtureShard.id && Object.keys(data).length===2)
    headers=await operationHeaders("install",data.id);
  return rawRequest(body,headers);
}

function isolate(t: TestContext) {
  const root = mkdtempSync(path.join(os.tmpdir(), "public-pack-"));
  const folder = path.join(root, "public-packs-v1");
  const savedFetch = globalThis.fetch;
  const env = ["LOCAL_AGENT_DATA_DIR", "FIRST_LLM_PUBLIC_PACKS_DIR", "FIRST_LLM_OPERATOR_TOKEN", "FIRST_LLM_WEB_HOST"].map(
    k => [k, process.env[k]] as const);
  process.env.FIRST_LLM_PUBLIC_PACKS_DIR = root;
  process.env.LOCAL_AGENT_DATA_DIR = root;
  delete process.env.FIRST_LLM_OPERATOR_TOKEN;
  delete process.env.FIRST_LLM_WEB_HOST;
  const unexpected = t.mock.fn(async (): Promise<Response> => { throw new Error("Unexpected network access"); });
  globalThis.fetch = unexpected;
  t.after(() => {
    globalThis.fetch = savedFetch;
    for (const [key, value] of env) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(root, { recursive: true, force: true });
  });
  return { root, folder, unexpected };
}

test("status stays offline, uses no storage on first view, and the mutation API accepts only registered IDs", async t => {
  const { folder, unexpected } = isolate(t);
  publicShards.forEach(checkPin);
  const body = { action: "install", id: fixtureShard.id };
  assert.deepEqual(await (await GET()).json(), { installed: [], damaged: [], partial: {}, busy: [] });
  assert.equal((await request(body, { "sec-fetch-site": "cross-site" })).status, 401);
  assert.equal((await request(body, { "content-type": "text/plain" })).status, 415);
  assert.equal((await request({ ...body, url: "https://example.org" })).status, 400);
  assert.equal((await request({ ...body, id: "../other" })).status, 404);
  assert.equal((await request({ ...body, id: "x".repeat(4096) })).status, 413);
  assert.equal((await request({ ...body, action: "verify" })).status, 404);
  process.env.FIRST_LLM_OPERATOR_TOKEN = "unit-test";
  assert.equal((await request(body)).status, 401);
  assert.equal(existsSync(folder), false);
  assert.equal(unexpected.mock.callCount(), 0);
});

test("a sample rejects unknown, unpaired or oversized inputs before reading local files", async t => {
  const { unexpected } = isolate(t);
  const input = { action: "sample", ids: [fixtureShard.id], count: 5, seed: "hello" };
  for (const patch of [{ count: 0 }, { count: 101 }, { count: 1.1 }, { seed: "" }, { seed: "a".repeat(81) },
    { subject: ["math"] }, { ids: [] }, { ids: [fixtureShard.id, fixtureShard.id] },
    { ids: [fixtureShard.id, publicShards.find(s => s.family !== fixtureShard.family)!.id] }])
    assert.equal((await request({ ...input, ...patch })).status, 400);
  assert.equal((await request(input)).status, 404);
  assert.equal(unexpected.mock.callCount(), 0);
});

test("explicit metadata lookup pins commit, byte count and license without sending local content", async t => {
  isolate(t);
  const { id, repo, bytes, file, revision, license } = publicShards[0];
  const meta = { id: repo, sha: revision, gated: false, siblings: [{ rfilename: file, size: bytes }], cardData: { license } };
  const body = { action: "metadata", id };
  for (const patch of [null, { sha: "latest" }, { gated: true }, { cardData: {} }, { siblings: [] }]) {
    const fetcher = t.mock.fn(async (url: URL, init?: RequestInit) => Response.json({ ...meta, ...patch }));
    globalThis.fetch = fetcher as unknown as typeof fetch;
    const result = await request(body);
    const [url, init] = fetcher.mock.calls[0].arguments;
    assert.equal(String(url), `https://huggingface.co/api/datasets/${repo}/revision/${revision}?blobs=true`);
    assert.equal(init!.redirect, "manual");
    assert.equal(init!.credentials, "omit");
    assert.equal(init!.body, undefined);
    assert.equal(result.status, patch ? 409 : 200);
    assert.deepEqual((await result.json()).ok, patch ? undefined : true);
  }
});

test("HTTP denial, throttling and redirects fail with stable codes and never echo provider details", async t => {
  isolate(t);
  const body = { action: "install", id: fixtureShard.id };
  for (const [status, code] of [[401, "denied"], [403, "denied"], [429, "rate_limited"], [502, "upstream"]] as const) {
    globalThis.fetch = async () => new Response("private body", { status });
    const result = await request(body);
    const data = await result.json();
    assert.equal(data.code, code);
    assert.doesNotMatch(JSON.stringify(data), /private body|http:|https:/);
  }
  for (const location of ["http://huggingface.co/x", "https://127.0.0.1/", "https://example.org/test", "/datasets/other"]) {
    const fake = t.mock.fn(async () => new Response(null, { status: 307, headers: { location } }));
    globalThis.fetch = fake;
    assert.equal((await (await request(body)).json()).code, "denied");
    assert.equal(fake.mock.callCount(), 1);
  }
});

test("coalesced installs, offline reuse, verified local reads and isolated removal", async t => {
  const { folder, unexpected } = isolate(t);
  const fetcher = t.mock.fn(async () => new Response(payload));
  globalThis.fetch = fetcher;
  const [first, second] = await Promise.all([install(), install()]);
  assert.deepEqual(first, second);
  assert.equal(first.cached, false);
  assert.equal(fetcher.mock.callCount(), 1);
  const next = { ...fixtureShard, id: "next", revision: "c".repeat(40) };
  await install(next);
  globalThis.fetch = unexpected;
  assert.equal((await install()).cached, true);
  assert.equal(readdirSync(folder).length, 2);
  await withPublicFiles([fixtureShard, next], async ([file]) => {
    assert.equal(readFileSync(file.path, "utf8"), payload);
    await assert.rejects(removePublicPack(fixtureShard), e => packFailure(e).code === "busy");
  });
  await removePublicPack(fixtureShard);
  await removePublicPack(fixtureShard);
  assert.deepEqual((await publicPackStatus([fixtureShard, next])).installed, ["next"]);
  assert.equal(unexpected.mock.callCount(), 0);
});

test("an interrupted download resumes at the verified byte boundary, not a character offset", async t => {
  isolate(t);
  const bytes = Buffer.from(payload);
  globalThis.fetch = async () => new Response(bytes.subarray(0, 4));
  await assert.rejects(install(), failure("upstream"));
  assert.deepEqual((await publicPackStatus([fixtureShard])).partial, { [fixtureShard.id]: 4 });
  let range: string | null = null;
  globalThis.fetch = async (_url, init) => {
    range = new Headers(init?.headers).get("range");
    return new Response(bytes.subarray(4), { status: 206, headers: { "content-range": `bytes 4-${bytes.length-1}/${bytes.length}` } });
  };
  assert.equal((await install()).resumedBytes, 4);
  assert.equal(range, "bytes=4-");
  assert.deepEqual((await publicPackStatus([fixtureShard])).partial, {});
});

test("a mismatched range restarts safely, and an origin ignoring Range never doubles the prefix", async t => {
  isolate(t);
  globalThis.fetch = async () => new Response("start");
  await assert.rejects(install(), failure("upstream"));
  globalThis.fetch = async () => new Response("incorrect", { status: 206, headers: { "content-range": "bytes 6-14/15" } });
  await assert.rejects(install(), failure("resume_mismatch"));
  assert.deepEqual((await publicPackStatus([fixtureShard])).partial, {});
  globalThis.fetch = async () => new Response("start");
  await assert.rejects(install(), failure("upstream"));
  globalThis.fetch = async () => new Response(payload);
  assert.equal((await install()).resumedBytes, 0);
  assert.deepEqual((await publicPackStatus([fixtureShard])).installed, [fixtureShard.id]);
});

test("checksum, size and revision drift leave the original intact; replacing a corrupt file repairs just that subset", async t => {
  const { folder } = isolate(t);
  globalThis.fetch = async () => new Response(payload);
  await install();
  const next = { ...fixtureShard, revision: "d".repeat(40) };
  for (const text of [payload + "!", payload.replace("E", "e")]) {
    globalThis.fetch = async () => new Response(text);
    await assert.rejects(install(next), failure("integrity"));
    assert.equal(readdirSync(folder).length, 1);
  }
  globalThis.fetch = async () => new Response(payload, { headers: { "x-repo-commit": "main" } });
  await assert.rejects(install(next), failure("metadata_mismatch"));
  const file = path.join(folder, readdirSync(folder)[0]);
  assert.equal(readFileSync(file, "utf8"), payload);
  writeFileSync(file, payload.replace("E", "e"));
  assert.deepEqual((await publicPackStatus([fixtureShard])).damaged, [fixtureShard.id]);
  await assert.rejects(withPublicFiles([fixtureShard], async () => true), failure("damaged"));
  globalThis.fetch = async () => new Response(payload);
  assert.equal((await install()).cached, false);
  assert.equal(readFileSync(file, "utf8"), payload);
});

test("operator-selected missing storage stays missing and neither hard nor symbolic links can become download targets", async t => {
  const { root, folder, unexpected } = isolate(t);
  const missing = path.join(root, "external");
  process.env.FIRST_LLM_PUBLIC_PACKS_DIR = missing;
  await assert.rejects(install(), e => packFailure(e).code === "storage_unavailable");
  assert.equal(existsSync(missing), false);
  assert.equal(unexpected.mock.callCount(), 0);
  assert.equal(packFailure({ code: "ENOSPC" }).status, 507);
  process.env.FIRST_LLM_PUBLIC_PACKS_DIR = root;
  process.env.LOCAL_AGENT_DATA_DIR = root;
  globalThis.fetch = async () => new Response("data");
  await assert.rejects(install(), failure("upstream"));
  const partial = path.join(folder, readdirSync(folder)[0]);
  const protectedFile = path.join(root, "untouched");
  writeFileSync(protectedFile, "untouched");
  for (const link of [linkSync, symlinkSync]) {
    rmSync(partial);
    link(protectedFile, partial);
    await assert.rejects(install(), failure("storage_unavailable"));
    assert.equal(readFileSync(protectedFile, "utf8"), "untouched");
  }
});

test("same-origin binary uploads are size-limited and never pass arbitrary local files to a parser", async t => {
  const { folder, unexpected } = isolate(t);
  const upload = async (origin: string, data: string, extra: Record<string, string> = {}) =>
    POST(new Request("http://localhost/api/benchmarks/public-packs?id=" + fixtureShard.id, {
      method: "POST", headers: { origin, "content-type": "application/octet-stream", ...await operationHeaders("import",fixtureShard.id), ...extra }, body: data,
    }));
  assert.equal((await upload("https://example.org", payload)).status, 401);
  assert.equal((await upload("http://localhost", payload, { "content-length": "123456789" })).status, 413);
  assert.equal((await upload("http://localhost", payload)).status, 422);
  assert.deepEqual(readdirSync(folder), []);
  assert.equal(unexpected.mock.callCount(), 0);
});

test("a bad import preserves both the resumable prefix and any already installed copy", async t => {
  const { unexpected } = isolate(t);
  globalThis.fetch = async () => new Response("start");
  await assert.rejects(install(), failure("upstream"));
  globalThis.fetch = unexpected;
  const upload = (text: string) => importPublicPack(fixtureShard, new Response(text).body!);
  await assert.rejects(upload("short"), failure("integrity"));
  await assert.rejects(upload(payload + "extra"), e => e instanceof PublicPackError && e.status === 413);
  await assert.rejects(upload(payload.replace("E", "e")), failure("integrity"));
  assert.deepEqual((await publicPackStatus([fixtureShard])).partial, { [fixtureShard.id]: 5 });
  assert.equal((await upload(payload)).cached, false);
  assert.equal((await upload(payload)).cached, true);
  await assert.rejects(upload(payload.replace("E", "e")), failure("integrity"));
  assert.deepEqual(await publicPackStatus([fixtureShard]), { installed: [fixtureShard.id], damaged: [], busy: [], partial: {} });
  assert.equal(unexpected.mock.callCount(), 0);
});

test("a temporary connection failure retries only once, even with multiple waiters", async t => {
  isolate(t);
  let count = 0;
  globalThis.fetch = async () => {
    if (!count++) throw Error("transient");
    return new Response(payload);
  };
  const one = install(), two = install();
  assert.deepEqual((await publicPackStatus([fixtureShard])).busy, [fixtureShard.id]);
  await assert.rejects(removePublicPack(fixtureShard), e => packFailure(e).code === "busy");
  assert.deepEqual(await one, await two);
  assert.equal(count, 2);
  assert.deepEqual((await publicPackStatus([fixtureShard])).busy, []);
});

test("a failed request releases the lock for a later attempt; a stale transfer never masks an error", async t => {
  isolate(t);
  const fetcher = t.mock.fn(async () => new Response(null, { status: 429 }));
  globalThis.fetch = fetcher;
  const first = await Promise.allSettled([install(), install()]);
  assert.ok(first.every(v => v.status === "rejected" && failure("rate_limited")(v.reason)));
  assert.equal(fetcher.mock.callCount(), 1);
  globalThis.fetch = async () => new Response(payload);
  assert.equal((await install()).cached, false);
});

test("middleware only delegates large files to the exact same-origin streaming route", async () => {
  const { NextRequest } = await import("next/server");
  const { middleware } = await import("@/middleware");
  const large = publicShards.find(s => s.bytes > 8 * 1024 * 1024)!;
  const host = "127.0.0.1:3011";
  const origin = "http://" + host;
  const root = "/api/benchmarks/public-packs?id=" + large.id;
  const send = (headers: Record<string, string>, url = root) => middleware(new NextRequest(origin + url, {
    method: "POST", headers: { host, origin, "content-type": "application/octet-stream",
      "content-length": String(large.bytes), ...headers },
  }));
  assert.equal((await send({})).headers.get("x-middleware-next"), "1");
  assert.equal((await send({ origin: "http://localhost:3011" })).status, 403);
  assert.equal((await send({ "content-encoding": "gzip" })).status, 400);
  assert.equal((await send({ "content-length": String(large.bytes + 1) })).status, 413);
  assert.equal((await send({}, root + "&id=x")).status, 400);
  assert.equal((await send({ "content-type": "application/json" })).status, 413);
  assert.equal((await send({}, "/api/benchmarks/upgrade")).status, 413);
});

test("a disk with no remaining blocks refuses a new download before any network transfer", async t => {
  const { unexpected } = isolate(t);
  const origin = fs.statfsSync;
  const disk = t.mock.method(fs, "statfsSync", (dir: string) => ({ ...origin(dir), bavail: 0 }));
  try {
    const result = await request({ action: "install", id: fixtureShard.id });
    assert.equal(result.status, 507);
    assert.equal((await result.json()).code, "no_space");
  } finally { disk.mock.restore(); }
  assert.equal(unexpected.mock.callCount(), 0);
});

test("a missing cache mount mid-transfer cannot create a replacement cache tree", async t => {
  const { folder, root } = isolate(t);
  const removed = path.join(root, "old-volume");
  globalThis.fetch = async () => {
    fs.renameSync(folder, removed);
    return new Response(payload);
  };
  await assert.rejects(install(), e => packFailure(e).code === "storage_unavailable");
  assert.equal(existsSync(folder), false);
  assert.ok(!readdirSync(removed).some(name => name.endsWith(".jsonl")));
  fs.renameSync(removed, folder);
  globalThis.fetch = async () => new Response(payload);
  assert.equal((await install()).cached, false);
});
