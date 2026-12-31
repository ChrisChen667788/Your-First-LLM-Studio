import test from "node:test";
import assert from "node:assert/strict";
import { sample, finalRules } from "./fixtures/handover-sample";
import { reviewSource } from "@/features/benchmark/recheck-review";
import {
  initialSelection,
  inspectTurn,
  firstGap,
  compareTurns,
  type TurnSelection,
} from "@/features/benchmark/handover-check";
import {
  turnFile,
  shareCounts,
  defaultChecklist,
  readChecklist,
  makeManifest,
  reconnect,
  readTurnFiles,
} from "@/features/benchmark/handover-files";

const a = sample(),
  b = sample("B");
async function analyze(
  s = a,
  raw = s.raw,
  server = raw === s.raw ? JSON.stringify(s.server) : "",
  answer = raw === s.raw ? s.answer : "",
  other: Partial<TurnSelection> = {},
) {
  const source = await reviewSource(s.host);
  const files = {
    request: await turnFile(raw),
    parents: [],
    answer: answer ? await turnFile(answer) : undefined,
    server: server ? await turnFile(server) : undefined,
  };
  return inspectTurn(source, { ...initialSelection(source), materials: files, ...other }, finalRules)!;
}
test("01–05 · attachments are content-bound and stale reads stop before processing other files", async () => {
  const file = (raw: string) => new File([raw], "same.json");
  const list = await readTurnFiles([file(a.raw), file(a.raw), file(b.raw)], () => true);
  assert.equal(list.length, 2);
  const parents = Array.from({ length: 32 }, (_, i) => file(String(i).padEnd(131072)));
  assert.equal((await readTurnFiles([...parents, file(a.raw)], () => true)).length, 33);
  assert.deepEqual(await readTurnFiles([file(a.raw), file("")], () => false), []);
  await assert.rejects(readTurnFiles(Array(37).fill(file("x")), () => true));
  await assert.rejects(readTurnFiles([file("界".repeat(50000))], () => true));
  await assert.rejects(analyze(a, a.repeat));
  const dual = JSON.stringify({ request: a.request, response: JSON.parse(a.repeat) });
  await assert.rejects(analyze(a, dual), { reason: "choose" });
  assert.equal((await analyze(a, dual, "", "", { role: "request" })).match.status, "both");
});
test("11–15/43 · linked items stay distinct from explicit calls and sibling previews survive a round trip", async () => {
  const source = await reviewSource(a.host);
  const files = { request: await turnFile(a.chain), parents: await Promise.all(a.parents.map(turnFile)) };
  const mark = { ...initialSelection(source), branch: files.parents[1].digest };
  const row = inspectTurn(source, { ...mark, materials: files }, "")!;
  assert.equal(row.match.status, "result");
  assert.equal(row.priorCall, true);
  assert.deepEqual(
    row.chain.parents.map((r) => r.responseId),
    ["p", "q"],
  );
  assert.deepEqual(
    row.branchChain?.parents.map((r) => r.responseId),
    ["p", "r"],
  );
  assert.equal(row.stats.paired, false);
  assert.equal(firstGap(row), "server");
  const key = await turnFile(await makeManifest(source.digest, files, mark, ""));
  const { bookmark, materials, missing } = await reconnect(
    [key, files.request, files.parents[0]],
    source.digest,
    "",
  );
  assert.deepEqual(missing, ["parent", "branch"]);
  const partial = inspectTurn(source, { ...bookmark, materials }, "")!;
  assert.equal(firstGap(partial), "parent");
  assert.equal(partial.match.status, "result");
  const orphan = await reconnect([key, files.request, files.parents[0], files.parents[1]], source.digest, "");
  const unlinked = inspectTurn(source, { ...orphan.bookmark, materials: orphan.materials }, "")!;
  assert.equal(unlinked.branchChain, undefined);
  assert.equal(firstGap(unlinked), "parent");
});
test("31–35 · input parity requires the same business task and independent matching render evidence", async () => {
  const left = await analyze(),
    right = await analyze(b);
  const compare = (row: typeof right) => compareTurns(left, row, true, true, []);
  assert.equal(compareTurns(left, right, false, true, []), "task");
  assert.equal(compareTurns(left, right, true, false, []), "source");
  assert.equal(compare(left), "same");
  assert.equal(compare(right), "aligned");
  assert.equal(compare(await analyze(b, b.raw, "")), "input");
  const variant = (changes: object) =>
    analyze(b, JSON.stringify({ ...b.meta, request: { ...b.request, ...changes } }));
  assert.equal(compare(await variant({ instructions: "different" })), "system");
  assert.equal(compare(await variant({ tool_choice: "none" })), "policy");
  assert.equal(compare(await variant({ format: "json" })), "options");
  assert.equal(compare(await variant({ authorization_policy: "changed" })), "options");
  const changed = JSON.stringify({
    ...b.server,
    effective: { ...b.server.effective, renderedIds: [1, 2, 4], inputIds: [1, 2, 4] },
  });
  assert.equal(compare(await analyze(b, b.raw, changed)), "input");
  const noResult = await analyze({ ...b, host: b.host.replaceAll("0012", "0001") });
  assert.equal(compare(noResult), "result");
});
test("35–37 · first loss, wrapping and answer grade remain independent", async () => {
  const missing = await analyze(a, a.missing, "", JSON.stringify(JSON.parse(a.answer).response));
  assert.equal(missing.verdict, "pass");
  assert.equal(missing.response?.bound, false);
  assert.equal(firstGap(missing), "request");
  assert.equal(firstGap(await analyze(a, a.wrapped)), "wrapping");
  const mapping = { from: "/order", to: "/data/order", type: "string" as const };
  assert.equal(firstGap(await analyze(a, a.wrapped, "", "", { mapping })), "server");
  assert.equal(firstGap(await analyze(a, a.wrapped, "", "", { mapping: { ...mapping, to: "/bad" } })), "field");
  assert.equal(firstGap(await analyze(a, a.raw, "", a.answer)), "server");
  await assert.rejects(analyze(a, a.missing, "", a.answer));
  assert.equal(firstGap(await analyze(), true, false, true), "checked");
});
test("38–41 · a repeat is observable without asserting its cause or resubmitting a tool", async () => {
  const r = await analyze(a, a.raw, JSON.stringify(a.server), a.repeat);
  assert.equal(r.repeated, 1);
  assert.equal(r.verdict, "absent");
  assert.equal(r.stats.repeat, false);
  assert.equal(firstGap(r, true, false, true), "answer");
  const linked = await analyze(
    a,
    a.raw,
    JSON.stringify(a.server),
    JSON.stringify({ ...JSON.parse(a.answer), response: JSON.parse(a.repeat) }),
  );
  assert.equal(firstGap(linked, true, false, true), "repeated");
  const manual = await analyze(a, a.raw, JSON.stringify(a.server), JSON.stringify(JSON.parse(a.answer).response));
  assert.equal(manual.stats.answer, false);
  assert.equal(firstGap(manual, true, false, true), "answer");
  assert.equal(firstGap(await analyze(a, a.missing, "", a.repeat)), "request");
  assert.equal(firstGap(await analyze(a, a.raw, JSON.stringify(b.server))), "binding");
  assert.equal(
    firstGap(await analyze(a, a.raw, JSON.stringify({ ...a.server, events: ["start"] }))),
    "interrupted",
  );
});
test("42–45 · local manifests never provide authorization, restore by role and drop absent evidence only", async () => {
  const row = await analyze();
  const hash = row.source.digest;
  const raw = await makeManifest(hash, row.files, row.selection, finalRules);
  assert.doesNotMatch(raw, /lookup|synthetic|LOCAL_TEST_ONLY|model-A|0012"|order|sku/);
  const key = await turnFile(raw);
  const { missing, materials } = await reconnect([row.files.request, key, row.files.answer!], hash, "");
  assert.deepEqual(missing, ["server", "rules"]);
  assert.ok(materials.answer);
  assert.equal(materials.server, undefined);
  await assert.rejects(reconnect([key, row.files.request], "0".repeat(64), finalRules));
  await assert.rejects(reconnect([key, await turnFile(a.raw + " ")], hash, finalRules));
  await assert.rejects(
    reconnect([await turnFile(raw.replace('"call": 0', '"call": 1')), row.files.request], hash, finalRules),
  );
  for (const k of ["session", "token", "url", "request", "payload", "execute", "__proto__"]) {
    assert.throws(() => readChecklist(JSON.stringify({ ...defaultChecklist, [k]: "x" })));
  }
  assert.deepEqual(readChecklist(JSON.stringify(defaultChecklist)), defaultChecklist);
  const output = shareCounts([{ ...row.stats, ...{ url: "private" } }]);
  assert.doesNotMatch(output, /private|lookup|0012|synthetic|digest|[a-f0-9]{64}/);
  assert.ok(Object.values(JSON.parse(output).counts).every(Number.isInteger));
});
