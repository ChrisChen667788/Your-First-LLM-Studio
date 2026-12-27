import assert from "node:assert/strict";
import test from "node:test";
import {
  blankSampling,
  compareSampling,
  readSampling,
  samplingEstimate,
  samplingExample,
  type SamplingDraft,
  type SamplingProblem,
} from "../features/benchmark/sampling-review";
const draft = (
  request: string,
  endpoint: SamplingDraft["endpoint"] = "chat",
  extra: Partial<SamplingDraft> = {},
): SamplingDraft => ({ ...blankSampling()[0], endpoint, request, ...extra });
const evidence = (d: SamplingDraft) => {
  const r = readSampling(d);
  assert.ok(r.ok, JSON.stringify(r));
  return r.data;
};
const endpoint = (request: string, source: SamplingDraft["endpoint"] = "chat") => evidence(draft(request, source));
const compare = (a: string, b: string) => compareSampling(endpoint(a), endpoint(b));
const reject = (draft: SamplingDraft, problem: SamplingProblem) =>
  assert.deepEqual(readSampling(draft), { ok: false, problem });
test("4.20.1 native Ollama accepts only options", () => {
  assert.equal(endpoint('{"options":{"num_predict":-1}}', "ollama").request.budget?.value, -1);
  reject(draft('{"temperature":0}', "ollama"), "level");
});
test("4.20.2 Chat Completions reads declared top-level parameters", () => {
  assert.equal(endpoint('{"max_tokens":10}').request.budget?.field, "max_tokens");
  reject(draft('{"options":{"top_p":0.1}}'), "level");
});
test("4.20.3 native LM Studio requires its own field names", () => {
  assert.equal(endpoint('{"min_p":0.1,"max_output_tokens":10}', "lmstudio").request.min_p?.value, 0.1);
  reject(draft('{"max_tokens":2}', "lmstudio"), "fields");
  reject(draft('{"temperature":1.1}', "lmstudio"), "number");
});
test("4.20.4 mixed calls never silently choose an option", () => {
  reject(draft('{"options":{},"temperature":0}', "ollama"), "level");
  reject(draft('{"options":{},"temperature":0}', "chat"), "level");
});
test("4.20.5 no endpoint inference, and no default request when it is blank", () => {
  reject(draft('{"options":{}}', ""), "endpoint");
  reject(draft("", "chat"), "empty");
});
test("4.21.1 zero differs from absent", () => {
  const row = compare('{"temperature":0}', "{}").rows[0];
  assert.equal(row.intent, "unknown");
  assert.equal(row.sides[0].request?.value, 0);
  assert.equal(row.sides[1].request, undefined);
});
test("4.21.2 top p and k occupy different dimensions with separate bounds", () => {
  assert.deepEqual(compare('{"top_p":1,"top_k":3}', '{"top_p":0.5,"top_k":4}').changed, ["top_p", "top_k"]);
  reject(draft('{"top_p":2}'), "number");
  reject(draft('{"top_k":3.1}'), "number");
});
test("4.21.3 task selection and generation seed cannot discharge one another", () => {
  const a = evidence(draft('{"seed":42}', "chat", { selectionSeed: "x" }));
  const r = compareSampling(a, { ...a, selectionSeed: "y" });
  assert.equal(r.selection, "different");
  assert.equal(r.rows[0].intent, "equal");
  assert.equal(r.action, "align");
  assert.doesNotMatch(JSON.stringify(r), /"x"|"y"/);
});
test("4.21.4 repetition and frequency penalties never align", () => {
  const r = compare('{"repeat_penalty":1}', '{"frequency_penalty":1}');
  assert.equal(r.unclear, 2);
  assert.deepEqual(r.changed, []);
  reject(draft('{"frequency_penalty":3}'), "number");
});
test("4.21.5 conflicting limits reject even null, distinct spellings remain distinct", () => {
  reject(draft('{"max_tokens":null,"max_completion_tokens":12}'), "budget");
  assert.equal(compare('{"max_tokens":1}', '{"max_completion_tokens":1}').rows[0].intent, "field");
});
test("4.22.1 a named preset is not evidence", () => {
  const a = evidence(draft("{}", "chat", { preset: true }));
  assert.equal(compareSampling(a, a).rows.length, 0);
  reject(draft('{"preset":"private"}'), "fields");
});
test("4.22.2 a request echo or unrelated metadata cannot establish service acceptance", () => {
  for (const reported of ['{"temperature":0}', '{"usage":{}}', '{"effective_parameters":{},"extra":true}'])
    reject(draft("{}", "chat", { reported }), "evidence");
  const a = evidence(draft('{"temperature":0}', "chat", { reported: '{"effective_parameters":{"temperature":0}}' }));
  assert.equal(compareSampling(a, a).unverified, 0);
});
test("4.22.3 explicit null stays distinct from omission", () => {
  const a = evidence(
    draft('{"temperature":null}', "chat", { reported: '{"effective_parameters":{"temperature":null}}' }),
  );
  const row = compareSampling(a, endpoint("{}")).rows[0];
  assert.equal(row.sides[0].reported?.value, null);
  assert.equal(row.sides[1].reported, undefined);
  assert.equal(row.intent, "unknown");
});
test("4.22.4 same request and mismatched report requires alignment", () => {
  const a = evidence(draft('{"seed":1}', "chat", { reported: '{"effective_parameters":{"seed":2}}' }));
  const r = compareSampling(a, a);
  assert.equal(r.mismatches, 1);
  assert.equal(r.action, "align");
  assert.equal(samplingEstimate(r, 1, 1), null);
});
test("4.22.5 older records never acquire defaults", () => {
  const r = compare('{"top_k":0}', '{"top_k":0}');
  assert.equal(r.unverified, 1);
  assert.equal(r.action, "verify");
});
test("4.23.1 unsupported inputs produce a fixed error, never raw data", () => {
  for (const k of ["messages", "api_key", "prompt", "model", "__proto__", "constructor"])
    reject(draft('{"' + k + '":"private"}'), "fields");
});
test("4.23.2 UTF-8 size and nested depth limits apply to both areas", () => {
  reject(draft("字".repeat(3000)), "large");
  reject(draft('{"a":{"b":{"c":{"d":{"e":0}}}}}'), "depth");
  reject(draft("{}".padEnd(5000), "chat", { reported: "{}".padEnd(3200) }), "large");
});
test("4.23.3 escaped duplicates, overflow, underflow, unsafe integers and lossy spelling", () => {
  reject(draft('{"seed":0,"\\u0073eed":0}'), "duplicate");
  for (const n of ["1e309", "1e-400", "1.0000000000000000001", "9007199254740992"])
    reject(draft('{"temperature":' + n + "}"), "number");
  reject(draft('{"seed":1.0}'), "number");
  reject(draft('{"seed":false}'), "number");
});
test("4.24.2 list changes by parameter regardless of order", () => {
  const r = compare('{"top_p":0.7,"temperature":0,"seed":0}', '{"seed":0,"temperature":1,"top_p":0.8}');
  assert.deepEqual(r.changed, ["temperature", "top_p"]);
});
test("4.24.3 multiple factors cannot yield a single-cause recommendation", () => {
  assert.equal(compare('{"temperature":0,"seed":0}', '{"temperature":1,"seed":1}').action, "isolate");
  assert.equal(compareSampling(endpoint("{}", "chat"), endpoint("{}", "lmstudio")).action, "align");
});
test("4.24.4 one shared control plus each changed value independently", () => {
  const r = compare('{"temperature":0,"seed":0}', '{"temperature":1,"seed":1}');
  assert.equal(samplingEstimate(r, 5, 2), 30);
  assert.equal(samplingEstimate(compare('{"seed":0}', '{"seed":0}'), 2, 2), 8);
  for (const n of [0, 1.5, 257, Infinity]) assert.equal(samplingEstimate(r, n, 2), null);
  assert.equal(samplingEstimate(r, 2, 11), null);
});
test("4.24.5 + 4.29.1 the example isolates top_p without sending anything", () => {
  const [a, b] = samplingExample().map(evidence);
  const r = compareSampling(a, b);
  assert.equal(r.action, "trial");
  assert.deepEqual(r.changed, ["top_p"]);
  assert.equal(samplingEstimate(r, 1, 2), 4);
  assert.equal(r.dispatched, 0);
});
