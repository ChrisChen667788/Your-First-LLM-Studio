import { createHash } from "node:crypto";
import fs, {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { POST, GET } from "@/app/api/benchmarks/public-packs/route";
import { publicShards } from "@/features/benchmark/public-catalog";
import { cacheRoutes, movePublicCache } from "@/features/benchmark/public-cache";
import { withPublicFiles, publicPackStatus } from "@/features/benchmark/public-store";
import { location } from "@/features/benchmark/public-store-files";

const origin = "http://127.0.0.1:3103";
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const id = "belebele-en";
function api(action: string, body: object = {}, operation = "", headers: Record<string, string> = {}) {
  return POST(
    new Request(origin + "/api/benchmarks/public-packs", {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "x-studio-context": hash("calendar"),
        "x-studio-operation": operation,
        ...headers,
      },
      body: JSON.stringify({ action, ...body }),
    }),
  );
}
async function inspect(operation: string) {
  const response = await api("review", { operation, id });
  assert.equal(response.status, 200);
  return response.json();
}
async function commit(action: string, key: string) {
  const res = await api(action, { id }, key);
  const data = await res.json();
  assert.equal(res.status, 200, JSON.stringify(data));
  return data;
}
function fixture(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "w07-")));
  const original = join(root, "source", "public-packs-v1"),
    dest = join(root, "target"),
    data = join(root, "data");
  for (const dir of [original, dest, data]) mkdirSync(dir, { recursive: true });
  const backup = [
    "LOCAL_AGENT_DATA_DIR",
    "FIRST_LLM_PUBLIC_PACKS_DIR",
    "FIRST_LLM_PUBLIC_PACKS_TARGET",
    "FIRST_LLM_OPERATOR_TOKEN",
    "FIRST_LLM_WEB_HOST",
  ].map((k) => [k, process.env[k]] as const);
  process.env.LOCAL_AGENT_DATA_DIR = data;
  process.env.FIRST_LLM_PUBLIC_PACKS_DIR = join(root, "source");
  process.env.FIRST_LLM_PUBLIC_PACKS_TARGET = dest;
  delete process.env.FIRST_LLM_OPERATOR_TOKEN;
  delete process.env.FIRST_LLM_WEB_HOST;
  const n = publicShards.findIndex((s) => s.id === id);
  const base = publicShards[n];
  const text =
    JSON.stringify({
      link: "https://example.org/",
      question_number: 1,
      correct_answer_num: 1,
      dialect: base.file.slice(5, -6),
      question: "Which side?",
      flores_passage: "Turn left",
      mc_answer1: "left",
      mc_answer2: "right",
      mc_answer3: "top",
      mc_answer4: "bottom",
    }) + "\n";
  const shard = (publicShards[n] = {
    ...base,
    bytes: Buffer.byteLength(text),
    sha256: hash(text),
    rows: 1,
    invalid: 0,
  });
  const file = location(original, shard);
  writeFileSync(file, text);
  const network = t.mock.method(globalThis, "fetch", async () => {
    throw Error("Unexpected network");
  });
  t.after(() => {
    for (const [k, v] of backup) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    publicShards[n] = base;
    if (existsSync(original)) chmodSync(original, 0o700);
    rmSync(root, { force: true, recursive: true });
    assert.equal(network.mock.callCount(), 0);
  });
  return { root, original, dest, data, shard, file, text };
}

test("only a pinned public file is copied, selected, reused and rolled back without mutating the original", async (t) => {
  const { original, dest, file, text, shard, data } = fixture(t);
  writeFileSync(join(original, "private.json"), "do not copy");
  chmodSync(original, 0o500);
  const stat = statSync(file);
  const info = await inspect("migrate");
  assert.equal(info.migration.required, shard.bytes);
  assert.equal(info.migration.sameDevice, true);
  assert.equal(info.migration.original, original);
  assert.deepEqual(readdirSync(dest), []);
  assert.deepEqual(readdirSync(data), []);
  assert.equal((await commit("migrate", info.id)).state, "completed");
  assert.equal((await commit("migrate", info.id)).skipped, true);
  const copy = location(info.dest, shard);
  assert.deepEqual(readdirSync(info.dest), [copy.split(/[\\/]/).at(-1)]);
  assert.equal(readFileSync(copy, "utf8"), text);
  const first = statSync(copy);
  assert.equal(await withPublicFiles([shard], async (refs) => refs[0].path), copy);
  const body = await (await GET()).json();
  assert.deepEqual(body.migrated, [id]);
  assert.deepEqual(body.installed, [id]);
  assert.equal((await api("review", { operation: "remove", id })).status, 409);
  assert.equal((await api("verify", { id })).status, 200);
  const sample = await api("sample", { ids: [id], seed: "do not save", count: 1 });
  assert.equal(sample.status, 200);
  const progress = await (await api("progress", { id })).json();
  assert.deepEqual(
    progress.steps.map((x: { phase: string }) => x.phase),
    ["migrate", "verify", "sample"],
  );
  assert.equal(progress.steps[2].count, 1);
  assert.doesNotMatch(
    readFileSync(join(data, "public-pack-steps.json"), "utf8"),
    /Which side|do not save|public-packs-v1/,
  );
  const back = await inspect("rollback");
  await commit("rollback", back.id);
  assert.equal((await commit("rollback", back.id)).skipped, true);
  assert.equal(cacheRoutes()(shard).moved, false);
  assert.equal(statSync(file).ino, stat.ino);
  assert.equal(statSync(file).mtimeMs, stat.mtimeMs);
  assert.equal((await api("migrate", { id }, info.id)).status, 409);
  const again = await inspect("migrate");
  assert.equal(again.migration.required, 0);
  assert.equal((await commit("migrate", again.id)).reused, true);
  assert.equal(statSync(copy).ino, first.ino);
});

