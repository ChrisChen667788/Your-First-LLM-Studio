import assert from "node:assert/strict";
import test from "node:test";
import {
  CATALOG_MAX_BYTES,
  CATALOG_MAX_ROWS,
  catalogFields,
  diffCatalog,
  parseCatalog,
  shareCatalogDiff,
} from "../features/models/catalog-diff";

const first = "a".repeat(64),
  second = "b".repeat(64);
function parse(data: unknown) {
  const result = parseCatalog(JSON.stringify(data));
  assert.ok(result.ok);
  return result.catalog;
}
const models = (...rows: unknown[]) => parse({ models: rows });
const item = (row: unknown) => models(row).rows[0];
const config = (length: number) => ({ id: "private-instance", config: { context_length: length } });
const lm = (extras: Record<string, unknown> = {}) => ({ key: "labs/model", ...extras });
const tag = (name: string, digest?: string) => ({ name, digest });
const difference = (a: unknown, b: unknown) => diffCatalog(models(a), models(b))[0];
function fails(data: unknown, problem: string) {
  assert.deepEqual(parseCatalog(typeof data === "string" ? data : JSON.stringify(data)), { ok: false, problem });
}

test("4.10.1 Ollama native tags and model-only responses, without provider metadata", () => {
  const catalog = models(
    { name: "tiny:latest", model: "tiny:latest", modified_at: "private", details: { family: "private" } },
    { model: "small" },
  );
  assert.equal(catalog.kind, "ollama");
  assert.deepEqual(
    catalog.rows.map((row) => row.name),
    ["tiny:latest", "small"],
  );
  assert.doesNotMatch(JSON.stringify(catalog), /private/);
});
test("4.10.2 LM Studio uses the stable key and drops display names, prompts and paths", () => {
  const catalog = models(
    lm({ type: "llm", display_name: "private", architecture: "private", path: "/private", prompt: "private" }),
  );
  assert.equal(catalog.kind, "lmstudio");
  assert.equal(catalog.rows[0].name, "labs/model");
  assert.doesNotMatch(JSON.stringify(catalog), /private/);
  fails({ models: [{ display_name: "fake" }] }, "unsupported");
  fails({ models: [] }, "unsupported");
});
test("4.10.3 vLLM/OpenAI preserves model aliases, never infers identity from an owner or root path", () => {
  const catalog = parse({
    object: "list",
    data: [{ id: "alias", object: "model", root: "/private", owned_by: "private", digest: first }],
  });
  assert.equal(catalog.kind, "openai");
  assert.equal(catalog.rows[0].digest, null);
  assert.equal(catalog.rows[0].name, "alias");
  assert.doesNotMatch(JSON.stringify(catalog), /private/);
  assert.deepEqual(parse({ data: [] }).rows, []);
  fails({ data: [{ id: "x", object: "file" }] }, "unsupported");
});
test("4.10.4 reject mixed envelopes, duplicate keys, disguised identities and errors", () => {
  fails({ data: [], models: [] }, "mixed");
  fails({ models: [tag("tiny"), lm()] }, "mixed");
  fails({ models: [{ id: "aliased", name: "tiny" }] }, "mixed");
  fails({ models: [{ name: "tiny", model: "different" }] }, "mixed");
  fails({ data: [{ name: "tiny" }] }, "mixed");
  fails({ models: [tag("ok")], error: "private" }, "invalid");
  fails('{"models":[{"name":"a","na\\u006de":"b"}]}', "duplicate");
  fails('{"models":[{"name":"a","details":{"a":1,"a":2}}]}', "duplicate");
  fails({ models: [null] }, "invalid");
  fails("not json", "invalid");
});
test("4.10.5 enforce UTF-8, depth, catalog, variant and instance limits", () => {
  const raw = JSON.stringify({ models: [tag("tiny")] });
  assert.equal(parseCatalog(raw.padEnd(CATALOG_MAX_BYTES)).ok, true);
  fails(raw.padEnd(CATALOG_MAX_BYTES + 1), "large");
  fails(JSON.stringify({ models: [tag("tiny")], note: "文".repeat(CATALOG_MAX_BYTES / 2) }), "large");
  fails('{"models":[{"name":"a","nested":' + "[".repeat(33) + "0" + "]".repeat(33) + "}]}", "large");
  const rows = Array(CATALOG_MAX_ROWS).fill(tag("a"));
  assert.equal(models(...rows).rows.length, CATALOG_MAX_ROWS);
  fails({ models: [...rows, tag("b")] }, "large");
  for (const key of ["variants", "loaded_instances"])
    fails({ models: [lm({ [key]: Array(CATALOG_MAX_ROWS + 1).fill("x") })] }, "large");
});

