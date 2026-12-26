import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";

const directory = mkdtempSync(path.join(os.tmpdir(), "retrieval-index-"));
const previousDirectory = process.env.LOCAL_AGENT_DATA_DIR;
const previousKeys = process.env.FIRST_LLM_RETRIEVAL_DATASET_KEYS;
process.env.LOCAL_AGENT_DATA_DIR = directory;
const snapshotFile = path.join(directory, "knowledge-base-snapshot.json");
const alphaKey = "alpha-index-local-test-key";
const alphaReadKey = "alpha-read-local-test-key";
const betaKey = "beta-index-local-test-key";
let store: typeof import("@/lib/agent/retrieval-store");
let index: typeof import("@/lib/agent/knowledge-index");
let routes: typeof import("@/app/api/retrieval/route");
let queries: typeof import("@/app/api/retrieval/query/route");
let aliases: typeof import("@/app/api/admin/knowledge-base/route");
let queryAlias: typeof import("@/app/api/admin/knowledge-base/query/route");
let vectors: typeof import("@/lib/agent/retrieval-vector-store");

before(async () => {
  store = await import("@/lib/agent/retrieval-store");
  index = await import("@/lib/agent/knowledge-index");
  routes = await import("@/app/api/retrieval/route");
  queries = await import("@/app/api/retrieval/query/route");
  aliases = await import("@/app/api/admin/knowledge-base/route");
  queryAlias = await import("@/app/api/admin/knowledge-base/query/route");
  vectors = await import("@/lib/agent/retrieval-vector-store");
});

beforeEach(() => {
  rmSync(directory, { force: true, recursive: true });
  mkdirSync(directory, { recursive: true });
  delete process.env.FIRST_LLM_RETRIEVAL_DATASET_KEYS;
});

