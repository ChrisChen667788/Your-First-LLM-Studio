import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import path from "node:path";
import { fixture, services, digest } from "./helpers/activation-operations";
import { activationEnvelopeDigest } from "@/features/evidence/activation-intake/verify";
import { createExternalEvidenceActivationManifest } from "@/features/evidence/external-activation";
import { buildActivationReview } from "@/features/evidence/activation-operations/review";
import { createActivationOperationsHandlers } from "@/features/evidence/activation-operations/application";
import { createActivationOperationsService } from "@/features/evidence/activation-operations/service";
import { ActivationOperationsError } from "@/features/evidence/activation-operations/contracts";
import { operationsSha256 } from "@/features/evidence/activation-operations/canonical";

function setup(t: TestContext, complete = false) {
  const f = fixture(); const s = services(f);
  t.after(() => rmSync(s.directory, { recursive: true, force: true }));
  if (complete) s.intake.importBatch(f.complete(), 0, false, f.now);
  return { ...f, ...s };
}
const code = (expected: string) => (error: unknown) => error instanceof ActivationOperationsError && error.code === expected;
function rehash<T extends { exportDigest: string }>(bundle: T): T { const { exportDigest: _, ...core } = bundle; return { ...bundle, exportDigest: operationsSha256(JSON.stringify(core)) }; }

test("v6.0.0 bounded review queries reject unknown filters and paginate deterministically", (t) => {
  const s = setup(t);
  for (let index = 0; index < 15; index++) s.context.manifests.push(createExternalEvidenceActivationManifest({ ...s.manifest, id: `review-${String(index).padStart(3, "0")}`, manifestDigest: undefined }));
  const a = s.operations.review({ limit: "5", offset: "0", search: "review" });
  const b = s.operations.review({ limit: "5", offset: "5", search: "review" });
  assert.equal(a.page.total, 15); assert.equal(a.manifests.length, 5); assert.equal(a.page.hasMore, true);
  assert.ok(a.manifests.every((entry) => !b.manifests.some((other) => other.digest === entry.digest)));
  for (const query of [{ limit: 51 }, { offset: -1 }, { unknown: true }, { status: "ready" }, { search: "x".repeat(129) }]) assert.throws(() => s.operations.review(query), code("schema-invalid"));
});

test("v6.0.1 selected manifest detail cannot leak another manifest's evidence", (t) => {
  const s = setup(t, true);
  const other = createExternalEvidenceActivationManifest({ ...s.manifest, id: "review-other", manifestDigest: undefined });
  s.context.manifests.push(other);
  assert.equal(s.operations.review({ manifestDigest: other.manifestDigest }).selected?.records.length, 0);
  const selected = s.operations.review({ manifestDigest: s.manifest.manifestDigest });
  assert.equal(selected.selected?.recordPage.total, 34);
  assert.throws(() => s.operations.review({ manifestDigest: digest("missing") }), code("case-not-found"));
  assert.equal(JSON.stringify(selected).includes("signature"), false);
  assert.equal(JSON.stringify(selected).includes("publicKeyPem"), false);
});

test("v6.0.2 evidence lineage distinguishes current, expired, revoked and superseded records", (t) => {
  const s = setup(t); const old = s.envelope(); s.intake.importBatch([old], 0, false, s.now);
  const next = s.envelope(0, { body: { stage: "authority-discovery", sourceMilestone: null, evidenceDigest: digest("renewed"), supersedesDigest: activationEnvelopeDigest(old) } });
  s.intake.importBatch([next], 1, false, s.now);
  const revoked = s.envelope(0, { kind: "revocation", body: { targetEnvelopeDigest: activationEnvelopeDigest(next), reasonDigest: digest("reason") } });
  s.intake.importBatch([revoked], 2, false, s.now);
  const detail = s.operations.review({ manifestDigest: s.manifest.manifestDigest }).selected!;
  assert.equal(detail.records.find((entry) => entry.digest === activationEnvelopeDigest(old))?.status, "superseded");
  assert.equal(detail.records.find((entry) => entry.digest === activationEnvelopeDigest(next))?.status, "revoked");
  const later = buildActivationReview(s.operations.readState(s.now + 700_000), { manifestDigest: s.manifest.manifestDigest, recordStatus: "expired" }, s.now + 700_000);
  assert.equal(later.selected?.records.length, 1);
});

test("v6.0.3 coverage matrix requires six globals and fourteen independently paired domains", (t) => {
  const s = setup(t, true); const detail = s.operations.review({ manifestDigest: s.manifest.manifestDigest }).selected!;
  assert.equal(detail.stageCoverage.length, 6); assert.ok(detail.stageCoverage.every((entry) => entry.present));
  assert.equal(detail.domainCoverage.length, 14); assert.ok(detail.domainCoverage.every((entry) => entry.covered && entry.observers.length === 1 && entry.verifiers.length === 1));
  s.context.trust.keys[2].status = "revoked";
  assert.throws(() => s.operations.readState(), code("policy-invalid"));
});

