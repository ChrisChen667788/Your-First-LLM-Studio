import assert from "node:assert/strict";
import test from "node:test";
import {
  handoverChain,
  matchHandover,
  parseHandoverRequest,
  originalResult,
  RequestError,
  type RequestProblem,
  type RequestRole,
} from "@/features/benchmark/handover-request";
import { reviewSource } from "@/features/benchmark/recheck-review";

const json = (v: unknown) => JSON.stringify(v, null, 2);
const parse = (o: unknown, role?: RequestRole) => parseHandoverRequest(json(o), role);
const fails = (o: unknown, reason: RequestProblem, role?: RequestRole) =>
  assert.throws(
    () => parse(o, role),
    (e: unknown) => e instanceof RequestError && e.reason === reason,
  );
const invoke = (id: string | undefined = "X", sku = "0032", name = "lookup") => ({
  type: "function",
  id,
  function: { name, arguments: JSON.stringify({ sku }) },
});
const assistant = (...ids: string[]) => ({ role: "assistant", tool_calls: ids.map((id) => invoke(id)) });
const result = (tool_call_id = "X", content: unknown = '{"sku":"0032"}') => ({
  role: "tool",
  tool_call_id,
  content,
});
const user = { role: "user", content: "我的库存" };
const call = assistant("X"),
  output = result();
const source = (...messages: unknown[]) => reviewSource(json({ messages }));
const host = () => source(user, call, output);
const req = (...messages: unknown[]) => parse({ model: "local", messages });
const identity = { service: "lab", instance: "one", session: "a" };
const fn = { type: "function_call", name: "lookup", arguments: '{"sku":"0032"}', id: "item-1", call_id: "X" };
const returned = { type: "function_call_output", call_id: "X", output: output.content };
const response = (id: string, previous_response_id?: string, output: unknown[] = [fn]) => ({
  id,
  object: "response",
  status: "completed",
  previous_response_id,
  output,
});
const parent = (id: string, previous?: string) =>
  parse({ ...identity, response: response(id, previous) }, "response");
const next = (previous_response_id = "r2") =>
  parse({ ...identity, request: { previous_response_id, input: [returned] } });