after(() => {
  rmSync(directory, { force: true, recursive: true });
  if (previousDirectory === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
  else process.env.LOCAL_AGENT_DATA_DIR = previousDirectory;
  if (previousKeys === undefined) delete process.env.FIRST_LLM_RETRIEVAL_DATASET_KEYS;
  else process.env.FIRST_LLM_RETRIEVAL_DATASET_KEYS = previousKeys;
});

function configureKeys() {
  process.env.FIRST_LLM_RETRIEVAL_DATASET_KEYS = JSON.stringify([
    { key: alphaKey, datasetId: "alpha", permissions: ["read", "index"] },
    { key: alphaReadKey, datasetId: "alpha", permissions: ["read"] },
    { key: betaKey, datasetId: "beta", permissions: ["read", "index"] },
  ]);
}

function request(url = "/api/retrieval", body?: unknown, key?: string, method?: string) {
  return new Request(`http://localhost${url}`, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(key ? { "x-retrieval-dataset-key": key } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function bytes() { return readFileSync(snapshotFile, "utf8"); }
function add(title = "Ledger", content = "account amber balance 00123", datasetId = "default") {
  return store.upsertKnowledgeDocument({ title, content }, datasetId).document;
}
function fence(state: { revision: number; stateDigest: string }) {
  return { expectedRevision: state.revision, expectedStateDigest: state.stateDigest };
}
function applyPreview(datasetId = "default") {
  const preview = store.previewKnowledgeReindex(datasetId);
  return store.applyKnowledgeReindex({ datasetId, ...fence(preview), previewDigest: preview.previewDigest });
}
function seedLegacy(content = 'code,note,empty\r\n00123,"first\r\nsecond",\r\n') {
  const document = add("legacy.csv", content);
  const snapshot = JSON.parse(bytes());
  delete snapshot.schemaVersion;
  delete snapshot.indexes;
  snapshot.documents = snapshot.documents.map((entry: Record<string, unknown>) => {
    const { datasetId: _dataset, parserRevision: _revision, format: _format, ...legacy } = entry;
    return legacy;
  });
  snapshot.chunks = [{ id: `${document.id}:chunk:1`, documentId: document.id,
    title: document.title, tags: [], sectionPath: [], order: 1,
    content, charCount: content.length, tokenEstimate: Math.ceil(content.length / 4) }];
  writeFileSync(snapshotFile, JSON.stringify(snapshot));
  return document;
}

test("v6.2.8 CSV route preserves source bytes, cells, leading zeros, duplicate headers and quoted newlines", async () => {
  const content = '\ufeffid,,id,note,last\r\n00123,,00009,"first\r\nsecond, ""quoted""",\r\n,,,,\r\n00000,  spaced  ,00001,"",tail\r\n';
  const response = await routes.POST(request("/api/retrieval", { title: "ledger.csv", content }));
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.document.content, content);
  assert.equal(saved.document.parserRevision, "csv-parse-6.1.0-rows-v1");
  const read = await routes.GET(request(`/api/retrieval?documentId=${saved.document.id}`));
  const result = await read.json();
  assert.equal(result.chunks.length, 3);
  assert.deepEqual(result.chunks[0].table.headers, ["id", "", "id", "note", "last"]);
  assert.deepEqual(result.chunks[0].table.cells, ["00123", "", "00009", 'first\r\nsecond, "quoted"', ""]);
  assert.deepEqual(result.chunks[1].table.cells, ["", "", "", "", ""]);
  assert.deepEqual(result.chunks[2].table.cells, ["00000", "  spaced  ", "00001", "", "tail"]);
  for (const chunk of result.chunks) {
    assert.deepEqual(JSON.parse(chunk.content), { headers: chunk.table.headers, cells: chunk.table.cells });
  }
  const retrieval = await queries.POST(request("/api/retrieval/query", { query: "00123", scope: "knowledge-base" }));
  const query = await retrieval.json();
  assert.equal(query.retrieval.results[0].documentId, saved.document.id);
  assert.match(query.retrieval.results[0].content, /00123/);
});

test("v6.2.8 CSV path probe and actual atomic directory import use the parser", async () => {
  const input = path.join(directory, "input");
  mkdirSync(input);
  writeFileSync(path.join(input, "accounts.csv"), "code,value\n0001,\n");
  writeFileSync(path.join(input, "notes.txt"), "source notes");
  const probe = await routes.POST(request("/api/retrieval", { importMode: "path-probe", path: input }));
  assert.ok((await probe.json()).supportedExtensions.includes(".csv"));
  const response = await routes.POST(request("/api/retrieval", { importMode: "path", path: input }));
  const saved = await response.json();
  assert.equal(response.status, 200);
  assert.equal(saved.importedCount, 2);
  assert.equal(store.getKnowledgeBaseSnapshot().indexState.revision, 1);
  const csv = saved.importedDocuments.find((entry: { title: string }) => entry.title.endsWith(".csv"));
  assert.deepEqual(store.listKnowledgeChunks(csv.id)[0].table?.cells, ["0001", ""]);
});

test("v6.2.8 malformed CSV and ragged rows fail without replacing the existing document", async () => {
  const document = add();
  const before = bytes();
  for (const content of ['a,b\n1,"unfinished', "a,b\n1,2,3\n", 'a,b\n1,un"quoted\n']) {
    const response = await routes.POST(request("/api/retrieval", { id: document.id, title: "bad.csv", content }));
    assert.equal(response.status, 400);
    assert.equal(bytes(), before);
  }
});

test("v6.2.8 long cells, header-only CSV and explicit format survive re-indexing", () => {
  const longCell = `00000${"z".repeat(1600)}\nlast line`;
  const document = store.upsertKnowledgeDocument({ title: "No extension", format: "csv", content: `a,b\n"${longCell}",\n` }).document;
  const header = store.upsertKnowledgeDocument({ title: "header.csv", content: "a,,a\n" }).document;
  applyPreview();
  assert.deepEqual(store.listKnowledgeChunks(document.id)[0].table?.cells, [longCell, ""]);
  assert.deepEqual(store.listKnowledgeChunks(header.id)[0].table, { headers: ["a", "", "a"], cells: [], row: 0 });
});

test("v6.2.9 unscoped store and requests cannot read named documents or builtins into named datasets", async () => {
  const local = add();
  const alpha = add("alpha secret", "classified alpha content", "alpha");
  const beta = add("beta secret", "classified beta content", "beta");
  assert.deepEqual(store.getKnowledgeBaseSnapshot().documents.map((entry) => entry.id), [local.id]);
  assert.deepEqual(store.listKnowledgeChunks(alpha.id), []);
  assert.ok(store.searchKnowledgeBase("classified", 12).results.every((entry) => entry.documentId !== alpha.id && entry.documentId !== beta.id));
  const alphaSearch = store.searchKnowledgeBase("benchmark dataset catalog", 12, { datasetId: "alpha" });
  assert.ok(alphaSearch.results.every((entry) => entry.documentId === alpha.id));
  assert.equal(store.searchKnowledgeBase("benchmark", 12, { datasetId: "alpha", scope: "benchmark-builtins" }).hitCount, 0);
  assert.equal((await routes.GET(request("/api/retrieval?datasetId=alpha"))).status, 403);
});

test("v6.2.9 scoped read/index keys enforce canonical and compatibility routes", async () => {
  configureKeys();
  const created = await routes.POST(request("/api/retrieval", { title: "Alpha", content: "alpha unique 00001" }, alphaKey));
  assert.equal(created.status, 200);
  const document = (await created.json()).document;
  const beta = add("Beta", "beta unique", "beta");
  for (const route of [routes, aliases]) {
    const alphaRead = await route.GET(request(`/api/retrieval?documentId=${beta.id}`, undefined, alphaReadKey));
    const result = await alphaRead.json();
    assert.equal(alphaRead.status, 200);
    assert.equal(result.datasetId, "alpha");
    assert.deepEqual(result.chunks, []);
    assert.deepEqual(result.documents.map((entry: { id: string }) => entry.id), [document.id]);
    assert.equal((await route.GET(request("/api/retrieval?datasetId=beta", undefined, alphaKey))).status, 403);
    assert.equal((await route.POST(request("/api/retrieval", { title: "Denied", content: "mutation" }, alphaReadKey))).status, 403);
    assert.equal((await route.DELETE(request(`/api/retrieval?id=${document.id}`, undefined, alphaReadKey, "DELETE"))).status, 403);
  }
  assert.equal((await routes.GET(request())).status, 401);
  assert.equal((await routes.GET(request("/api/retrieval", undefined, "wrong-test-key-long"))).status, 403);
  assert.equal((await routes.POST(request("/api/retrieval", { id: beta.id, title: "hack", content: "changed" }, alphaKey))).status, 404);
  assert.equal((await routes.DELETE(request(`/api/retrieval?id=${beta.id}`, undefined, alphaKey, "DELETE"))).status, 404);
  assert.equal(store.getKnowledgeBaseSnapshot("beta").documents[0].content, "beta unique");
});

test("v6.2.9 query scoring, replay, statistics and vector index stay dataset scoped", async () => {
  configureKeys();
  const alpha = add("alpha secret", "ledger alpha 00123", "alpha");
  add("beta secret", "ledger beta 00999", "beta");
  for (const route of [queries, queryAlias]) {
    const response = await route.POST(request("/api/retrieval/query", { query: "ledger", topK: 12 }, alphaReadKey));
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.retrieval.datasetId, "alpha");
    assert.equal(result.replay.datasetId, "alpha");
    assert.ok(result.retrieval.results.every((entry: { documentId: string }) => entry.documentId === alpha.id));
    assert.equal((await route.POST(request("/api/retrieval/query", { query: "ledger", datasetId: "beta" }, alphaReadKey))).status, 403);
  }
  const alphaReplays = await (await queries.GET(request("/api/retrieval/query", undefined, alphaReadKey))).json();
  const betaReplays = await (await queries.GET(request("/api/retrieval/query", undefined, betaKey))).json();
  assert.equal(alphaReplays.totals.entryCount, 2);
  assert.equal(betaReplays.totals.entryCount, 0);
  assert.doesNotMatch(JSON.stringify(alphaReplays), /beta secret|00999/);
  const dataset = index.readKnowledgeDataset("alpha");
  assert.equal(dataset.state?.index.items.length, 1);
  assert.equal(dataset.state?.index.items[0].chunkId, store.listKnowledgeChunks(alpha.id, "alpha")[0].id);
  assert.equal(store.getKnowledgeBaseSnapshot("alpha").vectorIndex.chunkCount, 1);
  assert.doesNotMatch(bytes(), new RegExp(alphaKey));
});

test("v6.2.9 invalid key configuration, scope conflicts and traversal fail closed", async () => {
  add();
  const before = bytes();
  configureKeys();
  for (const datasetId of ["../beta", "", null, 123]) {
    assert.equal((await routes.POST(request("/api/retrieval", { datasetId, title: "x", content: "x" }, alphaKey))).status, 400);
  }
  assert.equal((await routes.GET(request("/api/retrieval?datasetId=alpha&datasetId=beta", undefined, alphaKey))).status, 403);
  const conflicting = request("/api/retrieval?datasetId=alpha", { datasetId: "beta", title: "x", content: "x" }, alphaKey);
  assert.equal((await routes.POST(conflicting)).status, 403);
  process.env.FIRST_LLM_RETRIEVAL_DATASET_KEYS = "not-json";
  assert.equal((await routes.GET(request())).status, 503);
  assert.equal(bytes(), before);
});

test("v6.2.9 dataset read/index keys cannot probe or import local server paths", async () => {
  configureKeys();
  const secret = path.join(directory, "operator-secret.txt");
  writeFileSync(secret, "not available through a dataset grant");
  for (const route of [routes, aliases]) {
    for (const importMode of ["path", "path-probe"]) {
      for (const input of [secret, path.join(directory, "missing")]) {
        const response = await route.POST(request("/api/retrieval", { importMode, path: input }, alphaKey));
        assert.equal(response.status, 403);
        assert.equal((await response.json()).error, "Dataset access denied.");
      }
    }
  }
  assert.equal(store.getKnowledgeBaseSnapshot("alpha").stats.documentCount, 0);
  const grants = JSON.parse(process.env.FIRST_LLM_RETRIEVAL_DATASET_KEYS!);
  grants[0].permissions.push("operator");
  process.env.FIRST_LLM_RETRIEVAL_DATASET_KEYS = JSON.stringify(grants);
  assert.equal((await routes.POST(request("/api/retrieval", { importMode: "path", path: secret }, alphaKey))).status, 200);
  assert.equal(store.getKnowledgeBaseSnapshot("alpha").stats.documentCount, 1);
  assert.equal(store.getKnowledgeBaseSnapshot("beta").stats.documentCount, 0);
});

test("v6.2.9 named mutations and queries never enter global timeline or default replay", async () => {
  configureKeys();
  const response = await routes.POST(request("/api/retrieval", { title: "classified-named-title", content: "classified-named-content" }, alphaKey));
  assert.equal(response.status, 200);
  await queries.POST(request("/api/retrieval/query", { query: "classified-named-content" }, alphaReadKey));
  const { readRetrievalQueryReplaySummary } = await import("@/features/retrieval/query-replay-store");
  assert.equal(readRetrievalQueryReplaySummary().totals.entryCount, 0);
  const { getLocalAgentDataPath } = await import("@/lib/agent/data-dir");
  const { readdirSync } = await import("node:fs");
  for (const name of readdirSync(getLocalAgentDataPath())) {
    if (/timeline|replay/.test(name) && name.endsWith(".json")) {
      assert.doesNotMatch(readFileSync(path.join(directory, name), "utf8"), /classified-named/);
    }
  }
});

test("v6.2.9 default remains the local Agent corpus, distinct from configured API key authorization", async () => {
  const local = add("Local workspace", "default local evidence");
  const named = add("Named protected", "named protected evidence", "alpha");
  configureKeys();
  assert.equal((await routes.GET(request())).status, 401);
  assert.equal((await routes.GET(request("/api/retrieval?datasetId=default", undefined, alphaKey))).status, 403);
  assert.deepEqual(store.getKnowledgeBaseSnapshot().documents.map((entry) => entry.id), [local.id]);
  assert.ok(store.searchKnowledgeBase("evidence", 12, { scope: "knowledge-base" }).results.every((entry) => entry.documentId !== named.id));
  assert.ok(store.searchKnowledgeBase("benchmark dataset catalog", 12).results.some((entry) => entry.documentId.startsWith("builtin-benchmark")));
  delete process.env.FIRST_LLM_RETRIEVAL_DATASET_KEYS;
  assert.equal((await routes.GET(request())).status, 200);
});

test("v6.3.0 preview is read-only and reports actual legacy/current parser and index revisions", async () => {
  const document = seedLegacy();
  const before = bytes();
  const response = await routes.POST(request("/api/retrieval", { action: "reindex-preview" }));
  assert.equal(response.status, 200);
  const { preview } = await response.json();
  assert.deepEqual(preview.parserRevisions, ["legacy-unversioned"]);
  assert.deepEqual(preview.targetParserRevisions, ["csv-parse-6.1.0-rows-v1"]);
  assert.equal(preview.indexRevision, "legacy-unversioned");
  assert.equal(preview.targetIndexRevision, "sha256-content-v2");
  assert.equal(preview.changed, true);
  assert.equal(bytes(), before);
  const applied = await routes.POST(request("/api/retrieval", { action: "reindex-apply", ...fence(preview), previewDigest: preview.previewDigest }));
  assert.equal(applied.status, 200);
  assert.deepEqual(store.listKnowledgeChunks(document.id)[0].table?.cells, ["00123", "first\r\nsecond", ""]);
  const state = store.getKnowledgeBaseSnapshot().indexState;
  assert.equal(state.revision, 1);
  assert.deepEqual(state.parserRevisions, ["csv-parse-6.1.0-rows-v1"]);
  assert.equal(state.indexRevision, "sha256-content-v2");
  assert.ok(state.rollbackId);
});

test("v6.3.0 same-length edits invalidate vectors and stale re-index previews", async () => {
  const document = add("Ledger", "amber");
  const preview = store.previewKnowledgeReindex();
  const oldIndex = index.readKnowledgeDataset().state!.index;
  store.upsertKnowledgeDocument({ id: document.id, title: "Ledger", content: "cobalt".slice(0, 5) });
  const newIndex = index.readKnowledgeDataset().state!.index;
  assert.notEqual(newIndex.chunkSignature, oldIndex.chunkSignature);
  assert.notDeepEqual(newIndex.items[0].vector, oldIndex.items[0].vector);
  const before = bytes();
  const stale = await routes.POST(request("/api/retrieval", { action: "reindex-apply", ...fence(preview), previewDigest: preview.previewDigest }));
  assert.equal(stale.status, 409);
  assert.equal(bytes(), before);
  assert.equal(store.searchKnowledgeBase("cobal", 1, { scope: "knowledge-base" }).results[0].documentId, document.id);
});

test("v6.3.0 apply requires both optimistic fences and a matching candidate digest", async () => {
  add();
  const preview = store.previewKnowledgeReindex();
  const before = bytes();
  for (const payload of [
    {}, { ...fence(preview), previewDigest: "tampered" },
    { ...fence(preview), expectedStateDigest: "wrong", previewDigest: preview.previewDigest },
    { ...fence(preview), expectedRevision: preview.revision + 1, previewDigest: preview.previewDigest },
  ]) {
    const response = await routes.POST(request("/api/retrieval", { action: "reindex-apply", ...payload }));
    assert.equal(response.status, 409);
    assert.equal(bytes(), before);
  }
  applyPreview();
  const committed = bytes();
  const repeated = await routes.POST(request("/api/retrieval", { action: "reindex-apply", ...fence(preview), previewDigest: preview.previewDigest }));
  assert.equal(repeated.status, 409);
  assert.equal(bytes(), committed);
});

test("v6.3.0 another dataset's update neither invalidates a preview nor gets overwritten", () => {
  add("Alpha", "alpha corpus", "alpha");
  const preview = store.previewKnowledgeReindex("alpha");
  const beta = add("Beta", "beta corpus", "beta");
  const beforeBeta = index.readKnowledgeDataset("beta");
  store.applyKnowledgeReindex({ datasetId: "alpha", ...fence(preview), previewDigest: preview.previewDigest });
  assert.deepEqual(index.readKnowledgeDataset("beta"), beforeBeta);
  assert.equal(store.getKnowledgeBaseSnapshot("beta").documents[0].id, beta.id);
});

test("v6.3.0 corpus and committed vectors reload together in a fresh process", () => {
  const document = add("Codes.csv", "id,code\n0001,0099\n");
  const applied = applyPreview();
  const output = execFileSync(process.execPath, ["--import", "tsx", "-e",
    "const s=require('./lib/agent/retrieval-store.ts'); console.log(JSON.stringify({snapshot:s.getKnowledgeBaseSnapshot(),chunks:s.listKnowledgeChunks(),query:s.searchKnowledgeBase('0099',1,{scope:'knowledge-base'})}));"],
  { cwd: process.cwd(), env: { ...process.env, LOCAL_AGENT_DATA_DIR: directory }, encoding: "utf8" });
  const loaded = JSON.parse(output);
  assert.equal(loaded.snapshot.indexState.stateDigest, applied.stateDigest);
  assert.equal(loaded.snapshot.indexState.revision, applied.revision);
  assert.deepEqual(loaded.chunks[0].table.cells, ["0001", "0099"]);
  assert.equal(loaded.query.results[0].documentId, document.id);
});

test("v6.3.1 rollback restores pre-migration corpus/chunks while retaining other datasets", async () => {
  seedLegacy();
  const previous = index.readKnowledgeDataset();
  const applied = applyPreview();
  add("Beta", "must remain", "beta");
  const betaBefore = index.readKnowledgeDataset("beta");
  const response = await routes.POST(request("/api/retrieval", { action: "reindex-rollback", ...fence(applied), rollbackId: applied.rollbackId }));
  assert.equal(response.status, 200);
  const restored = index.readKnowledgeDataset();
  assert.deepEqual(restored.documents, previous.documents);
  assert.deepEqual(restored.chunks, previous.chunks);
  assert.equal(restored.state?.revision, applied.revision + 1);
  assert.deepEqual(index.readKnowledgeDataset("beta"), betaBefore);
  assert.equal(store.getKnowledgeBaseSnapshot().indexState.rollbackId, null);
  assert.deepEqual(store.getKnowledgeBaseSnapshot().indexState.parserRevisions, ["legacy-unversioned"]);
});

test("v6.3.1 rollback cannot erase subsequent edits, imports or deletions", () => {
  for (const operation of ["edit", "import", "delete"] as const) {
    const document = add();
    const applied = applyPreview();
    if (operation === "edit") store.upsertKnowledgeDocument({ id: document.id, title: "Edited", content: "current edit" });
    if (operation === "import") add("New", "current import");
    if (operation === "delete") store.deleteKnowledgeDocument(document.id);
    const before = bytes();
    assert.throws(() => store.rollbackKnowledgeReindex({ ...fence(applied), rollbackId: applied.rollbackId! }), /Stale/);
    const current = store.getKnowledgeBaseSnapshot().indexState;
    assert.throws(() => store.rollbackKnowledgeReindex({ ...fence(current), rollbackId: applied.rollbackId! }), /unavailable/);
    assert.equal(bytes(), before);
  }
});

test("v6.3.1 failed directory import is all-or-nothing, including vectors and rollback checkpoint", async () => {
  add();
  applyPreview();
  const before = bytes();
  const input = path.join(directory, "batch");
  mkdirSync(input);
  writeFileSync(path.join(input, "a-good.csv"), "id,value\n00123,first\n");
  writeFileSync(path.join(input, "z-bad.csv"), 'id,value\n1,"unfinished');
  const response = await routes.POST(request("/api/retrieval", { importMode: "path", path: input }));
  assert.equal(response.status, 400);
  assert.equal(bytes(), before);
  assert.equal(store.getKnowledgeBaseSnapshot().stats.documentCount, 1);
});

test("v6.3.1 malformed legacy CSV fails preview/apply without modifying corpus", async () => {
  seedLegacy();
  const validPreview = store.previewKnowledgeReindex();
  const snapshot = JSON.parse(bytes());
  snapshot.documents[0].content = 'id,value\n1,"unfinished';
  writeFileSync(snapshotFile, JSON.stringify(snapshot));
  const before = bytes();
  assert.equal((await routes.POST(request("/api/retrieval", { action: "reindex-preview" }))).status, 400);
  assert.equal((await routes.POST(request("/api/retrieval", { action: "reindex-apply", ...fence(validPreview), previewDigest: validPreview.previewDigest }))).status, 409);
  assert.equal(bytes(), before);
});

test("v6.3.1 lock contention and atomic-write failure preserve active corpus and permit retry", async () => {
  add();
  const preview = store.previewKnowledgeReindex();
  const payload = { action: "reindex-apply", ...fence(preview), previewDigest: preview.previewDigest };
  const before = bytes();
  writeFileSync(`${snapshotFile}.lock`, JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString() }));
  assert.equal((await routes.POST(request("/api/retrieval", payload))).status, 409);
  assert.equal(bytes(), before);
  rmSync(`${snapshotFile}.lock`);
  mkdirSync(`${snapshotFile}.bak`);
  assert.equal((await routes.POST(request("/api/retrieval", payload))).status, 400);
  assert.equal(bytes(), before);
  assert.equal(store.getKnowledgeBaseSnapshot().stats.documentCount, 1);
  rmSync(`${snapshotFile}.bak`, { recursive: true });
  assert.equal((await routes.POST(request("/api/retrieval", payload))).status, 200);
});

