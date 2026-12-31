import test from "node:test";
import assert from "node:assert/strict";
import { profile, sourceA, sourceB, exampleMessages, declaration } from "./fixtures/recheck-sample";
import {
  readProfile,
  aliasesFor,
  configComparison,
  translated,
  embeddedProfile,
} from "@/features/benchmark/recheck-config";
import {
  reviewSource,
  reviewNeeds,
  progressOf,
  readReviewFile,
  canTransferRules,
  bindingFor,
  readBinding,
  saveBinding,
  bindingChanges,
  reviewCounts,
} from "@/features/benchmark/recheck-review";
import { gradePair, exampleRules, scrubRules, validRules } from "@/features/benchmark/recheck-rules";
const read = (o: unknown) => readProfile(JSON.stringify(o));
const A = read(profile());
const B = read(profile("look_up"));
test("01-05 · read by bytes regardless of filename. A partial or unsupported response cannot look like no calls", async () => {
  assert.equal(await readReviewFile(new File([sourceA], "bogus.dat")), sourceA);
  await assert.rejects(
    readReviewFile({ size: 128 * 1024 + 1, arrayBuffer: async () => assert.fail("must check size first") }),
  );
  await assert.rejects(readReviewFile(new File([Uint8Array.of(255)], "bad.json")));
  assert.equal(
    progressOf((await reviewSource('{"done":true,"message":{"role":"assistant","content":"hello"}}')).trace),
    "plain",
  );
  for (const raw of [
    "",
    "{}",
    '{"done":false,"message":{"content":"hello"}}',
    '{"format":"future","messages":[]}',
  ])
    assert.equal(progressOf((await reviewSource(raw)).trace), "invalid");
  const a = await reviewSource(sourceA),
    b = await reviewSource(sourceB);
  assert.notEqual(a.digest, b.digest);
  assert.equal(a.trace.calls[0].message, 2);
  assert.equal(a.trace.calls[1].state, "returned");
  assert.equal(a.trace.calls[1].resultMessage, 5);
});
test("06 · unsafe and unsupported constraints stop comparison instead of silently narrowing the schema", () => {
  for (const extra of [
    { authorization: "no" },
    { headers: {} },
    { handler: "print" },
    { api_key: "x" },
    { network: { executor: "off" } },
    { callback: null },
    { url: "a" },
  ])
    assert.throws(() => read({ ...profile(), ...extra }));
  for (const bad of [
    { $ref: "file:///local#" },
    { pattern: "a" },
    { required: ["unknown"] },
    { enum: [1, 1] },
    { type: "future" },
    { properties: { x: { command: "x" } } },
  ])
    assert.throws(() => read({ tools: [{ type: "function", name: "foo", parameters: bad }] }));
  assert.throws(() => readProfile('{"tools":[],"tools":[]}'));
  assert.throws(() => read({ tools: [declaration(), declaration()] }));
  assert.equal(embeddedProfile('{"tool_choice":"none","tools":"bad"}'), null);
  assert.equal(embeddedProfile('{"done":true}'), undefined);
});
test("07 · unknown choice is not auto; named, none and required survive", () => {
  const many = ["auto", "none", "required", undefined, { type: "function", function: { name: "lookup" } }].map(
    (tool_choice) => read({ ...profile(), tool_choice }),
  );
  assert.deepEqual(
    many.map((o) => o.choice),
    ["auto", "none", "required", "unknown", "named"],
  );
  for (const l of many)
    for (const r of many)
      assert.equal(configComparison({ A: l, B: r }, []).valid, l === r && l.choice !== "unknown");
  assert.throws(() => read({ ...profile(), tool_choice: { type: "function", name: "invalid" } }));
  assert.throws(() => read({ tools: [], tool_choice: "required" }));
});
test("08 · set order is irrelevant, required/type/enum drift are individually visible", () => {
  const changed = declaration();
  const p = changed.function.parameters;
  const variant = () => read({ tools: [changed], tool_choice: "auto" });
  const origin = variant();
  p.properties.sku.enum.reverse();
  assert.equal(configComparison({ A: origin, B: variant() }, []).valid, true);
  p.properties.sku.type = "number";
  p.properties.sku.enum.push("0031");
  p.required.push("quantity");
  const d = configComparison({ A: origin, B: variant() }, []);
  assert.equal(d.valid, false);
  assert.deepEqual(d.changes.map((v) => v.field).sort(), ["enum", "required", "type"]);
  assert.ok(!JSON.stringify(d.changes).includes("0031"));
});
test("09-10 · an unambiguous alias requires confirmation; rules compare transformed copies only", async () => {
  const proposed = aliasesFor(A, B);
  assert.deepEqual(proposed, [{ from: "look_up", to: "lookup" }]);
  assert.deepEqual(
    aliasesFor(A, read({ ...profile(), tools: [declaration("look_up"), declaration("look-up")] })),
    [],
  );
  assert.equal(configComparison({ A, B }, []).valid, false);
  assert.equal(configComparison({ A, B }, [{ from: "reserve", to: "lookup" }]).valid, false);
  assert.equal(configComparison({ A, B }, proposed).valid, true);
  const inputs = { A: await reviewSource(sourceA), B: await reviewSource(sourceB) };
  const pair = translated(inputs, proposed);
  assert.equal(inputs.B.trace.calls[0].name, "look_up");
  assert.equal(pair.B?.trace.calls[0].name, "lookup");
  const grades = gradePair(pair, exampleRules);
  assert.equal(grades.A?.verdict, "fail");
  assert.equal(grades.B?.verdict, "pass");
  assert.deepEqual(
    reviewNeeds(inputs, grades, {}, true).map((c) => c.action),
    ["inspect", "done"],
  );
  assert.equal(reviewNeeds(inputs, grades, {}, false)[1].action, "compare");
});
test("36–37 · rule sharing discards content and never grants execution permission", () => {
  const scrubbed = scrubRules(exampleRules);
  assert.doesNotMatch(scrubbed, /lookup|reserve|order|0032|0012/);
  assert.equal(validRules(scrubbed), false);
  assert.equal(canTransferRules(exampleRules), true);
  for (const item of [
    { api_key: "private" },
    { auth: "s" },
    { nested: [{ header: "secret" }] },
    { location: "file:///Users/x" },
    { host: "private" },
    { user: "u@example.com" },
  ])
    assert.equal(canTransferRules(JSON.stringify({ steps: [{ name: "lookup", arguments: item }] })), false);
});
test("40-43 · critical errors first, missing host before any possible re-submission; counts cannot leak contents", async () => {
  const events = exampleMessages();
  const partial = async (n: number) => reviewSource(JSON.stringify({ messages: events.messages.slice(0, n) }));
  const inputs = { A: await partial(3), B: await partial(2) };
  const plan = reviewNeeds(inputs, {}, { A: 80 }, true);
  assert.deepEqual(
    plan.map((v) => [v.action, v.time]),
    [
      ["answer", 80],
      ["host", undefined],
    ],
  );
  assert.ok(
    reviewNeeds(inputs, { A: { verdict: "fail", critical: true, paths: ["/secret"] } }, { A: 10 }, true)[0]
      .critical,
  );
  const counts = reviewCounts(inputs, { A: { verdict: "pass", critical: false, paths: ["/secret"] } });
  assert.doesNotMatch(counts, /local|secret|lookup|private|0032|fixture|0012|[0-9a-f]{32}/i);
  assert.equal(JSON.parse(counts).counts.passed, 0);
  assert.equal(JSON.parse(counts).counts.pending, 2);
  assert.ok(Object.values(JSON.parse(counts).counts).every(Number.isInteger));
});
test("44–45 · match exact files, rule text, attached request and translations; tampered link files rejected", async () => {
  const inputs = { A: await reviewSource(sourceA), B: await reviewSource(sourceB) };
  const aliases = aliasesFor(A, B);
  const binding = await bindingFor(inputs, exampleRules, aliases);
  const file = await saveBinding(binding),
    prior = await readBinding(file);
  assert.doesNotMatch(file, /0032"|look_up|lookup|reserve|LOCAL_TEST_ONLY/);
  assert.deepEqual(bindingChanges(prior, binding), []);
  const changed = await bindingFor({ ...inputs, A: await reviewSource(sourceA + "\n") }, exampleRules + " ", []);
  assert.deepEqual(bindingChanges(prior, changed), ["A", "rules", "aliases"]);
  const removed = await bindingFor({ A: inputs.A }, exampleRules, []);
  assert.deepEqual(bindingChanges(prior, removed), ["B", "configB", "aliases"]);
  for (const raw of [
    file.replace("v1", "v2"),
    file.replace("{", '{ "host":"x",'),
    file.replace(inputs.A.digest, inputs.B.digest),
    file.replace("{", '{ "A":null,'),
  ])
    await assert.rejects(readBinding(raw));
});

test("07/40 · original tool policy takes precedence over an otherwise passing rule", async () => {
  const record = exampleMessages();
  const disabled = await reviewSource(JSON.stringify({ ...record, tool_choice: "none" }));
  assert.equal(disabled.policyIssue, "disabled");
  const plain = { messages: [{ role: "assistant", content: "No call." }] };
  for (const raw of ["", exampleRules]) {
    const grades = gradePair({ A: disabled }, raw);
    assert.equal(grades.A?.critical, true);
    assert.ok(grades.A?.paths.includes("/request/disabled"));
    assert.equal(JSON.parse(reviewCounts({ A: disabled }, grades)).counts.blocked, 1);
  }
  const source = async (change: object) => reviewSource(JSON.stringify({ ...record, ...change }));
  assert.equal((await source({ ...plain, tool_choice: "required" })).policyIssue, "required");
  assert.equal((await source({ tool_choice: { type: "function", name: "reserve" } })).policyIssue, "named");
  assert.equal((await source({ tool_choice: { type: "function", name: "lookup" } })).policyIssue, undefined);
  assert.equal((await source({ tools: [declaration("other")] })).policyIssue, "undeclared");
  assert.equal((await source({ messages: [], tool_choice: "required" })).policyIssue, undefined);
});
test("36/37 · private field selectors must not be shared as literal final rules or result pointers", () => {
  for (const key of ["password", "authoriZation", "access_token", "api.key", "密碼", "api\u200Bkey"]) {
    const raw = JSON.stringify({
      steps: [{ name: "lookup" }],
      final: { version: 1, fields: [{ key, type: "string", equals: "private" }] },
    });
    assert.equal(validRules(raw), true);
    assert.equal(canTransferRules(raw), false);
    assert.doesNotMatch(scrubRules(raw), /private/);
    for (const field of ["result", "argument"]) {
      const rule = JSON.stringify({
        steps: [{ name: "lookup" }],
        links: [{ from: 1, to: "final", argument: "/order", result: "/order", [field]: "/customer/" + key }],
      });
      assert.equal(validRules(rule), !key.includes("\u200B"));
      assert.equal(canTransferRules(rule), false);
    }
  }
});