test("v6.0.4 conflicts retain distinct evidence digests and block the selected manifest", (t) => {
  const s = setup(t, true);
  s.intake.importBatch([s.envelope()], 1, false, s.now);
  const detail = s.operations.review({ manifestDigest: s.manifest.manifestDigest }).selected!;
  assert.equal(detail.conflicts.length, 1); assert.equal(detail.conflicts[0].evidenceDigests.length, 2);
  assert.equal(detail.eligibleForReview, false);
});

test("v6.0.5 quarantine filters project expired leases back to open", (t) => {
  const s = setup(t); s.intake.importBatch([{ ...s.envelope(), signature: Buffer.alloc(64).toString("base64") }], 0, false, s.now);
  const caseId = s.ledgerStore.read().quarantines[0].id;
  s.operations.claimQuarantine(caseId, "reviewer-1", 0, s.now);
  assert.equal(s.operations.review({ manifestDigest: s.manifest.manifestDigest, caseStatus: "claimed" }).selected?.quarantineCases.length, 1);
  const later = buildActivationReview(s.operations.readState(s.now + 1_000_000), { manifestDigest: s.manifest.manifestDigest, caseStatus: "open" }, s.now + 1_000_000);
  assert.equal(later.selected?.quarantineCases.length, 1); assert.equal(later.selected?.quarantineCases[0].claimedBy, null);
});

test("v6.0.6 operator commands reject cross-origin calls and preserve ownership fencing", async (t) => {
  const s = setup(t); const handler = createActivationOperationsHandlers(s.operations);
  s.intake.importBatch([{ ...s.envelope(), signature: Buffer.alloc(64).toString("base64") }], 0, false, s.now);
  const caseId = s.ledgerStore.read().quarantines[0].id;
  const send = (owner: string, expectedRevision: number, origin = "http://127.0.0.1") => handler.POST(new Request("http://127.0.0.1/api/experiments/activation-operations", { method: "POST", headers: { "content-type": "application/json", origin, "x-first-llm-operator-id": owner }, body: JSON.stringify({ action: "claim-quarantine", caseId, expectedRevision }) }));
  assert.equal((await send("reviewer-1", 0, "https://untrusted.example")).status, 401);
  assert.equal((await send("reviewer-1", 0)).status, 200);
  assert.equal((await send("reviewer-2", 1)).status, 409);
  s.operations.releaseQuarantine(caseId, "reviewer-1", 1);
  assert.equal(s.operations.summary().quarantineCases[0].status, "open");
});

test("v6.0.7 rotation preflight agrees with admission on replay", (t) => {
  const s = setup(t); const rotation = s.rotation(); s.intake.importBatch([rotation], 0, false, s.now);
  const envelopeDigest = activationEnvelopeDigest(rotation); const preview = s.operations.preflightRotation(envelopeDigest);
  assert.equal(preview.ok, true); s.operations.admitRotation(envelopeDigest, preview.revision, preview.stateDigest);
  assert.equal(s.operations.preflightRotation(envelopeDigest).ok, false);
});

test("v6.0.8 decision preflight and admission reject a revoked signed decision", (t) => {
  const s = setup(t, true); const decision = s.decision(); s.intake.importBatch([decision], 1, false, s.now);
  const envelopeDigest = activationEnvelopeDigest(decision); assert.equal(s.operations.preflightDecision(envelopeDigest).ok, true);
  s.intake.importBatch([s.envelope(4, { kind: "revocation", body: { targetEnvelopeDigest: envelopeDigest, reasonDigest: digest("revoked") } })], 2, false, s.now);
  assert.equal(s.operations.preflightDecision(envelopeDigest).checks.current, false);
  assert.throws(() => s.operations.admitDecision(envelopeDigest, 0), code("not-eligible"));
});

test("v6.0.9 a changed intake invalidates the reviewed snapshot before decision admission", (t) => {
  const s = setup(t, true); const decision = s.decision(); s.intake.importBatch([decision], 1, false, s.now);
  const envelopeDigest = activationEnvelopeDigest(decision); const preview = s.operations.preflightDecision(envelopeDigest);
  s.intake.importBatch([s.envelope(0, { body: { stage: "authority-discovery", sourceMilestone: null, evidenceDigest: digest("authority-discovery"), supersedesDigest: null } })], 2, false, s.now);
  assert.throws(() => s.operations.admitDecision(envelopeDigest, preview.revision, preview.stateDigest), code("revision-conflict"));
  const fresh = s.operations.preflightDecision(envelopeDigest); s.operations.admitDecision(envelopeDigest, fresh.revision, fresh.stateDigest);
  assert.equal(s.operations.summary().decisionAdmissions.length, 1);
});

