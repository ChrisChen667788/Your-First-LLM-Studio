import assert from "node:assert/strict";
import test from "node:test";
import {
  guessTableKind,
  mapTable,
  parseTable,
  reuseMapping,
  safePreference,
  suggestMapping,
  summarizeQuery,
  tableEnums,
  tablePreference,
  TableError,
  type Mapping,
  type TableKind,
} from "@/features/benchmark/reconcile-table";
import { decimalAmount, epochNs } from "@/features/benchmark/reconcile-table-values";
import { interfaceText } from "@/components/layout/workspace-routes";
import { tableText } from "@/features/benchmark/reconcile-table-text";

const at = "2026-01-02T18:30:00.000000001Z";
const host = {
  event: "dispatch",
  callId: "001",
  operationId: "017",
  dispatchId: "123",
  amount: "20",
  currency: "USD",
  target: "PRIVATE",
};
const row = {
  operationId: "017",
  recordId: "0001",
  status: "committed",
  amount: "20.00",
  currency: "USD",
  target: "PRIVATE",
  filtered: true,
  complete: true,
  consistent: true,
  queriedAt: at,
};
function project(raw: string, kind: TableKind, unit: Mapping["unit"] = "major") {
  const t = parseTable(raw);
  const m = suggestMapping(t, kind);
  m.unit = unit;
  return mapTable(t, m);
}
const queries = (...list: unknown[]) => project(JSON.stringify(list), "query").material.rows;
const hosts = project(JSON.stringify([host]), "host").material.rows;

test("11–12 · versioned objects, arrays and JSON lines retain source lines and only selected event categories", () => {
  const t = parseTable(
    '\uFEFF{\r\n "version":"future",\n "events":[\n {"event":"approved","callId":"01"},\n {"event":"success","callId":"01"},\n {"event":"dispatch","callId":"01","dispatchId":"01","private":{"foo":7},"token":"SECRET"}\n]}',
  );
  assert.equal(t.versioned, true);
  assert.equal(guessTableKind(t), "host");
  assert.equal(t.columns.find((c) => c.name === "private.foo")?.type, "number");
  assert.doesNotMatch(JSON.stringify(t), /SECRET/);
  const m = suggestMapping(t, "host");
  assert.deepEqual(
    mapTable(t, m).material.rows.map((r) => [r.line, r.stage, r.manual]),
    [
      [4, "approval", true],
      [6, "dispatch", true],
    ],
  );
  assert.equal(mapTable(t, m).preview[1].reason, "event");
  delete m.events.dispatch;
  m.events.returned = [...tableEnums(t, m)][1][0];
  assert.deepEqual(
    mapTable(t, m).material.rows.map((r) => r.stage),
    ["approval", "returned"],
  );
  const lines = parseTable(
    [JSON.stringify(host), "", JSON.stringify({ ...host, event: "reply" })].join("\r\n"),
  );
  assert.equal(lines.format, "jsonl");
  assert.deepEqual(
    lines.rows.map((r) => r.line),
    [1, 3],
  );
});

test("13 · a reused ID stops association across services and one identity column cannot fill multiple roles", () => {
  const t = parseTable(
    JSON.stringify([
      { ...host, service: "a" },
      { ...host, service: "b" },
      { event: "reply", callId: "1", service: "b" },
    ]),
  );
  const m = suggestMapping(t, "host");
  const r = mapTable(t, m);
  assert.deepEqual(
    r.preview.map((x) => x.reason),
    ["scope", "scope", undefined],
  );
  assert.deepEqual(
    r.material.rows.map((x) => x.callId),
    ["1"],
  );
  assert.equal(hosts[0].operationId, "017");
  m.fields.requestId = m.fields.callId;
  assert.ok(mapTable(t, m).invalid);
  assert.equal(mapTable(t, m).material.rows.length, 0);
  assert.deepEqual(
    project('{"event":"dispatch","operationId":99999999999999999999999999999}', "host").material.rows[0]
      .operationId,
    "99999999999999999999999999999",
  );
});

