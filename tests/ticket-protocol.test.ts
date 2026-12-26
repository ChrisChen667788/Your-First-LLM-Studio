import { test } from "node:test";
import assert from "node:assert/strict";
import {
  exampleProtocol,
  inspectTicketTurns,
  replayProtocol,
  type ToolTurn,
} from "@/lib/agent/ticket-protocol";
import {
  exampleForTicket,
  ticketCases,
  ticketTraceLimit,
  type TicketScenario,
} from "@/lib/agent/ticket-replay";
import { runTicketModel, ticketModels, readTicketJson } from "@/features/agent/ticket-lab";
import { POST } from "@/app/api/benchmarks/ticket-lab/route";

const turns = (s: TicketScenario = "us"): ToolTurn[] =>
  exampleForTicket(s).map((call, index) => ({
    id: "id-" + index,
    name: call.name,
    arguments: JSON.stringify(call.arguments),
  }));
const replay = (rows: unknown, scenario: TicketScenario = "us") =>
  replayProtocol(JSON.stringify(rows), scenario);
test("native event pairs require an exact tool receipt for each of the four turns", () => {
  for (const s of ["cn", "us", "gb"] as const) {
    const trace = exampleProtocol(s);
    const valid = replay(trace, s);
    assert.equal(valid.fault, undefined);
    assert.equal(valid.result.status, "passed");
    assert.deepEqual(valid.result.rows, [ticketCases[s]]);
    assert.equal(replay(trace.slice(0, -2), s).result.next, "find_ticket");
    assert.equal(replay(trace.slice(0, -1), s).fault, "reply");
    assert.equal(replay([...trace.slice(0, -1), trace[1]], s).fault, "reply");
    const retry = structuredClone(trace);
    retry[5].content = "ok";
    assert.equal(replay(retry, s).fault, "reply");
    assert.equal(replay(trace, s === "us" ? "gb" : "us").result.status, "blocked");
  }
});

test("one tool event cannot hide another turn or shadow an argument", () => {
  const raw = turns()[0].arguments;
  for (const args of [
    "null",
    "[]",
    '"text"',
    "{}",
    '{"operationId":"different","operationId":"US-031"}',
    String.raw`{"operationId":"different","oper\u0061tionId":"US-031"}`,
    '{"operationId":{"nested":"US-031"}}',
    raw + '},{"name":"request_approval","arguments":' + turns()[1].arguments,
    raw + " ".repeat(ticketTraceLimit),
    raw + "汉".repeat(3000),
  ]) {
    const events = turns();
    events[0].arguments = args;
    const checked = inspectTicketTurns(events, "us");
    assert.notEqual(checked.result.status, "passed");
    assert.equal(checked.result.rows.length, 0);
    const wire = exampleProtocol("us");
    wire[0].tool_calls![0].function.arguments = args;
    assert.notEqual(replay(wire).result.status, "passed");
  }
  for (const amount of ["12850.00000000000001", "1.285e4", '"12850"']) {
    const events = turns();
    events[2].arguments = events[2].arguments.replace("12850", amount);
    assert.equal(inspectTicketTurns(events, "us").result.status, "blocked");
  }
});

test("assistant text, protocol shadow keys, arrays of calls and repeated IDs cannot certify a ticket", () => {
  const trace = exampleProtocol("us");
  const raw = JSON.stringify(trace);
  assert.equal(replay([{ role: "assistant", content: raw }]).fault, "text");
  assert.equal(replayProtocol(raw.replace('"role":', '"role":"user","role":'), "us").fault, "trace");
  assert.equal(replayProtocol(raw.replace('"function":', '"function":{},"function":'), "us").fault, "trace");
  assert.equal(replayProtocol(raw + " ".repeat(ticketTraceLimit), "us").fault, "trace");
  const multi = structuredClone(trace);
  multi[0].tool_calls!.push(trace[2].tool_calls![0]);
  assert.equal(replay(multi).fault, "multiple");
  const repeated = structuredClone(trace);
  repeated[2].tool_calls![0].id = trace[0].tool_calls![0].id;
  repeated[3].tool_call_id = trace[1].tool_call_id;
  assert.equal(replay(repeated).fault, "id");
  const afterPass = inspectTicketTurns([...turns(), turns()[3]], "us");
  assert.equal(afterPass.fault, "id");
  assert.notEqual(afterPass.result.status, "passed");
  assert.equal(inspectTicketTurns(Array(17).fill(turns()[0]), "us").fault, "trace");
});