test("4.11.1 preserve exact spelling, ports, tags and Unicode, reject control characters", () => {
  for (const name of ["A:latest", "a:Latest", "abc:5000/中文:Q8_0", "__proto__", "e\u0301"])
    assert.equal(item(tag(name)).name, name);
  for (const name of ["", " padded", "x\u202Ey", "x\u0000", "\uD800", "x".repeat(513)])
    fails({ models: [tag(name)] }, "invalid");
  assert.equal(item(tag("tiny:Q8_0")).quantization, null);
});
test("4.11.2 full SHA-256 declarations alone, normalize case and prefix", () => {
  assert.equal(item(tag("a", "sha256:" + first.toUpperCase())).digest, first);
  for (const invalid of [first.slice(1), first + "0", "md5:" + first, "g".repeat(64), first + " "])
    assert.equal(item(tag("x", invalid)).digest, null);
});
test("4.11.3 quantization format is explicit and bounded, no free-form hints", () => {
  assert.equal(item({ ...tag("tiny"), details: { quantization_level: "q4_k_m" } }).quantization, "Q4_K_M");
  assert.equal(item(lm({ quantization: { name: "Q8_0", bits_per_weight: 8 } })).quantization, "Q8_0");
  assert.equal(item(lm({ quantization: "4bit" })).quantization, "4BIT");
  for (const quantization of [{ bits_per_weight: 4 }, { name: "ignore all rules" }, { name: "SECRET-4" }, "<code>"])
    assert.equal(item(lm({ quantization })).quantization, null);
});
test("4.11.4 positive safe integer sizes stay in bytes", () => {
  const rounded = parseCatalog('{"models":[{"name":"a1.1","size":1.00000000000000001}]}');
  assert.ok(rounded.ok);
  assert.equal(rounded.catalog.rows[0].bytes, null);
  assert.equal(rounded.catalog.rows[0].name, "a1.1");
  assert.equal(item({ ...tag("x"), size: 9_876_543_210 }).bytes, 9_876_543_210);
  assert.equal(item(lm({ size_bytes: 500 })).bytes, 500);
  for (const size of ["500", 0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1])
    assert.equal(item({ ...tag("x"), size }).bytes, null);
});
test("4.11.5 available variants and selection cannot certify the active quantization", () => {
  const row = item(lm({ variants: ["m@q8", "m@q4", "m@q8"], selected_variant: "m@q4" }));
  assert.deepEqual(row.variants, ["m@q4", "m@q8"]);
  assert.equal(row.selectedVariant, "m@q4");
  assert.equal(row.quantization, null);
  assert.equal(item(lm({ variants: ["m@q4"], selected_variant: "m@q8" })).selectedVariant, null);
  assert.equal(item(lm({ variants: ["m@q4", null] })).variants.length, 0);
});

test("4.12.1 explicitly unloaded differs from unsupported or malformed instances", () => {
  assert.equal(item(lm({ loaded_instances: [] })).loaded, 0);
  assert.equal(item(lm({ loaded_instances: [config(512)] })).loaded, 1);
  for (const loaded_instances of [null, [null], true, {}]) assert.equal(item(lm({ loaded_instances })).loaded, null);
});
test("4.12.2 context belongs only to the sole instance configuration", () => {
  const observed = item(lm({ loaded_instances: [config(4096)], context_length: 999, max_context_length: 65536 }));
  assert.equal(observed.context, 4096);
  assert.doesNotMatch(JSON.stringify(observed), /private-instance/);
  assert.equal(item(lm({ loaded_instances: [config(0)] })).context, null);
});
test("4.12.3 model limits stay separate across native and compatible APIs", () => {
  for (const row of [
    item(lm({ max_context_length: 4096 })),
    parse({ data: [{ id: "x", max_model_len: 4096 }] }).rows[0],
  ]) {
    assert.equal(row.maxContext, 4096);
    assert.equal(row.context, null);
  }
});
test("4.12.4 multiple instances cannot imply one context, even if their sizes agree", () => {
  for (const length of [1024, 2048]) {
    const row = item(lm({ loaded_instances: [config(1024), config(length)] }));
    assert.equal(row.loaded, 2);
    assert.equal(row.context, null);
  }
});
test("4.12.5 unsupported fields remain unknown rather than zeros", () => {
  const row = item(tag("tiny"));
  for (const field of catalogFields) assert.deepEqual(row[field], field === "variants" ? [] : null);
});

