import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  realpathSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
  statSync,
  mkdirSync,
  linkSync,
} from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import os from "node:os";
const data = realpathSync(
  mkdtempSync(path.join(os.tmpdir(), "studio-integrity-")),
);
const digest = (input: string | Buffer) =>
  createHash("sha256").update(input).digest("hex");
process.env.LOCAL_AGENT_DATA_DIR = data;
after(() => rmSync(data, { recursive: true, force: true }));

test("a local digest cannot certify a partial or incomplete weight inventory", async () => {
  const { assertModelFilesReady } = await import("@/features/models/transfer-integrity");
  const dir = path.join(data, "isolated-shard-model");
  mkdirSync(dir);
  const item = (relative: string, bytes = 7) => ({ relative, bytes });
  const check = (...files: ReturnType<typeof item>[]) => assertModelFilesReady(dir, files);
  const first = item("model-00001-of-00002.safetensors");
  const second = item("model-00002-of-00002.safetensors");
  assert.throws(() => check(first), /分片不完整/);
  assert.throws(() => check(first, item("model-00002-of-00003.safetensors")), /编号不一致/);
  assert.throws(() => check(first, item("a/model-00002-of-00002.safetensors")), /分片不完整/);
  assert.throws(() => check(first, second, item("other.bin.part")), /下载尚未完成/);
  assert.throws(() => check(item("file.gguf", 0)), /为空/);
  assert.doesNotThrow(() => check(first, second));
  const index = "model.safetensors.index.json";
  const write = (json: object) => {
    const contents = JSON.stringify(json);
    writeFileSync(path.join(dir, index), contents);
    return item(index, Buffer.byteLength(contents));
  };
  const model = item("model.safetensors");
  assert.throws(() => check(model, write({})), /权重索引/);
  assert.throws(() => check(model, write({ weight_map: { a: "../outside" } })), /无效路径/);
  assert.throws(() => check(model, write({ weight_map: { a: "other.safetensors" } })), /缺失/);
  assert.doesNotThrow(() => check(model, write({ weight_map: { a: model.relative } })));
});

test("a mutable or weakly identified remote file cannot supply mixed-revision ranges", async (t) => {
  const { createModelAcquisitionJob, runModelAcquisitionTransferStep } =
    await import("@/features/models/model-acquisition");
  const block = Buffer.alloc(65536, 4);
  const service = createServer((_req, res) => {
    res.writeHead(206, { "content-range": "bytes 0-65535/65540", etag: 'W/"same-size"' });
    res.end(block);
  });
  await new Promise<void>((resolve) => service.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    service.close();
    delete process.env.FIRST_LLM_ARTIFACT_LOOPBACK_ORIGIN;
  });
  const address = service.address();
  assert(address && typeof address === "object");
  const artifactUrl = "http://127.0.0.1:" + address.port;
  process.env.FIRST_LLM_ARTIFACT_LOOPBACK_ORIGIN = artifactUrl;
  const destination = path.join(data, "model-downloads", "unstable.bin");
  const input = { source: "url" as const, artifactUrl, modelId: "weak-etag", destination };
  const job = createModelAcquisitionJob(input);
  assert.equal(createModelAcquisitionJob(input).id, job.id);
  assert.throws(() => createModelAcquisitionJob({ ...input, artifactUrl: artifactUrl + "/changed" }), /原记录/);
  assert.throws(() => createModelAcquisitionJob({ ...input, expectedSha256: digest("other") }), /原记录/);
  await assert.rejects(runModelAcquisitionTransferStep({ jobId: job.id, chunkBytes: 65536 }), /ETag/);
  assert(!existsSync(destination));
  assert(!existsSync(destination + ".part"));
});

