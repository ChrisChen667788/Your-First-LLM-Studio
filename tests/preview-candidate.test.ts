import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { main } from "../scripts/verify-preview-candidate.mjs";

const put = (name: string, value: unknown) => {
  mkdirSync(dirname(name), { recursive: true });
  writeFileSync(name, typeof value === "string" || Buffer.isBuffer(value) ? value : JSON.stringify(value));
};
const json = (name: string) => JSON.parse(readFileSync(name, "utf8"));
const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
// A Linux filesystem can timestamp a just-written fixture before the wall
// clock reading in the previous step. Give each synthetic output a distinct
// whole-second mtime. Stale-output cases explicitly override this below.
function markFixtureAfter(file: string, previous: string) {
  const seconds = Math.ceil(Date.parse(previous) / 1000) + 1;
  utimesSync(file, seconds, seconds);
}

async function setup(t: TestContext) {
  const parent = mkdtempSync(join(tmpdir(), "本地候选 "));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const root = join(parent, "repo");
  const out = join(parent, "records");
  const input = join(out, "input.json");
  const seal = join(out, "seal.json");
  const artifact = join(root, ".next-build/standalone");
  const receipts = join(out, "receipts");
  const source = join(root, "app/page.tsx");
  const app = join(artifact, "server.js");
  const anchor = join(artifact, ".next-build/BUILD_ID");
  const version = "1.5.1";
  put(source, "test");
  put(join(root, "public/icons/logo.svg"), "<svg />");
  put(join(root, "tsconfig.json"), { include: [".next-build/types/**/*.ts"] });
  put(join(root, "package.json"), { version });
  put(join(root, "package-lock.json"), { packages: { "": { version } } });
  put(join(root, "VERSION"), version);
  const freeze: [string, ...string[]] = ["freeze", "--root", root, "--out", input];
  await main([...freeze]);
  put(app, "server");
  put(anchor, "first-1");
  markFixtureAfter(anchor, json(input).frozenAt);
  put(join(artifact, ".next-build/build-manifest.json"), {});
  put(join(artifact, ".next-build/static/chunks/client.js"), "test");
  put(join(artifact, "public/icons/logo.svg"), "<svg />");
  const lock = () => main(["seal", "--root", root, "--input", input, "--artifact", artifact, "--out", seal]);
  const verify = (...args: string[]) => main(["verify", "--artifact", artifact, "--seal", seal, ...args]);
  const report = (...args: string[]) =>
    main(["report", "--seal", seal, "--receipts", receipts, "--out", join(out, "report.md"), ...args]);
  async function record(name: string, data: Record<string, unknown>, evidenceText = name) {
    const checks = join(out, name + "-checks.json");
    const evidence = join(out, name + "-evidence.json");
    const receipt = join(receipts, name + ".json");
    put(checks, {
      mode: "developer",
      surface: "web",
      environment: "native",
      backend: "none",
      execution: "none",
      checks: { start: "pass" },
      ...data,
    });
    put(evidence, { text: evidenceText });
    markFixtureAfter(evidence, json(seal).sealedAt);
    await main([
      "record",
      "--seal",
      seal,
      "--artifact",
      artifact,
      "--checks",
      checks,
      "--evidence",
      evidence,
      "--out",
      receipt,
    ]);
    return receipt;
  }
  return {
    root,
    out,
    input,
    seal,
    artifact,
    source,
    app,
    anchor,
    freeze,
    lock,
    verify,
    report,
    record,
    reportText: () => readFileSync(join(out, "report.md"), "utf8"),
  };
}

test("freezes the source list, lock and environment without paths, secrets or private stores", async (t) => {
  const f = await setup(t);
  const input = json(f.input);
  assert.equal(input.source.runtime.node, process.versions.node);
  assert.equal(input.source.lockSha256, sha(readFileSync(join(f.root, "package-lock.json"))));
  assert.ok(!JSON.stringify(input).includes(f.root));
  put(join(f.root, "data/private/answers.json"), "do not include");
  await f.lock();
  await f.verify("--pin", json(f.seal).candidateSha256);
  await assert.rejects(f.verify("--pin", "f".repeat(64)), /预先锁定/);
  await assert.rejects(f.lock(), /EEXIST/);
  await assert.rejects(main([...f.freeze]), /EEXIST/);
  await assert.rejects(main(["freeze", "--root", f.root, "--out", join(f.root, "input.json")]), /目录之外/);
  put(join(f.root, ".env.local"), "SECRET");
  await assert.rejects(main([...f.freeze]), /独立构建/);
});

test("refuses source, lock, version, generated file or input manifest drift and stale output", async (t) => {
  const f = await setup(t);
  put(f.source, "changed");
  await assert.rejects(f.lock(), /已变化/);
  put(f.source, "test");
  const lockFile = join(f.root, "package-lock.json");
  const orig = readFileSync(lockFile);
  put(lockFile, { ...json(lockFile), tampered: true });
  await assert.rejects(f.lock(), /已变化/);
  put(lockFile, orig);
  put(join(f.root, "VERSION"), "1.5.2");
  await assert.rejects(f.lock(), /版本不一致/);
  put(join(f.root, "VERSION"), "1.5.1");
  utimesSync(f.anchor, 1, 1);
  await assert.rejects(f.lock(), /早于/);
  put(f.input, { ...json(f.input), frozenAt: "2000-01-01" });
  await assert.rejects(f.lock(), /摘要不匹配/);
});