test("a missing, damaged or replaced destination uses the verified original and only automatically returns to the same drive", async (t) => {
  const { dest, shard, file, root } = fixture(t);
  const info = await inspect("migrate");
  await commit("migrate", info.id);
  const selected = () => withPublicFiles([shard], async (refs) => refs[0].path);
  const offline = join(root, "unmounted");
  renameSync(dest, offline);
  assert.equal(await selected(), file);
  assert.deepEqual((await publicPackStatus([shard])).fallback, [id]);
  assert(!existsSync(dest));
  mkdirSync(dest);
  assert.equal(await selected(), file);
  assert.deepEqual(readdirSync(dest), []);
  rmSync(dest, { recursive: true });
  renameSync(offline, dest);
  const copy = location(info.dest, shard);
  assert.equal(await selected(), copy);
  writeFileSync(copy, "corrupt");
  assert.equal(await selected(), file);
  writeFileSync(file, "corrupt");
  await assert.rejects(selected());
  assert.deepEqual((await publicPackStatus([shard])).damaged, [id]);
});

test("a preview cannot authorize a replacement folder, a path from the browser, a symlink, or another project", async (t) => {
  const { root, dest, shard } = fixture(t);
  const info = await inspect("migrate");
  assert.equal((await api("review", { operation: "migrate", id, path: root })).status, 400);
  assert.equal((await api("migrate", { id }, info.id, { "x-studio-context": hash("other") })).status, 409);
  const info2 = await inspect("migrate");
  renameSync(dest, dest + "-old");
  mkdirSync(dest);
  assert.equal((await api("migrate", { id }, info2.id)).status, 409);
  assert.deepEqual(readdirSync(dest), []);
  symlinkSync(root, info.dest);
  assert.equal((await api("review", { operation: "migrate", id })).status, 503);
  assert(!cacheRoutes()(shard).moved);
});

test("copy failure, invalid bytes and no free space cannot switch the active file", async (t) => {
  const { file, shard, dest, text } = fixture(t);
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(movePublicCache(shard, false, abort.signal));
  assert.deepEqual(readdirSync(dest), []);
  const info = await inspect("migrate");
  writeFileSync(file, text.replace("left", "LEFT"));
  assert.equal((await api("migrate", { id }, info.id)).status, 409);
  const retry = await inspect("migrate");
  assert.equal((await api("migrate", { id }, retry.id)).status, 409);
  assert.equal(cacheRoutes()(shard).moved, false);
  const statfs = fs.statfsSync(dest);
  t.mock.method(fs, "statfsSync", () => ({ ...statfs, bavail: 0 }));
  assert.equal((await api("review", { operation: "migrate", id })).status, 507);
  assert.deepEqual(readdirSync(dest), []);
});

test("losing the destination during staging cannot recreate a mount or publish a partial pointer", async (t) => {
  const { root, dest, shard, file, text } = fixture(t);
  const offline = join(root, "detached");
  const statfs = fs.statfsSync;
  t.mock.method(fs, "statfsSync", (dir: string) => {
    if (dir === dest && existsSync(dest) && readdirSync(dest).some((x) => x.startsWith(".first-llm-copy-"))) {
      renameSync(dest, offline);
      throw Object.assign(Error("detached"), { code: "ENOENT" });
    }
    return statfs(dir);
  });
  const review = await inspect("migrate");
  assert.equal((await api("migrate", { id }, review.id)).status, 503);
  assert(!existsSync(dest));
  assert(!cacheRoutes()(shard).moved);
  assert.equal(readFileSync(file, "utf8"), text);
  assert.equal((await (await api("status", { id: review.id })).json()).state, "unknown");
  assert.equal((await api("migrate", { id }, review.id)).status, 503);
  assert(!existsSync(dest));
});

test("browser storage actions enforce origin and a missing target cannot create new folders", async (t) => {
  const { dest } = fixture(t);
  for (const action of ["migrate", "rollback", "progress"]) {
    assert.equal((await api(action, { id }, "", { origin: "https://example.org" })).status, 401);
  }
  process.env.FIRST_LLM_PUBLIC_PACKS_TARGET = join(dest, "absent");
  assert.equal((await api("review", { id, operation: "migrate" })).status, 503);
  assert.deepEqual(readdirSync(dest), []);
});