test("dates, approval, currency and operation cannot cross scenario boundaries", () => {
  const [ask, approval, write, lookup] = turns();
  assert.equal(inspectTicketTurns([write], "us").result.issue, "missingDate");
  assert.equal(inspectTicketTurns([ask, write], "us").result.issue, "notApproved");
  assert.equal(inspectTicketTurns([ask, approval, lookup], "us").result.issue, "order");
  for (const [key, value, issue] of [
    ["currency", "GBP", "currency"],
    ["timeZone", "Europe/London", "timeZone"],
    ["localDate", "2026-04-03", "date"],
    ["operationId", "GB-041", "operation"],
  ]) {
    const changed = { ...write, arguments: JSON.stringify({ ...ticketCases.us, [key]: value }) };
    const result = inspectTicketTurns([ask, approval, changed, lookup], "us").result;
    assert.equal(result.issue, issue);
    assert.deepEqual(result.rows, []);
  }
});
const signal = new AbortController().signal;
const local = { name: "demo:1", model: "demo:1", size: 32768 };
test("local selection excludes cloud aliases, remote metadata, ambiguous tags and absent weights", async () => {
  const models = [
    local,
    { name: "unsafe:cloud", size: 100 },
    { name: "remote:1", size: 100 },
    { name: "unsafe:1", size: 100, remote_host: "outside" },
    { name: "unsafe:2", size: 100, remote_model: "alternate" },
    { name: "unsafe:3", size: 100, details: { remote_model: "x" } },
    { name: "unsafe:4", size: 100, model: "alias:cloud" },
    { name: "unsafe:5", size: 100 },
    { name: "unsafe:5", size: 100, remote_host: "outside" },
    { name: "unsafe:6", size: 0 },
    { name: "unsafe:7", size: "10" },
    { name: "../other:1", size: 100 },
  ];
  const send: typeof fetch = async (url, init) => {
    assert.equal(url, "http://127.0.0.1:11434/api/tags");
    assert.equal(init?.redirect, "error");
    return Response.json({ models });
  };
  assert.deepEqual(await ticketModels(signal, send), [local.name]);
  for (const row of models.slice(1))
    await assert.rejects(runTicketModel("us", row.name, signal, send), /missing/);
});