test("v6.3.1 unknown schema and invalid index revisions are rejected without automatic downgrade", async () => {
  add();
  const snapshot = JSON.parse(bytes());
  for (const future of [
    { ...snapshot, schemaVersion: "knowledge-index.future" },
    { ...snapshot, indexes: snapshot.indexes.map((state: { index: object }) => ({ ...state, index: { ...state.index, indexRevision: "future" } })) },
  ]) {
    writeFileSync(snapshotFile, JSON.stringify(future));
    const before = bytes();
    assert.equal((await routes.GET(request())).status, 409);
    assert.equal((await routes.POST(request("/api/retrieval", { action: "reindex-preview" }))).status, 409);
    assert.equal((await routes.POST(request("/api/retrieval", { title: "New", content: "new" }))).status, 409);
    assert.equal(bytes(), before);
    assert.ok(existsSync(snapshotFile));
  }
});

test("v6.3.1 malformed JSON and structural schemas preserve primary and backup bytes on every request", async () => {
  add();
  applyPreview();
  const backup = readFileSync(`${snapshotFile}.bak`, "utf8");
  for (const malformed of ["{broken-json", "null", "[]", '{"documents":[],"chunks":null}',
    '{"documents":[null],"chunks":[]}', '{"documents":[],"chunks":[],"indexes":[null]}']) {
    writeFileSync(snapshotFile, malformed);
    for (const response of [
      await routes.GET(request()),
      await routes.POST(request("/api/retrieval", { action: "reindex-preview" })),
      await routes.POST(request("/api/retrieval", { title: "New", content: "must not persist" })),
      await routes.POST(request("/api/retrieval", { action: "reindex-rollback", expectedRevision: 0 })),
    ]) assert.equal(response.status, 409);
    assert.equal(bytes(), malformed);
    assert.equal(readFileSync(`${snapshotFile}.bak`, "utf8"), backup);
  }
});