test("v6.1.0 rehashed backups cannot forge an operational decision or quarantine resolution", (t) => {
  const s = setup(t, true); const decision = s.decision(); s.intake.importBatch([decision], 1, false, s.now);
  const d = activationEnvelopeDigest(decision); s.operations.admitDecision(d, 0);
  const bundle = s.operations.exportBundle(false); bundle.operations.decisionAdmissions[0].decision = "rejected";
  assert.throws(() => s.operations.previewRestore(rehash(bundle), 1), code("ledger-invalid"));
  const fresh = s.operations.exportBundle(false); fresh.operations.decisionAdmissions[0].requestId = "forged-request";
  assert.throws(() => s.operations.previewRestore(rehash(fresh), 1), code("ledger-invalid"));
  s.intake.importBatch([{ ...s.envelope(), signature: Buffer.alloc(64).toString("base64") }], 2, false, s.now);
  const caseId = s.ledgerStore.read().quarantines[0].id;
  s.operations.claimQuarantine(caseId, "reviewer-1", 1);
  const forged = s.operations.exportBundle(false); forged.operations.quarantineCases[0].status = "resolved"; forged.operations.quarantineCases[0].resolutionDigest = digest("fake-resolution");
  assert.throws(() => s.operations.previewRestore(rehash(forged), 2), code("ledger-invalid"));
});

test("v6.1.1 merge preview is read-only and imported claims cannot take over newer ownership", (t) => {
  const s = setup(t); s.intake.importBatch([{ ...s.envelope(), signature: Buffer.alloc(64).toString("base64") }], 0, false, s.now);
  const caseId = s.ledgerStore.read().quarantines[0].id; s.operations.claimQuarantine(caseId, "reviewer-1", 0);
  const bundle = s.operations.exportBundle(false);
  s.operations.releaseQuarantine(caseId, "reviewer-1", 1); s.operations.claimQuarantine(caseId, "reviewer-2", 2);
  const before = s.operationsStore.read(); const preview = s.operations.previewRestore(bundle, 3);
  assert.deepEqual(s.operationsStore.read(), before);
  s.operations.restoreBundle(bundle, preview.revision, preview.stateDigest);
  assert.equal(s.operations.summary().quarantineCases[0].claimedBy, "reviewer-2");
});

test("v6.1.2 GET exports are read-only and explicit receipts retain at most 100 entries", async (t) => {
  const s = setup(t); const handler = createActivationOperationsHandlers(s.operations);
  const before = s.operationsStore.read();
  const response = await handler.GET(new Request("http://127.0.0.1/api/experiments/activation-operations?export=true"));
  assert.equal(response.status, 200); assert.deepEqual(s.operationsStore.read(), before);
  for (let i = 0; i < 103; i++) s.operations.exportBundle();
  assert.equal(s.operationsStore.read().exportReceipts.length, 100);
  assert.equal(s.operationsStore.read().revision, 103);
});

test("v6.1.3 CLI reads details and previews a real backup through HTTP handlers", async (t) => {
  const s = setup(t, true); const handler = createActivationOperationsHandlers(s.operations);
  const server = createServer(async (req, res) => {
    const buffers = []; for await (const chunk of req) buffers.push(chunk);
    const request = new Request(`http://127.0.0.1:${(server.address() as { port: number }).port}${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, ...(req.method === "POST" ? { body: Buffer.concat(buffers) } : {}) });
    const result = req.method === "POST" ? await handler.POST(request) : await handler.GET(request);
    res.writeHead(result.status, Object.fromEntries(result.headers)); res.end(await result.text());
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening"); t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  async function cli(args: string[]) {
    const child = spawn(process.execPath, ["scripts/activation-operations.mjs", "--url", url, ...args]); let output = ""; let errors = "";
    child.stdout.on("data", (chunk) => output += chunk); child.stderr.on("data", (chunk) => errors += chunk);
    const [exit] = await once(child, "close"); assert.equal(exit, 0, errors); return JSON.parse(output);
  }
  const detail = await cli(["--action", "review", "--manifest-digest", s.manifest.manifestDigest, "--kind", "observation"]);
  assert.equal(detail.selected.recordPage.total, 34);
  const file = path.join(s.directory, "backup.json"); writeFileSync(file, JSON.stringify(s.operations.exportBundle(false)));
  const preview = await cli(["--action", "preview-restore", "--file", file, "--expected-revision", "0"]);
  assert.equal(preview.ok, true); assert.equal(s.operationsStore.read().revision, 0);
  const result = await cli(["--action", "restore", "--file", file, "--expected-revision", "0", "--expected-state-digest", preview.stateDigest]);
  assert.equal(result.revision, 1);
});

test("v6.1.4 review handles empty configuration and API input errors without data leakage", async (t) => {
  const s = setup(t);
  const empty = createActivationOperationsService(s.ledgerStore, s.operationsStore, () => s.context, () => { throw new ActivationOperationsError("unconfigured", 503); });
  assert.equal(empty.review({}).configured, false); assert.deepEqual(empty.review({}).manifests, []);
  const handler = createActivationOperationsHandlers(s.operations);
  assert.equal((await handler.GET(new Request("http://127.0.0.1/api/experiments/activation-operations?view=review&limit=1&limit=2"))).status, 400);
  assert.equal((await handler.POST(new Request("http://127.0.0.1/api/experiments/activation-operations", { method: "POST", headers: { "content-type": "application/json" }, body: "x".repeat(2 * 1024 * 1024 + 1) }))).status, 413);
  const response = await handler.POST(new Request("http://127.0.0.1/api/experiments/activation-operations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "admit-decision", expectedRevision: 0, envelopeDigest: digest("decision") }) }));
  assert.equal(response.status, 400);
});