test("same-length changes and occupied destinations stop transfers before another request", async (t) => {
  const { createModelAcquisitionJob, runModelAcquisitionTransferStep } =
    await import("@/features/models/model-acquisition");
  let count = 0;
  const block = Buffer.alloc(65536, 23);
  const service = createServer((req, res) => {
    count++;
    res.writeHead(206, {
      "content-range": "bytes 0-65535/65540",
      etag: '"first"',
    });
    res.end(block);
  });
  await new Promise<void>((resolve) => service.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    service.close();
    delete process.env.FIRST_LLM_ARTIFACT_LOOPBACK_ORIGIN;
  });
  const address = service.address();
  assert(address && typeof address === "object");
  const artifactUrl = "http://127.0.0.1:" + address.port;
  process.env.FIRST_LLM_ARTIFACT_LOOPBACK_ORIGIN = artifactUrl;
  const destination = path.join(data, "model-downloads", "original.bin");
  const job = createModelAcquisitionJob({
    source: "url",
    artifactUrl,
    modelId: "copy",
    destination,
  });
  const step = { jobId: job.id, chunkBytes: 65536 };
  await runModelAcquisitionTransferStep(step);
  writeFileSync(destination, "do not replace");
  await assert.rejects(runModelAcquisitionTransferStep(step), /已存在/);
  assert.equal(readFileSync(destination, "utf8"), "do not replace");
  rmSync(destination);
  const part = destination + ".part";
  rmSync(part);
  writeFileSync(part, Buffer.alloc(65536, 34));
  await assert.rejects(runModelAcquisitionTransferStep(step), /临时文件/);
  assert.equal(count, 1);
});