test("v6.3.1 rollback integrity rejection preserves active corpus and backup", () => {
  seedLegacy();
  applyPreview();
  const snapshot = JSON.parse(bytes());
  snapshot.indexes[0].rollback.documents[0].content = "tampered checkpoint source";
  writeFileSync(snapshotFile, JSON.stringify(snapshot));
  const before = bytes();
  const backup = readFileSync(`${snapshotFile}.bak`, "utf8");
  const state = store.getKnowledgeBaseSnapshot().indexState;
  assert.throws(() => store.rollbackKnowledgeReindex({ ...fence(state), rollbackId: state.rollbackId! }), /integrity/);
  assert.equal(bytes(), before);
  assert.equal(readFileSync(`${snapshotFile}.bak`, "utf8"), backup);
});

test("v6.3.1 parser and fence failures cannot poison an existing backup", async () => {
  const document = add();
  applyPreview();
  const before = bytes();
  const backup = readFileSync(`${snapshotFile}.bak`, "utf8");
  const bad = await routes.POST(request("/api/retrieval", { id: document.id, title: "bad.csv", format: "csv", content: 'a,b\n1,"unfinished' }));
  assert.equal(bad.status, 400);
  assert.equal((await routes.POST(request("/api/retrieval", { action: "reindex-apply", expectedRevision: 0 }))).status, 409);
  assert.equal(bytes(), before);
  assert.equal(readFileSync(`${snapshotFile}.bak`, "utf8"), backup);
});