test("14–15 · time origin is explicit, nanoseconds survive JSON numbers, invalid or unzoned times never order a row", () => {
  const t = parseTable('{"event":"dispatch","callId":"02","time":1767378600000000001}');
  const m = suggestMapping(t, "host");
  assert.equal(m.clock, "ns");
  assert.equal(mapTable(t, m).preview[0].reason, "clock");
  m.unix = true;
  const tick = mapTable(t, m).material.rows[0].atNs;
  assert.equal(tick, "1767378600000000001");
  assert.equal(epochNs(at, "iso", false), tick);
  assert.equal(epochNs("2026-01-03T02:30:00.000000001+08:00", "iso", false), tick);
  assert.equal(epochNs("1767378600000", "ms", true), "1767378600000000000");
  for (const time of [
    "2026-02-29T00:00:00Z",
    "2026-02-20T24:00:00Z",
    at.slice(0, -1),
    at + "Z",
    at.replace("Z", "-00:00"),
    at.replace("Z", "+14:30"),
  ])
    assert.equal(epochNs(time, "iso", false), undefined);
  for (const raw of ["1e6", "2.1", "-1", "1767378600000000001"])
    assert.equal(epochNs(raw, "ms", true), undefined);
  const bad = project('{"event":"dispatch","callId":"bad id"}', "host");
  assert.equal(bad.preview[0].reason, "identity");
  assert.equal(bad.material.rows.length, 0);
});

test("16 · UTF-8 BOM, multiline quoted CSV, escaped quotes and physical source positions", () => {
  const t = parseTable(
    '\uFEFFoperationId,recordId,note\r\n017,0001,"one, ""two""\r\nthree"\r\n017,0002,ok\r\n',
  );
  assert.equal(guessTableKind(t), "query");
  assert.equal(t.rows[0].cells[2]?.value, 'one, "two"\r\nthree');
  assert.deepEqual(
    t.rows.map((r) => r.line),
    [2, 4],
  );
  assert.deepEqual(
    mapTable(t, suggestMapping(t, "query")).material.rows.map((r) => r.recordId),
    ["0001", "0002"],
  );
  for (const raw of [
    "id,id\n1,2",
    " id,ID\n1,2",
    'a,b\n"one',
    'a,b\n"x""',
    'a,b\n"x"y,2',
    "a,b\n1",
    "a,b\n1,2,3",
    'a,b\n1,2"',
    '{"a":1,"\\u0061":2}',
    '[{"a":3},7]',
    '{"a":{"b":1},"a.b":2}',
  ])
    assert.throws(() => parseTable(raw), TableError);
});

test("17 · one key across pages counts once and a second key remains a second candidate", () => {
  const other = { ...row, recordId: "0002" };
  const r = summarizeQuery([...queries(row, other), ...queries(row)], hosts);
  assert.equal(r.seen, 2);
  assert.equal(r.committed, 2);
  assert.equal(r.active, 2);
  const t = parseTable(JSON.stringify(row));
  const m = suggestMapping(t, "query");
  m.fields.recordId = m.fields.operationId;
  assert.ok(mapTable(t, m).invalid);
});

test("18 · exact scaled decimals, source columns, hidden values and incompatible currencies", () => {
  assert.equal(decimalAmount("002000", "hundredth"), "20");
  assert.equal(decimalAmount("-1", "hundredth"), "-0.01");
  assert.equal(decimalAmount("-0.00", "major"), "0");
  assert.equal(
    decimalAmount("9999999999999999999999999.00000000001", "major"),
    "9999999999999999999999999.00000000001",
  );
  assert.equal(decimalAmount("1e3", "major"), undefined);
  assert.equal(decimalAmount("20", ""), undefined);
  const copy = (value: string) => JSON.stringify(row).replace('"20.00"', value);
  const query = project(copy("2000"), "query", "hundredth").material.rows;
  assert.equal(summarizeQuery(query, hosts).active, 1);
  assert.deepEqual(query[0].columns, { amount: 4, currency: 5, target: 6 });
  for (const key of ["amount", "currency", "target"] as const) {
    const changed =
      key === "amount"
        ? project(copy("20.000000000000000001"), "query").material.rows
        : queries({ ...row, [key]: key === "currency" ? "CAD" : "OTHER" });
    const result = summarizeQuery(changed, hosts);
    assert.deepEqual(result.mismatch, [key]);
    assert.equal(result.active, undefined);
    assert.doesNotMatch(JSON.stringify(result), /USD|CAD|PRIVATE|OTHER|0001/);
    assert.equal(summarizeQuery(queries({ ...row, [key]: undefined }), hosts).active, undefined);
  }
  assert.equal(summarizeQuery(project(copy("20"), "query", "").material.rows, hosts).active, undefined);
});