test("two local files and one upstream digest never establish a verified hub model", async () => {
  const {
    finalizeHubTransferSession,
    readHubTransferSessions,
    upstreamDigest,
    HUB_TRANSFER_SESSION_SCHEMA_VERSION,
  } = await import("@/features/models/hub-transfer-session");
  const { MODEL_ACQUISITION_SCHEMA_VERSION } =
    await import("@/features/models/model-acquisition");
  const { storageIdentity, canonicalDestination } =
    await import("@/features/models/transfer-integrity");
  const provider = "hugging-face",
    repository = "example/model",
    requestedRevision = "main",
    resolvedRevision = "a".repeat(40);
  assert.equal(
    upstreamDigest({ oid: "c".repeat(40), lfs: { oid: digest("data") } }),
    digest("data"),
  );
  const destination = path.join(data, "multi");
  mkdirSync(destination);
  const jobs = ["weights", "tokenizer"].map((name) => {
    const completedFile = path.join(destination, name);
    writeFileSync(completedFile, "data");
    return {
      id: name,
      modelId: repository + ":" + name,
      revision: resolvedRevision,
      source: provider,
      status: "completed",
      bytesDownloaded: 4,
      completedFile,
      storageId: storageIdentity(completedFile),
      canonicalPath: canonicalDestination(completedFile),
      verifiedSha256: digest("data"),
    };
  });
  writeFileSync(
    path.join(data, "model-acquisition-registry.json"),
    JSON.stringify({ schemaVersion: MODEL_ACQUISITION_SCHEMA_VERSION, jobs }),
  );
  function manifest(complete: boolean) {
    const files = jobs.map((j, i) => ({
      path: j.id,
      size: 4,
      expectedSha256: i === 0 || complete ? digest("data") : undefined,
      url: "https://example.org/" + j.id,
    }));
    const auth = { mode: "anonymous", tokenConfigured: false, verified: false };
    const manifestDigest = digest(
      JSON.stringify({
        provider,
        repository,
        requestedRevision,
        resolvedRevision,
        authentication: { verified: false },
        files,
      }),
    );
    writeFileSync(
      path.join(data, "hub-transfer-sessions.json"),
      JSON.stringify({
        schemaVersion: HUB_TRANSFER_SESSION_SCHEMA_VERSION,
        sessions: [
          {
            id: "test",
            provider,
            repository,
            requestedRevision,
            resolvedRevision,
            authentication: auth,
            manifestDigest,
            destination,
            files: files.map((f) => ({ ...f, jobId: f.path })),
          },
        ],
      }),
    );
  }
  manifest(false);
  const first = await finalizeHubTransferSession("test", false);
  assert.equal(first.totals.verifiedChecksums, 2);
  assert.equal(first.totals.upstreamMatches, 1);
  assert.equal(first.files[1].integrity, "local");
  assert.equal(first.status, "hold");
  manifest(true);
  const ok = await finalizeHubTransferSession("test", false);
  assert.equal(ok.status, "pass", ok.blockers.join());
  writeFileSync(jobs[1].completedFile, "edit");
  const changed = await finalizeHubTransferSession("test", false);
  assert.equal(changed.files[1].integrity, "changed");
  assert.equal(changed.status, "hold");
  assert.equal(readHubTransferSessions().latestPassing, null);
});
test("an external repair is bound to a disk, scan and original files; no shared file can be overwritten", async () => {
  const { checkOwnedCopy } =
    await import("@/features/models/external-copy-review");
  const { MODEL_EXTERNAL_STORAGE_SCHEMA_VERSION: schemaVersion } =
    await import("@/features/models/external-storage-migration");
  const sourcePath = path.join(data, "source"),
    destinationPath = path.join(data, "target");
  mkdirSync(sourcePath);
  mkdirSync(destinationPath);
  const files = ["a", "b"].map((relative) => ({
    relative,
    bytes: 1,
    sha256: digest(relative),
  }));
  const record = {
    id: "copy-one",
    sourcePath,
    destinationPath,
    sourceDigest: digest(JSON.stringify(files)),
    volume: { volumeUuid: "test" },
  };
  for (const f of files)
    for (const folder of [sourcePath, destinationPath])
      writeFileSync(path.join(folder, f.relative), f.relative);
  writeFileSync(
    path.join(destinationPath, ".first-llm-storage-owner.json"),
    JSON.stringify({ ...record, files, schemaVersion }),
  );
  const a = path.join(destinationPath, "a"),
    b = path.join(destinationPath, "b"),
    stamp = statSync(b).ino;
  const ok = () => {};
  const clean = await checkOwnedCopy(record, ok);
  writeFileSync(a, "x");
  const bad = await checkOwnedCopy(record, ok);
  assert.deepEqual(bad.damaged, ["a"]);
  await assert.rejects(
    checkOwnedCopy({ ...record, id: "other" }, ok, bad.scan),
    /变化/,
  );
  const other = {
    ...record,
    destinationPath: path.join(data, "second-copy"),
    volume: { volumeUuid: "other-volume" },
  };
  mkdirSync(other.destinationPath);
  for (const file of ["a", "b"])
    writeFileSync(
      path.join(other.destinationPath, file),
      readFileSync(path.join(destinationPath, file)),
    );
  writeFileSync(
    path.join(other.destinationPath, ".first-llm-storage-owner.json"),
    JSON.stringify({ ...other, files, schemaVersion }),
  );
  await assert.rejects(checkOwnedCopy(other, ok, bad.scan), /变化/);
  assert.equal(
    readFileSync(path.join(other.destinationPath, "a"), "utf8"),
    "x",
  );
  await assert.rejects(checkOwnedCopy(record, ok, clean.scan), /变化/);
  await assert.rejects(
    checkOwnedCopy(
      record,
      () => {
        throw Error("disk changed");
      },
      bad.scan,
    ),
    /disk changed/,
  );
  writeFileSync(path.join(sourcePath, "a"), "y");
  await assert.rejects(checkOwnedCopy(record, ok, bad.scan), /原文件/);
  assert.equal(readFileSync(a, "utf8"), "x");
  writeFileSync(path.join(sourcePath, "a"), "a");
  const fixed = await checkOwnedCopy(record, ok, bad.scan);
  assert.equal(fixed.repaired, 1);
  assert.equal(statSync(b).ino, stamp);
  assert.equal(readFileSync(a, "utf8"), "a");
  linkSync(a, path.join(data, "shared"));
  await assert.rejects(checkOwnedCopy(record, ok), /链接/);
  assert(!existsSync(path.join(sourcePath, ".first-llm-storage-owner.json")));
});

