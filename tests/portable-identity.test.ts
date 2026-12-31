import assert from "node:assert/strict";
import test from "node:test";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { parsePortableResponses, stagePortableResponses } from "@/features/benchmark/portable-responses";
import { appendPortable, portableReport, type ScoredReply } from "@/features/benchmark/portable-review";
import {
  constraintReport,
  emptyIdentity,
  IdentityError,
  identityTemplate,
  linkIdentities,
  parseIdentity,
  type PrivateIdentity,
} from "@/features/benchmark/portable-identity";

const plan = createPortablePlan(
  {
    scenario: "Local only",
    at: null,
    draft: null,
    tasks: [
      {
        source: "receipt",
        prompt: "Read parcel code 007",
        exact: true,
        critical: true,
        fields: [{ key: "code", type: "string", value: "007" }],
      },
    ],
  },
  [1],
  "en",
  "identity109",
);
const good = '{"code":"007"}',
  bad = '{"code":"008"}';
const from = "2026-10-05T01:00:00Z",
  started = "2026-10-05T01:02:00Z",
  at = "2026-10-05T01:03:00Z",
  finished = "2026-10-05T01:04:00Z",
  to = "2026-10-05T01:10:00Z";
const digest = "a".repeat(64);
function answer(side: "A" | "B", text: string, round = 1) {
  const output = JSON.stringify({
    status: "complete",
    custom_id: plan.tasks[0].id,
    id: "response-" + side + round,
    output: text,
    model: "local-v1",
    studio: {
      round,
      runId: "run-" + side + round,
      at,
      cache: "miss",
      history: [],
      template: "chat",
      mode: side === "A" ? "prompt" : "schema",
    },
  });
  const stage = stagePortableResponses(plan, parsePortableResponses(output)).stage;
  const { rows } = appendPortable(plan, [], side, stage);
  assert.ok(rows);
  return rows[0];
}
function records(rows: ScoredReply[]) {
  return {
    requests: rows.map(({ reply: r }) => ({
      runId: r.runId!,
      responseId: r.responseId!,
      requested: "local-v1",
      started,
      finished,
      servedDigest: digest,
      adapter: "none",
      settings: "temp0",
    })),
    instances: ["private-1", "private-2"].map((id) => ({
      id,
      model: "local-v1",
      from,
      to,
      catalogDigest: digest,
      before: "v0",
      after: "v0",
    })),
    aliases: [] as { from: string; to: string }[],
  };
}
function link(rows: ScoredReply[], data: PrivateIdentity, enabled = false) {
  const parsed = parseIdentity(JSON.stringify(data), rows);
  return linkIdentities(rows, parsed, new Map(rows.map((row) => [row, "private-2"])), enabled);
}