test("v6.3.1 failing final corpus rename preserves primary, backup and rollback checkpoint", (t) => {
  add();
  applyPreview();
  const before = bytes();
  const backup = readFileSync(`${snapshotFile}.bak`, "utf8");
  const original = fs.renameSync;
  t.mock.method(fs, "renameSync", (source: fs.PathLike, target: fs.PathLike) => {
    if (target === snapshotFile) throw new Error("injected corpus commit failure");
    return original(source, target);
  });
  assert.throws(() => applyPreview(), /injected corpus commit failure/);
  assert.equal(bytes(), before);
  assert.equal(readFileSync(`${snapshotFile}.bak`, "utf8"), backup);
  assert.equal(existsSync(`${snapshotFile}.lock`), false);
});

test("v6.3.1 post-commit backup rotation failure retains old valid backup and reports committed state", (t) => {
  add();
  applyPreview();
  const backup = readFileSync(`${snapshotFile}.bak`, "utf8");
  const state = store.getKnowledgeBaseSnapshot().indexState;
  const original = fs.renameSync;
  t.mock.method(console, "warn", () => {});
  t.mock.method(fs, "renameSync", (source: fs.PathLike, target: fs.PathLike) => {
    if (target === `${snapshotFile}.bak`) throw new Error("injected backup rotation failure");
    return original(source, target);
  });
  const applied = applyPreview();
  assert.equal(applied.revision, state.revision + 1);
  assert.equal(store.getKnowledgeBaseSnapshot().indexState.stateDigest, applied.stateDigest);
  assert.equal(readFileSync(`${snapshotFile}.bak`, "utf8"), backup);
  assert.ok(applied.rollbackId);
});