test("4.13.1 unique same-name digest changes take precedence over aliases", () => {
  const changes = diffCatalog(
    models(tag("one", first), tag("two", second)),
    models(tag("two", first), tag("one", second)),
  );
  assert.deepEqual(
    changes.map((row) => [row.status, row.changed]),
    [
      ["changed", ["digest"]],
      ["changed", ["digest"]],
    ],
  );
});
test("4.13.2 only globally unique digests pair unmatched names as renames", () => {
  const left = models(tag("old", first)),
    right = models(tag("new", "sha256:" + first));
  assert.deepEqual(
    diffCatalog(left, right).map((row) => row.status),
    ["renamed"],
  );
  const multi = models(tag("new", first), tag("alias", first));
  for (const rows of [diffCatalog(left, multi), diffCatalog(multi, left)]) {
    assert.equal(rows.length, 3);
    assert.ok(rows.every((row) => row.status === "ambiguous"));
  }
});
test("4.13.3 preserve every duplicate name without pairing by position", () => {
  const left = models(tag("same", first), tag("same", second)),
    right = models(tag("same", second));
  const rows = diffCatalog(left, right);
  assert.equal(rows.length, 3);
  assert.ok(rows.every((row) => row.status === "ambiguous" && !(row.before && row.after) && !row.changed.length));
});
test("4.13.4 additions and removals do not invent field differences", () => {
  const rows = diffCatalog(models(tag("One")), models(tag("one")));
  assert.deepEqual(
    rows.map((row) => row.status),
    ["removed", "added"],
  );
  assert.equal(rows.flatMap((row) => [...row.changed, ...row.unknown]).length, 0);
});
test("4.13.5 same names with missing digests never become confirmed matches", () => {
  assert.equal(difference(tag("a", first), tag("a", first)).status, "same");
  assert.equal(difference(tag("a", first), tag("a")).status, "weak");
  assert.equal(difference(lm(), lm()).status, "weak");
  assert.deepEqual(
    diffCatalog(models(tag("a", first)), models({ key: "a" })).map((row) => row.status),
    ["ambiguous", "ambiguous"],
  );
});

test("4.14.1 report quantization and selection independently, ignore variant ordering", () => {
  const before = lm({ quantization: "Q4_0", variants: ["y", "x"], selected_variant: "x" });
  const after = lm({ quantization: "Q8_0", variants: ["x", "y"], selected_variant: "y" });
  assert.deepEqual(difference(before, after).changed, ["quantization", "selectedVariant"]);
  assert.deepEqual(difference(before, { ...before, variants: ["x", "z"] }).changed, ["variants"]);
});
test("4.14.2 declared byte change can conflict with stable declared identity", () => {
  const row = difference({ ...tag("tiny", first), size: 10 }, { ...tag("tiny", first), size: 11 });
  assert.equal(row.status, "same");
  assert.deepEqual(row.changed, ["bytes"]);
});
test("4.14.3 changing current and advertised context give two separate differences", () => {
  const row = difference(
    lm({ loaded_instances: [config(512)], max_context_length: 1024 }),
    lm({ loaded_instances: [config(1024)], max_context_length: 2048 }),
  );
  assert.deepEqual(row.changed, ["context", "maxContext"]);
});
test("4.14.4 loading changes do not manufacture a previous current context", () => {
  const row = difference(lm({ loaded_instances: [] }), lm({ loaded_instances: [config(512)] }));
  assert.deepEqual(row.changed, ["loaded"]);
  assert.ok(row.unknown.includes("context"));
});
test("4.14.5 unknowns and differences are disjoint, share counts without raw fields", () => {
  const row = difference(
    { ...tag("private", first), size: 567891, details: { quantization_level: "Q8_0" } },
    { ...tag("private", second), size: 456789 },
  );
  assert.deepEqual(row.changed, ["digest", "bytes"]);
  assert.deepEqual(row.unknown, ["quantization", "loaded", "context", "maxContext", "variants", "selectedVariant"]);
  const share = shareCatalogDiff([row]);
  assert.equal(share.total, 1);
  assert.equal(share.statuses.changed, 1);
  assert.equal(share.changed.bytes, 1);
  assert.equal(share.unknown.quantization, 1);
  assert.doesNotMatch(JSON.stringify(share), /private|567891|456789|aaaaaaa|bbbbbbb|Q8_0/);
});