test("11–12 · no guessed requested name, digest or first snapshot; bind both identifiers", () => {
  const row = answer("A", good),
    rows = [row],
    data = records(rows);
  const form = JSON.parse(identityTemplate(rows));
  assert.equal(form.requests[0].requested, "");
  assert.equal(form.requests[0].servedDigest, "");
  assert.equal(linkIdentities(rows, data, new Map(), false).get(row)?.problem, "instance");
  assert.equal(link(rows, data).get(row)?.instance?.id, "private-2");
  const receipt: PrivateIdentity = data;
  delete receipt.requests[0].requested;
  assert.equal(link(rows, receipt).get(row)?.problem, "name");
  assert.equal(row.reply.model, "local-v1");
  assert.equal(linkIdentities(rows, emptyIdentity, new Map(), false).get(row)?.problem, "binding");
  receipt.requests[0].runId = "other";
  assert.throws(() => link(rows, receipt), IdentityError);
});
test("13–14 · request must fit the observation period; a catalog cannot prove a reply", () => {
  const row = answer("A", good),
    rows = [row],
    data: PrivateIdentity = records(rows);
  const status = () => link(rows, data).get(row)?.problem;
  assert.equal(status(), undefined);
  data.instances[1].from = at;
  assert.equal(status(), "window");
  data.instances[1].from = "2026-10-05T09:02:00+08:00";
  assert.equal(status(), undefined);
  data.requests[0].finished = started;
  assert.equal(status(), "window");
  data.requests[0].finished = finished;
  delete data.requests[0].servedDigest;
  assert.equal(status(), "catalog");
  data.requests[0].servedDigest = "sha256:" + "b".repeat(64);
  assert.equal(status(), "artifact");
  data.requests[0].servedDigest = "SHA256:" + digest.toUpperCase();
  assert.equal(status(), undefined);
  data.instances[1].from = "2026-02-31T01:00:00Z";
  assert.throws(status, IdentityError);
});
test("15 · a switch affects the changed round, not prior or later stable runs", () => {
  const rows = [3, 1, 2].flatMap((i) => [answer("A", good, i), answer("B", good, i)]);
  const data: PrivateIdentity = records(rows);
  for (const r of data.requests) if (!r.runId.endsWith("1")) r.servedDigest = "b".repeat(64);
  for (const r of data.instances) delete r.catalogDigest;
  const links = link(rows, data);
  assert.deepEqual(
    constraintReport(plan, rows, links, []).pairs.map((p) => p.blocked),
    [undefined, "artifact", undefined],
  );
});
test("16–17 · opt in and undo aliases, reject ambiguous and cyclic chains without mutating originals", () => {
  const row = answer("A", good),
    rows = [row],
    data = records(rows);
  data.requests[0].requested = "latest";
  data.aliases.push({ from: "latest", to: "v1" }, { from: "v1", to: "local-v1" });
  assert.equal(link(rows, data).get(row)?.problem, "mismatch");
  assert.equal(link(rows, data, true).get(row)?.problem, undefined);
  assert.equal(link(rows, data, false).get(row)?.problem, "mismatch");
  data.aliases.push({ from: "v1", to: "cached" });
  assert.equal(link(rows, data, true).get(row)?.problem, "ambiguous");
  data.aliases.pop();
  data.aliases.push({ from: "local-v1", to: "latest" });
  assert.equal(link(rows, data, true).get(row)?.problem, "cycle");
  assert.equal(row.reply.model, "local-v1");
  assert.equal(data.requests[0].requested, "latest");
});
test("18–20 · version switches, missing adapters and distinct LoRA remain isolated and private", () => {
  const rows = [answer("A", good), answer("B", bad)],
    data: PrivateIdentity = records(rows);
  const totals = JSON.stringify(portableReport(plan, rows).summary);
  data.instances[1].after = "v1";
  assert.equal(link(rows, data).get(rows[1])?.problem, "version");
  data.instances[1].after = "v0";
  data.requests[1].adapter = "private-adapter";
  assert.equal(constraintReport(plan, rows, link(rows, data), []).pairs[0].blocked, "adapter");
  delete data.requests[1].adapter;
  assert.equal(link(rows, data).get(rows[1])?.problem, "adapter");
  data.requests[1].adapter = "unknown";
  assert.equal(link(rows, data).get(rows[1])?.problem, "adapter");
  assert.equal(JSON.stringify(portableReport(plan, rows).summary), totals);
  assert.doesNotMatch(totals, /private-|local-v1|aaaaaaa/);
});
test("20 · reject malformed private records, paths, duplicate fields, reused IDs and oversized pastes", () => {
  const rows = [answer("A", good)],
    data = records(rows);
  const raw = JSON.stringify(data);
  for (const input of [
    raw.replace('"before"', '"before":"v9","before"'),
    raw.replace("private-1", "private-2"),
    raw.replace("private-1", "/tmp/sample"),
    raw.replace("private-1", "C:/sample"),
    raw.replace(digest, "deadbeef"),
    JSON.stringify({ ...data, token: "sample" }),
    JSON.stringify({ ...data, requests: [...data.requests, ...data.requests] }),
    raw + " ".repeat(256 * 1024),
    "{",
  ]) {
    assert.throws(() => parseIdentity(input, rows), IdentityError);
  }
});
test("26 · different model artifacts, histories, settings, templates, unverified mode or cache block attribution", () => {
  for (const issue of ["artifact", "history", "settings", "template", "mode", "cache", "history-unknown"]) {
    const rows = [answer("A", good), answer("B", bad)],
      data: PrivateIdentity = records(rows);
    const b = rows[1].reply;
    switch (issue) {
      case "artifact":
        data.requests[1].servedDigest = "b".repeat(64);
        delete data.instances[1].catalogDigest;
        break;
      case "history":
        b.context = { history: [{ role: "system", content: "other" }] };
        break;
      case "history-unknown":
        b.context = undefined;
        break;
      case "settings":
        data.requests[1].settings = "alternate";
        break;
      case "template":
        b.template = "other";
        break;
      case "mode":
        b.mode = "unknown";
        break;
      case "cache":
        b.cache = "unknown";
        break;
    }
    const report = constraintReport(plan, rows, link(rows, data), []);
    assert.equal(report.unknown, 1, issue);
    assert.equal(report.veto, 0);
    assert.equal(report.gains, 0);
  }
});
test("27–29 · distinguish exposed from new value errors, give required regressions priority, preserve raw rows", () => {
  const fenced = "```json\n" + good + "\n```",
    rows = [answer("B", bad), answer("A", fenced)];
  const links = link(rows, records(rows)),
    original = JSON.stringify(rows);
  const plain = constraintReport(plan, rows, links, []);
  assert.equal(plain.pairs[0].exposed, true);
  assert.equal(plain.newErrors, 0);
  const trial = constraintReport(plan, rows, links, ["fence"]);
  assert.equal(trial.veto, 1);
  assert.equal(trial.newErrors, 1);
  assert.equal(trial.gains, 0);
  assert.equal(trial.pairs[0].A?.trial, "pass");
  assert.equal(trial.pairs[0].A?.row.verdict, "fail");
  assert.equal(trial.pairs[0].A?.index, 1);
  assert.equal(trial.pairs[0].B?.index, 0);
  assert.equal(JSON.stringify(rows), original);
});
test("30 · only suggest the missing side, never promote absence, duplicate rows or conflicts to an effect", () => {
  const a = answer("A", good),
    b = answer("B", good),
    rows = [a, b];
  const links = link(rows, records(rows));
  const single = constraintReport(plan, [a], links, []).pairs[0];
  assert.deepEqual(single.needs, ["B"]);
  assert.equal(single.change, "unverified");
  assert.deepEqual(constraintReport(plan, [], links, []).pairs[0].needs, ["A", "B"]);
  assert.equal(constraintReport(plan, [a, b, { ...b }], links, []).pairs.length, 1);
  const conflict = constraintReport(plan, [a, b, answer("B", bad)], links, []).pairs[0];
  assert.equal(conflict.blocked, "conflict");
  assert.equal(conflict.change, "unverified");
});