test("v6.3.1 abandoned writer lock can recover without changing corpus before commit", () => {
  add();
  const before = bytes();
  const lock = `${snapshotFile}.lock`;
  writeFileSync(lock, JSON.stringify({ pid: 2147483647 }));
  fs.utimesSync(lock, new Date(0), new Date(0));
  assert.equal(store.getKnowledgeBaseSnapshot().stats.documentCount, 1);
  assert.equal(bytes(), before);
  assert.equal(applyPreview().revision, 2);
  assert.equal(existsSync(lock), false);
});

test("v6.3.0 vector signatures cover all indexed text, not just lengths or title prefixes", () => {
  const file = path.join(directory, "vector-cache.json");
  const chunk = { chunkId: "same-id", title: "Same title", sectionPath: ["One"], tags: ["first"],
    content: "amber", order: 1, charCount: 5 };
  const initial = vectors.ensureRetrievalVectorIndex(file, [chunk]);
  const changed = vectors.ensureRetrievalVectorIndex(file, [{ ...chunk, content: "green" }]);
  assert.notEqual(initial.chunkSignature, changed.chunkSignature);
  assert.notDeepEqual(initial.items, changed.items);
  const tagged = vectors.ensureRetrievalVectorIndex(file, [{ ...chunk, tags: ["other"] }]);
  assert.notEqual(initial.chunkSignature, tagged.chunkSignature);
  assert.equal(createHash("sha256").update(JSON.stringify([chunk])).digest("hex"), initial.chunkSignature);
});
