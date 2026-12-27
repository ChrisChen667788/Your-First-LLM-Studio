import assert from "node:assert/strict";
import test from "node:test";
import { CATALOG_MAX_BYTES, diffCatalog, parseCatalog, shareCatalogDiff } from "../features/models/catalog-diff";
import {
  catalogExample,
  catalogPage,
  orderCatalog,
  replaceCatalog,
  undoCatalog,
  readCatalog,
} from "../features/models/catalog-view";

test("example is synthetic and changing one side cannot pair it with user data", () => {
  const fixture = catalogExample();
  assert.ok(fixture.before && fixture.after);
  const session = { current: fixture };
  const rows = diffCatalog(fixture.before, fixture.after);
  assert.deepEqual(rows.map((row) => row.status).sort(), ["added", "changed", "removed", "renamed", "same", "weak"]);
  const next = replaceCatalog(session, "after", fixture.after);
  assert.equal(next.current.before, undefined);
  assert.equal(next.current.example, undefined);
  assert.equal(undoCatalog(next).current, fixture);
  const complete = replaceCatalog(next, "before", fixture.before);
  const swapped = replaceCatalog(complete, "after", fixture.before);
  assert.equal(undoCatalog(swapped).current, complete.current);
  assert.equal(undoCatalog(undoCatalog(swapped)).previous, undefined);
});

test("priority review handles identity, weak evidence and changed configuration separately", () => {
  const fixture = catalogExample();
  const changes = diffCatalog(fixture.before!, fixture.after!);
  const same = changes.find((row) => row.status === "same")!;
  same.changed = ["context"];
  const rows = orderCatalog(changes);
  assert.equal(rows[0].change.status, "changed");
  assert.deepEqual(
    catalogPage(rows, "priority", "", 0).rows.map((row) => row.change.status),
    ["changed", "same"],
  );
  assert.equal(catalogPage(rows, "configuration", "", 0).count, 2);
  assert.equal(catalogPage(rows, "weak", "", 0).count, 1);
  assert.equal(catalogPage(rows, "renamed", "DEMO:OLD", 0).count, 1);
  assert.equal(catalogPage(rows, "renamed", "demo:renamed", 0).count, 1);
  assert.equal(catalogPage(rows, "same", "demo:renamed", 0).count, 0);
  assert.equal(catalogPage(rows, "all", "missing", 1).index, 0);
  const exported = shareCatalogDiff(changes);
  assert.equal(exported.total, changes.length);
  assert.ok(!JSON.stringify(exported).includes("demo"));
});

test("pagination keeps stable identifiers, bounds empty filters and handles Unicode filenames", () => {
  const result = parseCatalog(
    JSON.stringify({ data: Array.from({ length: 1000 }, (_, i) => ({ id: "private/café/資料-" + i })) }),
  );
  assert.ok(result.ok);
  const rows = orderCatalog(diffCatalog(result.catalog, result.catalog));
  const initial = catalogPage(rows, "all", "", 0);
  assert.equal(initial.rows.length, 6);
  assert.equal(initial.pages, 167);
  const last = catalogPage(rows, "all", "", 999);
  assert.equal(last.rows.length, 4);
  assert.equal(last.index, 166);
  const only = catalogPage(rows, "all", "CAFE\u0301/資料-999", 99);
  assert.equal(only.rows[0].id, last.rows[3].id);
  assert.equal(catalogPage(rows, "all", "", Number.NaN).index, 0);
});

test("rejects oversized files or cancelled reads before invoking a browser FileReader", async () => {
  const signal = new AbortController().signal;
  assert.deepEqual(await readCatalog(new File([new Uint8Array(CATALOG_MAX_BYTES + 1)], "fixture.json"), signal), {
    ok: false,
    problem: "large",
  });
  await assert.rejects(readCatalog(new File(["{}"], "fixture.json"), AbortSignal.abort()), { name: "AbortError" });
});