test("19 · unknown query scope, an excluded row and empty tables cannot certify totals", () => {
  for (const k of ["filtered", "complete", "consistent", "queriedAt", "status"]) {
    const r = summarizeQuery(queries({ ...row, [k]: undefined }), hosts);
    assert.equal(r.seen, 1);
    assert.equal(r.committed, undefined);
    assert.equal(r.active, undefined);
  }
  const rows = queries(row, { ...row, recordId: "" });
  assert.equal(summarizeQuery(rows, hosts).active, undefined);
  for (const text of ["[]", "operationId,recordId,status\n"]) {
    const r = summarizeQuery(project(text, "query").material.rows, hosts);
    assert.equal(r.active, undefined);
    assert.equal(r.committed, undefined);
  }
});

test("20 · a later reversal affects only its own record. Equal or unknown timestamps leave a conflict", () => {
  const reversed = { ...row, status: "reversed", queriedAt: at.replace("1Z", "2Z") };
  const records = [...queries(reversed), ...queries(row, { ...row, recordId: "0002" })];
  const summary = summarizeQuery(records, hosts);
  assert.equal(summary.active, 1);
  assert.equal(summary.committed, 2);
  assert.deepEqual(summarizeQuery(records.reverse(), hosts), summary);
  for (const queriedAt of [at, undefined, at.slice(0, -1)]) {
    const r = summarizeQuery(queries(row, { ...reversed, queriedAt }), hosts);
    assert.ok(r.conflict);
    assert.equal(r.active, undefined);
  }
});

test("41–42 · preference schema excludes values and names. Changed types, units and custom roles require confirmation", () => {
  const t = parseTable(JSON.stringify({ ...host, privateOrderNo: "PRIVATE_ID", time: 1767378600000 }));
  const m = suggestMapping(t, "host");
  m.fields.operationId = t.columns.findIndex((c) => c.name === "privateOrderNo");
  m.unit = "major";
  const pref = tablePreference(t, m);
  assert.ok(pref);
  assert.doesNotMatch(JSON.stringify(pref), /001|PRIVATE|privateOrderNo|017|USD|dispatch"|1767378600000/);
  assert.deepEqual(safePreference(JSON.parse(JSON.stringify(pref))), pref);
  for (const bad of [
    { ...pref, path: "p" },
    { ...pref, roles: [...pref.roles, ...pref.roles] },
    { ...pref, clock: "seconds" },
    { ...pref, roles: [{ ...pref.roles[0], foreign: "PRIVATE" }] },
  ])
    assert.equal(safePreference(bad), undefined);
  const t2 = parseTable(JSON.stringify({ ...host, callId: 1, time: 1767378600000000000 }));
  const r = reuseMapping(t2, "host", pref);
  assert.deepEqual(r.review, { callId: "type", operationId: "name", time: "unit", amount: "unit" });
  assert.equal(r.mapping.unix, false);
  assert.equal(r.mapping.unit, "major");
  assert.equal(reuseMapping(t2, "query", pref).compatible, false);
});

test("46–47 · bounded tables reject oversized rows and malformed tails. Labels cover all five languages", () => {
  const large = "a".repeat(32769);
  for (const text of [
    JSON.stringify({ field: large }),
    "a,b\n" + large + ",x",
    "a,b\n" + "c,d\n".repeat(513),
    Array.from({ length: 65 }, (_, i) => "x" + i).join(","),
    "a".repeat(131073),
  ]) {
    assert.throws(
      () => parseTable(text),
      (e: unknown) => e instanceof TableError && e.reason === "limit",
    );
  }
  assert.throws(() => parseTable(JSON.stringify(host) + '\n{"event":'), TableError);
  const titles = new Set<string>();
  for (const locale of ["zh-CN", "en", "zh-TW", "ko", "ja"] as const) {
    const strings = tableText(interfaceText(locale));
    titles.add(strings.apply);
    for (const block of Object.values(strings)) {
      for (const s of typeof block === "string" ? [block] : Object.values(block)) assert.ok(s?.trim());
    }
  }
  assert.equal(titles.size, 5);
});

test("13 · envelope scope and explicit simulation flags cannot disappear when selecting inner events", () => {
  const raw = JSON.stringify({ service: "shop", mock: true, events: [host] });
  const t = parseTable(raw),
    m = suggestMapping(t, "host");
  const h = mapTable(t, m).material.rows[0];
  assert.equal(h.service, "shop");
  assert.equal(h.origin, "mock");
  delete m.fields.service;
  assert.equal(mapTable(t, m).preview[0].reason, "scope");
  assert.throws(
    () => parseTable(JSON.stringify({ service: "shop", events: [{ ...host, service: "other" }] })),
    TableError,
  );
  assert.throws(() => parseTable('[{"a.b":2},{"a":{"b":2}}]'), TableError);
  assert.equal(project(JSON.stringify({ ...host, cached: true }), "host").material.rows[0].origin, "cached");
});