test("deletion requires a fresh source and destination inventory on the original volume", async () => {
  const { assertMigrationRemovalReady } =
    await import("@/features/models/external-storage-migration");
  const source = path.join(data, "before-removal");
  const target = path.join(data, "after-copy");
  const expected = digest(
    JSON.stringify([{ relative: "weights", bytes: 1, sha256: digest("a") }]),
  );
  for (const dir of [source, target]) {
    mkdirSync(dir);
    writeFileSync(path.join(dir, "weights"), "a");
  }
  writeFileSync(path.join(target, ".first-llm-storage-owner.json"), "{}");
  const check = () =>
    assertMigrationRemovalReady(source, target, expected, () => {});
  assert.doesNotThrow(check);
  writeFileSync(path.join(source, "new-template"), "new");
  assert.throws(check, /源目录/);
  rmSync(path.join(source, "new-template"));
  writeFileSync(path.join(source, "weights"), "b");
  assert.throws(check, /源目录/);
  writeFileSync(path.join(source, "weights"), "a");
  writeFileSync(path.join(target, "weights"), "x");
  assert.throws(check, /副本/);
  writeFileSync(path.join(target, "weights"), "a");
  let mounted = true;
  assert.throws(
    () =>
      assertMigrationRemovalReady(source, target, expected, () => {
        if (!mounted) throw Error("disk changed");
        mounted = false;
      }),
    /disk changed/,
  );
  assert.equal(readFileSync(path.join(source, "weights"), "utf8"), "a");
});

test("interrupted verification rereads the complete part locally and never requests bytes past EOF", async (t) => {
  const {
    MODEL_ACQUISITION_SCHEMA_VERSION,
    runModelAcquisitionTransferStep,
    updateModelAcquisitionJob,
  } = await import("@/features/models/model-acquisition");
  const { storageIdentity, canonicalDestination, fileStamp } =
    await import("@/features/models/transfer-integrity");
  let count = 0;
  const service = createServer((_req, res) => {
    count++;
    res.writeHead(416).end();
  });
  await new Promise<void>((resolve) => service.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    service.close();
    delete process.env.FIRST_LLM_ARTIFACT_LOOPBACK_ORIGIN;
  });
  const address = service.address();
  assert(address && typeof address === "object");
  const artifactUrl = "http://127.0.0.1:" + address.port;
  process.env.FIRST_LLM_ARTIFACT_LOOPBACK_ORIGIN = artifactUrl;
  const jobs = ["verifying", "failed", "wrong", "linked", "moved", "foreign"].map((id) => {
    const destination = path.join(data, "model-downloads", id);
    mkdirSync(path.dirname(destination), { recursive: true });
    const partFile = destination + ".part";
    writeFileSync(partFile, "good");
    const stamp = fileStamp(partFile);
    const installing = ["linked", "moved", "foreign"].includes(id);
    if (id === "foreign") writeFileSync(destination, "good");
    else if (installing) linkSync(partFile, destination);
    if (id === "moved") rmSync(partFile);
    return {
      id,
      destination,
      partFile,
      artifactUrl,
      source: "url",
      status: id === "failed" ? "failed" : "verifying",
      resumeToken: id,
      expectedSha256: digest(id === "wrong" ? "oops" : "good"),
      bytesDownloaded: 4,
      bytesTotal: 4,
      partStamp: stamp,
      pendingInstallSha256: installing ? digest("good") : undefined,
      canonicalPath: canonicalDestination(destination),
      storageId: storageIdentity(destination),
    };
  });
  writeFileSync(
    path.join(data, "model-acquisition-registry.json"),
    JSON.stringify({ schemaVersion: MODEL_ACQUISITION_SCHEMA_VERSION, jobs }),
  );
  for (const job of jobs.filter(({ id }) => id !== "wrong" && id !== "foreign")) {
    if (job.status === "failed")
      updateModelAcquisitionJob({ jobId: job.id, action: "resume" });
    const result = await runModelAcquisitionTransferStep({ jobId: job.id });
    assert.equal(result.status, "completed");
    assert.equal(result.pendingInstallSha256, undefined);
    assert.equal(result.verifiedSha256, digest("good"));
    assert.equal(readFileSync(job.destination, "utf8"), "good");
    assert(!existsSync(job.partFile));
  }
  await assert.rejects(
    runModelAcquisitionTransferStep({ jobId: "wrong" }),
    /新目录/,
  );
  assert(!existsSync(jobs[2].destination));
  assert.equal(readFileSync(jobs[2].partFile, "utf8"), "good");
  await assert.rejects(runModelAcquisitionTransferStep({jobId:"foreign"}), /身份有变/);
  assert.equal(readFileSync(jobs[5].partFile, "utf8"), "good");
  assert.equal(readFileSync(jobs[5].destination, "utf8"), "good");
  assert.equal(count, 0);
});