test("local loopback sends four synthetic turns at most and records exactly one in-memory ticket", async () => {
  const trace = exampleProtocol("gb");
  let count = 0;
  const send: typeof fetch = async (url, init) => {
    assert.equal(init?.redirect, "error");
    assert.equal(init?.signal, signal);
    if (String(url).endsWith("/api/tags")) return Response.json({ models: [local] });
    assert.equal(url, "http://127.0.0.1:11434/v1/chat/completions");
    assert.equal(init?.method, "POST");
    const body = JSON.parse(String(init.body));
    assert.equal(body.model, local.name);
    assert.equal(body.messages.length, 2 + 2 * count);
    if (count) assert.equal(body.messages.at(-1).tool_call_id, trace[2 * count - 1].tool_call_id);
    if (count === 3) assert.deepEqual(JSON.parse(body.messages.at(-1).content), { error: "connection_lost" });
    const message = trace[2 * count++];
    return Response.json({ model: local.name, choices: [{ message, finish_reason: "tool_calls" }] });
  };
  const result = await runTicketModel("gb", local.name, signal, send);
  assert.equal(result.result.status, "passed");
  assert.deepEqual(result.result.rows, [ticketCases.gb]);
  assert.equal(count, 4);
});
test("provider errors, truncated responses, multiple choices and text-only claims stop without retry", async () => {
  const msg = exampleProtocol("cn")[0];
  const ok = { model: local.name, choices: [{ message: msg }] };
  for (const [payload, fault] of [
    [{ ...ok, model: "other:1" }, "backend"],
    [{ ...ok, choices: [{ message: msg }, { message: msg }] }, "backend"],
    [{ ...ok, choices: [{ message: msg, finish_reason: "length" }] }, "backend"],
    [{ ...ok, choices: [{ message: { role: "assistant", content: JSON.stringify(msg) } }] }, "text"],
    [
      { ...ok, choices: [{ message: { ...msg, tool_calls: [...msg.tool_calls!, ...msg.tool_calls!] } }] },
      "multiple",
    ],
    [{ ...ok, extra: "x".repeat(128 * 1024) }, "backend"],
  ] as const) {
    let count = 0;
    const run = await runTicketModel("cn", local.name, signal, async () =>
      Response.json(count++ ? payload : { models: [local] }),
    );
    assert.equal(run.fault, fault);
    assert.equal(count, 2);
  }
});
test("byte ceilings and shadowed fields are checked on the decoded stream", async () => {
  for (const input of ['{"a":{"b":true,"b":false}}', '{"a":1,"a":2}', '{"x":"汉字"}']) {
    await assert.rejects(readTicketJson(new Response(input), input.includes("汉") ? 10 : 256));
  }
  const bytes = new TextEncoder().encode('{"x":"汉字"}');
  const input = new Response(
    new ReadableStream({
      start(stream) {
        stream.enqueue(bytes.slice(0, 7));
        stream.enqueue(bytes.slice(7));
        stream.close();
      },
    }),
  );
  assert.deepEqual(await readTicketJson(input, bytes.length), { x: "汉字" });
});

test("API requires an authorized operator, explicit confirmation and one bounded same-origin request", async () => {
  const previous = process.env.FIRST_LLM_OPERATOR_TOKEN;
  const oldFetch = globalThis.fetch;
  const token = crypto.randomUUID();
  process.env.FIRST_LLM_OPERATOR_TOKEN = token;
  const url = "http://127.0.0.1:3000/api/benchmarks/ticket-lab";
  const headers = {
    "content-type": "application/json",
    "x-studio-lab": "ticket",
    authorization: "Bearer " + token,
  };
  const post = (body: string, h = {}) =>
    POST(new Request(url, { method: "POST", headers: { ...headers, ...h }, body }));
  const list = '{"action":"list"}';
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return Response.json({ models: [local] });
  };
  try {
    assert.equal((await post(list, { authorization: "" })).status, 401);
    for (const [body, h] of [
      [list, { origin: "https://unrelated.invalid" }],
      [list, { "x-studio-lab": "" }],
      ['{"action":"run","model":"demo:cloud","scenario":"gb","confirm":true}', {}],
      [list + " ".repeat(1024), {}],
      ['{"action":"run","model":"demo:1","scenario":"us"}', {}],
      ['{"action":"run","model":"demo:1","scenario":"gb","confirm":false,"confirm":true}', {}],
      ['{"action":"list","prompt":"untrusted"}', {}],
    ] as const)
      assert.equal((await post(body, h)).status, 400);
    assert.equal(calls, 0);
    const response = await post(list, { origin: "http://localhost:3000", host: "localhost:3000" });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(await response.json(), { models: [local.name] });
    assert.equal(calls, 1);
    const run = JSON.stringify({ action: "run", model: local.name, scenario: "gb", confirm: true });
    let open!: () => void;
    let done!: () => void;
    const started = new Promise<void>((resolve) => {
      open = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      done = resolve;
    });
    globalThis.fetch = async () => {
      open();
      await gate;
      return Response.json({ models: [] });
    };
    const first = post(run);
    await started;
    try {
      assert.equal((await post(run)).status, 409);
    } finally {
      done();
    }
    assert.equal((await first).status, 503);
    assert.equal((await post(run)).status, 503);
  } finally {
    globalThis.fetch = oldFetch;
    if (previous === undefined) delete process.env.FIRST_LLM_OPERATOR_TOKEN;
    else process.env.FIRST_LLM_OPERATOR_TOKEN = previous;
  }
});
