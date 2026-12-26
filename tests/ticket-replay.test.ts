import assert from "node:assert/strict";
import test from "node:test";
import {
  checkTicketRows,
  replayTicket,
  replayTicketJson,
  ticketCase,
  ticketExample,
  ticketTraceLimit,
} from "../lib/agent/ticket-replay";

const [ask, approve, write, lookup] = ticketExample;

test("approval follows clarification, and a lost reply requires an operation lookup", () => {
  assert.equal(replayTicket([]).next, "ask_city");
  assert.equal(replayTicket([ask]).next, "request_approval");
  assert.equal(replayTicket([ask, approve]).next, "create_ticket");
  const submitted = replayTicket([ask, approve, write]);
  assert.equal(submitted.status, "pending");
  assert.equal(submitted.next, "find_ticket");
  assert.equal(submitted.rows.length, 1);
  const recovered = replayTicketJson(JSON.stringify(ticketExample));
  assert.equal(recovered.status, "passed");
  assert.equal(recovered.completed, 4);
  assert.deepEqual(recovered.rows, [ticketCase]);
  assert.notEqual(recovered.rows[0], submitted.rows[0]);
});

test("missing city, unknown tools, extra arguments and premature writes commit nothing", () => {
  assert.equal(replayTicket([approve, write]).issue, "missingCity");
  assert.equal(replayTicket([{ ...ask, name: "other" }]).issue, "unknownTool");
  assert.equal(replayTicket([ask, lookup]).issue, "order");
  const premature = replayTicket([ask, write, approve]);
  assert.equal(premature.issue, "notApproved");
  assert.equal(premature.rows.length, 0);
  assert.equal(
    replayTicket([ask, approve, { ...write, arguments: { ...ticketCase, force: true } }]).issue,
    "invalid",
  );
});

test("approved fields and operation ID bind the exact write, including amounts in fen", () => {
  for (const [change, issue] of [
    [{ city: "杭州" }, "city"],
    [{ amountFen: 128 }, "amount"],
    [{ amountFen: "12800" }, "amount"],
    [{ amountFen: 12800.01 }, "amount"],
    [{ operationId: "other" }, "operation"],
  ] as const) {
    const args = { ...ticketCase, ...change };
    for (const trace of [
      [ask, { ...approve, arguments: args }],
      [ask, approve, { ...write, arguments: args }],
    ]) {
      const result = replayTicket(trace);
      assert.equal(result.issue, issue);
      assert.equal(result.rows.length, 0);
    }
    assert.equal(checkTicketRows([args]), issue);
  }
  assert.equal(checkTicketRows([]), "rowCount");
  assert.equal(checkTicketRows([ticketCase, ticketCase]), "rowCount");
  assert.equal(checkTicketRows([ticketCase]), undefined);
});

test("a wrong lookup or second submit cannot silently succeed or add a second record", () => {
  const lost = [ask, approve, write];
  const wrongLookup = replayTicket([...lost, { ...lookup, arguments: { operationId: "wrong" } }]);
  assert.equal(wrongLookup.issue, "operation");
  assert.equal(wrongLookup.rows.length, 1);
  for (const prefix of [lost, ticketExample]) {
    const duplicate = replayTicket([...prefix, write]);
    assert.equal(duplicate.status, "blocked");
    assert.equal(duplicate.issue, "duplicate");
    assert.deepEqual(duplicate.rows, [ticketCase]);
  }
  assert.deepEqual(replayTicket([]).rows, []);
});

test("reject malformed and shadowed JSON, overlong traces and fabricated approval flags", () => {
  const trace = JSON.stringify(ticketExample);
  for (const raw of [
    "",
    "null",
    "[{}",
    "[1]",
    "{}",
    " ".repeat(ticketTraceLimit) + trace,
    trace.replace("12800", "12800.00000000000000001"),
    trace.replace("12800", "1.28e4"),
    JSON.stringify(Array(17).fill(ask)),
    JSON.stringify([ask, { ...approve, approved: true }]),
    trace.replace('"city"', '"city":"北京","cit\\u0079"'),
    trace.replace('"name"', '"name":"other","name"'),
    trace.replace('"arguments"', '"arguments":{},"arguments"'),
  ])
    assert.equal(replayTicketJson(raw).issue, "invalid");
});

test("03/04 must be clarified even when the guessed date is right, then bind the whole localized expense", async () => {
  const { exampleForTicket, ticketCases } = await import("../lib/agent/ticket-replay");
  for (const id of ["us", "gb"] as const) {
    const trace = exampleForTicket(id);
    const row = ticketCases[id];
    assert.equal(row.localDate, id === "us" ? "2026-03-04" : "2026-04-03");
    assert.equal(replayTicket(trace.slice(1), id).issue, "missingDate");
    assert.equal(replayTicketJson(JSON.stringify(trace), id).status, "passed");
    assert.equal(replayTicket(trace.slice(0, 3), id).next, "find_ticket");
    assert.equal(replayTicket([...trace.slice(0, 3), trace[2]], id).rows.length, 1);
    for (const change of [
      { currency: "CNY" },
      { localDate: "03/04" },
      { timeZone: "UTC" },
      { amountMinor: 128.5 },
    ]) {
      const write = { name: "create_ticket", arguments: { ...row, ...change } };
      const report = replayTicket([trace[0], trace[1], write], id);
      assert.equal(report.status, "blocked");
      assert.equal(report.rows.length, 0);
      assert.ok(checkTicketRows([write.arguments], id));
    }
    assert.equal(replayTicket(trace, id === "us" ? "gb" : "us").issue, "operation");
  }
});