test("rejects symlinks, a changed standalone file or static addition, even with unchanged build id", async (t) => {
  const f = await setup(t);
  const link = join(f.artifact, "public-link");
  symlinkSync(f.source, link);
  await assert.rejects(f.lock(), /普通文件/);
  rmSync(link);
  await f.lock();
  put(f.app, "hacked");
  await assert.rejects(f.verify(), /已变化/);
  await assert.rejects(f.record("old", {}), /已变化/);
  put(f.app, "server");
  put(join(f.artifact, "public/new.txt"), "new");
  await assert.rejects(f.verify(), /已变化/);
});

test("keeps generated Next files outside standalone out of scope but binds actual TypeScript settings", async (t) => {
  const f = await setup(t);
  const config = join(f.root, "tsconfig.json");
  const before = readFileSync(config);
  put(config, { include: ["other.ts"] });
  await assert.rejects(f.lock(), /已变化/);
  put(config, before);
  put(join(f.root, "next-env.d.ts"), "// generated");
  put(join(f.root, ".next-build/cache/webpack/preview.bin"), "cache");
  await f.lock();
  put(join(f.root, ".next-build/cache/webpack/preview.bin"), "different");
  utimesSync(f.anchor, 1, 1);
  await f.verify("--pin", json(f.seal).candidateSha256);
  put(join(f.artifact, ".next-build/cache/new"), "runtime data inside sealed directory");
  await assert.rejects(f.verify(), /已变化/);
});

test("requires an assembled standalone with pinned public resources and static chunks", async (t) => {
  const f = await setup(t);
  const logo = join(f.artifact, "public/icons/logo.svg");
  put(logo, "different file");
  await assert.rejects(f.lock(), /静态资源/);
  put(logo, "<svg />");
  rmSync(join(f.artifact, ".next-build/static/chunks/client.js"));
  await assert.rejects(f.lock(), /静态资源/);
});

test("keeps failures and untested cells, separates protocol simulations, dev runs and unsigned user reports", async (t) => {
  const f = await setup(t);
  await f.lock();
  const first = await f.record(
    "runner",
    { checks: { start: "pass", restore: "fail", legacy: "unknown" } },
    "secret prompt",
  );
  assert.ok(!readFileSync(first, "utf8").includes("secret prompt"));
  await f.record("fixture", { mode: "fixture", backend: "lm-studio" });
  await f.record("guest", { mode: "external", differentDevice: true, independentOperator: true });
  const result = await f.report();
  assert.equal(
    typeof result === "object" && "releaseAuthorized" in result && result.releaseAuthorized,
    false,
  );
  const text = f.reportText();
  for (const value of [
    "L1 模拟",
    "L2 开发机",
    "外部自报，未签收",
    "失败项 1 个",
    "未验",
    "Windows",
    "Linux",
    "wsl",
    "container",
  ])
    assert.ok(text.includes(value), value);
  assert.doesNotMatch(text, /secret prompt|L4 签名复跑/);
});

test("never upgrades checks if proof is missing or the observation contains private fields", async (t) => {
  const f = await setup(t);
  await f.lock();
  for (const invalid of [
    { rawPrompt: "private" },
    { checks: { bogus: "pass" } },
    { surface: "desktop" },
    { checks: {} },
    { mode: "developer", independentOperator: true },
    { checks: { inference: "pass" } },
    { backend: "mlx", execution: "local", checks: { strict: "pass", inference: "pass" } },
  ])
    await assert.rejects(f.record("invalid", invalid));
});

test("foreign candidate, edited record and repeated evidence are rejected before writing a report", async (t) => {
  const f = await setup(t);
  await f.lock();
  const file = await f.record("first", {});
  const copy = await f.record("second", {}, "first");
  await assert.rejects(f.report(), /重复/);
  rmSync(copy);
  const obj = json(file);
  obj.candidateSha256 = "2".repeat(64);
  put(file, obj);
  await assert.rejects(f.report(), /摘要不匹配/);
  delete obj.receiptSha256;
  put(file, { ...obj, receiptSha256: sha(JSON.stringify(obj)) });
  await assert.rejects(f.report(), /其他候选/);
});

test("independent replay needs a pinned signer, exact bytes and a matching reference, separately from a device claim", async (t) => {
  const f = await setup(t);
  await f.lock();
  const proof = {
    backend: "mlx",
    execution: "local",
    recipeSha256: sha("recipe"),
    scorerSha256: sha("scorer"),
    modelSha256: sha("model"),
    checks: { start: "pass", inference: "pass", strict: "pass", decision: "pass", reuse: "pass" },
  };
  await f.record("local", proof);
  const guest = await f.record("guest", {
    ...proof,
    mode: "external",
    independentOperator: true,
    differentDevice: false,
  });
  const unmatched = await f.record("different", {
    ...proof,
    mode: "external",
    recipeSha256: sha("changed"),
    independentOperator: true,
    differentDevice: true,
  });
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = publicKey.export({ type: "spki", format: "pem" });
  const key = join(f.out, "key.pem");
  put(key, pem);
  for (const file of [guest, unmatched])
    put(file + ".sig", sign("RSA-SHA256", readFileSync(file), privateKey));
  const pin = ["--pin", json(f.seal).candidateSha256, "--key", key, "--key-sha256"];
  await assert.rejects(f.report(), /签名/);
  await assert.rejects(f.report(...pin, sha("wrong")), /公钥/);
  const original = readFileSync(guest);
  put(guest, original.toString() + " ");
  await assert.rejects(f.report(...pin, sha(pem)), /签名/);
  put(guest, original);
  await f.report(...pin, sha(pem));
  assert.match(f.reportText(), /未证异机 · L4 签名复跑/);
  assert.match(f.reportText(), /L3 异机声明 · 未证独立复跑/);
});