test("02 · role selection separates an ambiguous bundle and protects the original request", () => {
  const request = { model: "m", messages: [user], tools: [], tool_choice: "none" };
  const host = { messages: [user, call, output] };
  const full = { request, response: response("r1"), host };
  fails(full, "choose");
  assert.deepEqual(parse(full, "request").body, request);
  assert.equal(parse(full, "response").responseId, "r1");
  assert.equal(parse(full, "host").role, "host");
  assert.equal(parse(response("r1")).role, "response");
  fails(response("r1"), "response", "request");
  fails({ messages: [user, call, output] }, "choose");
  assert.equal(parse({ format: "studio.tool-messages.v1", ...host }).role, "host");
  fails({ request: response("r1") }, "response", "request");
  fails({ response: [response("r1"), response("r2")] }, "unsupported", "response");
});
test("04/06 · preserve message coordinates, opaque tool strings, primitive types and ID evidence", async () => {
  const s = await host();
  const text = json({ model: "M", messages: [user, call, output] });
  const q = parseHandoverRequest(text);
  const m = matchHandover(s, 0, q);
  assert.equal(m.status, "both");
  assert.equal(m.link, "id");
  assert.equal(m.call?.message, 2);
  assert.equal(m.result?.message, 3);
  assert.equal(text.split("\n")[m.result!.line - 1].trim(), "{");
  assert.equal(m.original, output.content);
  assert.equal(m.result?.result?.raw, output.content);
  assert.equal(originalResult(s, 0), output.content);
  assert.equal(matchHandover(s, 0, req(user)).link, "none");
  assert.equal(matchHandover(s, 0, req(user), true).link, "manual");
  const changed = matchHandover(s, 0, req(call, result("X", null)));
  assert.equal(changed.result?.result?.raw, null);
  assert.equal(matchHandover(s, 0, req(call, result("Z"))).status, "call");
});
test("07 · Ollama may return only tool_name after an ID-bearing call; unresolved parallel names never guess", async () => {
  const event = (n: string) => ({ role: "tool", tool_name: n, content: output.content });
  const second = { role: "assistant", tool_calls: [invoke("Y", "0032", "submit")] };
  const poll = { role: "assistant", tool_calls: [invoke("Z")] };
  const messages = [user, call, event("lookup"), second, event("submit"), poll, event("lookup")];
  const log = await source(...messages);
  const request = req(...messages);
  assert.equal(request.protocol, "ollama");
  for (let i = 0; i < 3; i++) {
    const m = matchHandover(log, i, request);
    assert.equal(m.status, "both");
    assert.equal(m.result?.message, 4 + 2 * i - 1);
  }
  const both = req(assistant("X", "Y"), event("lookup"), event("lookup"));
  assert.equal(matchHandover(await host(), 0, both).status, "ambiguous");
  const noId = { role: "assistant", tool_calls: [{ function: { name: "lookup", arguments: { sku: "0032" } } }] };
  assert.equal(matchHandover(await host(), 0, req(noId, event("lookup"))).link, "content");
});
test("08 · Responses output is keyed by call_id, never the assistant item ID", async () => {
  const s = await host();
  const m = matchHandover(s, 0, parse({ input: [fn, returned] }));
  assert.equal(m.status, "both");
  assert.equal(m.result?.result?.raw, output.content);
  const wrong = { ...returned, call_id: fn.id };
  assert.equal(matchHandover(s, 0, parse({ input: [fn, wrong] })).status, "item");
  const original = await reviewSource(json(response("r1")));
  assert.equal(matchHandover(original, 0, parse({ input: [wrong] })).locations[0].message, 1);
});
test("09 · LM Studio saved reference by itself cannot prove reconstruction", async () => {
  const q = parse({ protocol: "lmstudio", model: "local", previous_response_id: "resp" });
  assert.equal(q.protocol, "lmstudio");
  assert.equal(q.messages, 0);
  assert.equal(matchHandover(await host(), 0, q).status, "reference");
  assert.equal(handoverChain(q).state, "missing");
});
test("10/18 · a Promptfoo JSON blob, pasted result and function example remain ordinary text", async () => {
  const s = await host();
  const nested = JSON.stringify([user, call, output]);
  for (const text of [nested, JSON.stringify(nested), output.content]) {
    const q = parse({ renderedRequest: { model: "m", messages: [{ role: "user", content: text }] } });
    assert.equal(matchHandover(s, 0, q).status, "text");
    assert.equal(
      q.points.some((p) => p.result),
      false,
    );
  }
  assert.equal(parse({ renderedPrompt: nested }).stringified, true);
  assert.equal(
    matchHandover(s, 0, req({ role: "assistant", content: "<tool_call>lookup</tool_call>" })).status,
    "neither",
  );
  assert.equal(matchHandover(s, 0, req({ role: "assistant", content: "{{ run() }}" })).status, "neither");
});
test("11–13 · unsorted ancestry, holes, sibling branches and independently selected alternatives", () => {
  const a = parent("r1"),
    b = parent("r2", "r1"),
    c = parent("r3", "r2"),
    branch = parent("retry", "r1");
  const reversed = [branch, c, b, a];
  const chain = handoverChain(next("r3"), reversed);
  assert.equal(chain.state, "linked");
  assert.deepEqual(chain.parents, [a, b, c]);
  assert.deepEqual(chain.branches, [branch]);
  assert.deepEqual(handoverChain(next("retry"), reversed).parents, [a, branch]);
  assert.equal(handoverChain(next("r3"), [a, c]).state, "missing");
  assert.equal(handoverChain(next("r3"), [a, { ...b, session: "b" }, c]).state, "scope");
  assert.equal(handoverChain(next(), [a, { ...b, service: "other" }]).state, "scope");
  assert.equal(handoverChain(next(), [a, { ...b, instance: undefined }]).state, "scope");
});
test("12/14/15 · bounded references, restarts, clock reversals, ID conflicts, explicit overlap", () => {
  const a = parent("r1"),
    b = parent("r2", "r1");
  assert.equal(handoverChain(next(), [a, b, b]).duplicate, false);
  assert.equal(
    handoverChain(parse({ ...identity, input: [fn, returned], previous_response_id: "r2" }), [a, b]).duplicate,
    true,
  );
  assert.equal(handoverChain(next(), [a, b, { ...b, instance: "two" }]).state, "instance");
  assert.equal(handoverChain(next(), [a, b, { ...b, body: { ...b.body, output: [returned] } }]).state, "conflict");
  assert.equal(handoverChain({ ...next(), atMs: 5 }, [a, { ...b, atMs: 6 }]).state, "conflict");
  assert.equal(handoverChain(next(), [parent("r1", "r2"), b]).state, "cycle");
  const many = Array.from({ length: 33 }, (_, i) => parent("r" + i, i ? "r" + (i - 1) : undefined));
  assert.equal(handoverChain(next("r32"), many).state, "limit");
});
test("16–17 · explicit pair states and different questions or sessions cannot inherit one another", async () => {
  const s = await host();
  assert.deepEqual(
    [req(user), req(user, call), req(user, output), req(user, call, output)].map(
      (q) => matchHandover(s, 0, q).status,
    ),
    ["neither", "call", "result", "both"],
  );
  const other = { role: "user", content: "另一件事" };
  for (const q of [req(other, call, output), req(user, call, other, output), req(user, call, output, other)]) {
    const m = matchHandover(s, 0, q);
    assert.equal(m.status, "question");
    assert.equal(m.result, undefined);
    assert.ok(m.locations.length > 0);
  }
  const x = await reviewSource(json({ session_id: "a", messages: [user, call, output] }));
  assert.equal(
    matchHandover(x, 0, parse({ session_id: "b", model: "m", messages: [user, call, output] })).status,
    "session",
  );
});
test("19–20 · out-of-order parallel ID results, early consumers and repeated error location", async () => {
  const s = await host();
  const parallel = req(assistant("X", "Y"), result("Y"), output);
  assert.equal(matchHandover(s, 0, parallel).result?.message, 3);
  assert.equal(matchHandover(s, 0, req(output, call)).status, "order");
  assert.equal(matchHandover(s, 0, req(call, assistant("Y"), output)).status, "order");
  const m = matchHandover(s, 0, req(call, result("X", { error: "retry" }), output));
  assert.equal(m.status, "conflict");
  assert.deepEqual(
    m.locations.map((p) => p.message),
    [2, 3],
  );
  assert.equal(m.result, undefined);
  assert.equal(matchHandover(s, 0, req(call, output, assistant("Y"))).repeated, 1);
});
test("46 · Unicode and escaped nested result preserved; malformed, truncated and oversized files rejected", async () => {
  const raw = JSON.stringify(JSON.stringify({ memo: "中文内容".repeat(5000) }));
  const message = { ...result("X", raw), summary: true, redacted: ["/private"] };
  const s = await source(call, message);
  const m = matchHandover(s, 0, req(call, message));
  assert.equal(m.original, raw);
  assert.equal(m.result?.result?.raw, raw);
  assert.deepEqual(m.result?.result?.redacted, ["/private"]);
  assert.equal(m.result?.result?.summary, true);
  for (const redacted of [["~"], ["/x", "/x"], ["/a~2b"]])
    fails({ model: "m", messages: [{ ...message, redacted }] }, "invalid");
  for (const raw of [
    '{"messages":[',
    '{"model":"m","messages":[],"messages":[]}',
    '{"model":"m","messages":[{"role":"tool","content":1e100}]}',
  ]) {
    assert.throws(() => parseHandoverRequest(raw), RequestError);
  }
  fails({ model: "m", messages: [{ role: "user", content: "中".repeat(65536) }] }, "limit");
});
test("07/17 · an unscoped return cannot complete an explicitly scoped group; native Ollama output formats remain valid", async () => {
  const s = await reviewSource(
    json({
      messages: [
        { ...call, session_id: "one" },
        { ...output, session_id: "one" },
      ],
    }),
  );
  const partial = req({ ...call, session_id: "one" }, output);
  assert.equal(matchHandover(s, 0, partial).status, "session");
  for (const format of ["json", { type: "object", properties: { quantity: { type: "integer" } } }])
    assert.equal(parse({ model: "m", options: {}, format, messages: [user, call, output] }).protocol, "ollama");
  fails({ model: "m", messages: [user], format: "studio.tool-request.v99" }, "unsupported");
});
test("18 · tool results repeated as assistant prose retain location but cannot prove delivery", async () => {
  const s = await host();
  const m = matchHandover(s, 0, req(user, call, { role: "assistant", content: "Report " + output.content }));
  assert.equal(m.status, "text");
  assert.equal(m.locations.at(-1)?.message, 3);
  assert.equal(m.result, undefined);
});
test("07/15 · a single request without a scoped key cannot select between original sessions", async () => {
  const scoped = (session_id: string) => [call, output].map((row) => ({ ...row, session_id }));
  const s = await source(...scoped("one"), ...scoped("two"));
  assert.equal(matchHandover(s, 1, req(call, output)).status, "ambiguous");
  assert.equal(matchHandover(s, 1, req(...scoped("two"))).status, "both");
  const repeated = await source(call, output, assistant("Z"), result("Z"));
  const callNoId = {
    role: "assistant",
    tool_calls: [{ function: { name: "lookup", arguments: { sku: "0032" } } }],
  };
  assert.equal(
    matchHandover(repeated, 0, req(callNoId, { role: "tool", tool_name: "lookup", content: output.content }))
      .status,
    "ambiguous",
  );
});
test("20 · conflicting privacy declarations cannot be hidden by identical output bytes", async () => {
  const s = await host();
  const m = matchHandover(s, 0, req(call, output, { ...output, summary: true }));
  assert.equal(m.status, "conflict");
  assert.equal(m.locations.length, 2);
  fails({ ...response("r"), truncated: true }, "response");
});
