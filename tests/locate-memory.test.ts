import assert from "node:assert/strict";
import test from "node:test";
import {
  aggregate,
  bookKey,
  purgeSide,
  readBook,
  recordsKey,
  revokedSide,
  saveBook,
  type Snapshot,
} from "@/features/agent/locate-memory";

function storage() {
  let content: string | null = null;
  return {
    getItem: (key: string) => {
      assert.equal(key, recordsKey);
      return content;
    },
    setItem: (key: string, s: string) => {
      assert.equal(key, recordsKey);
      content = s;
    },
    book: () => readBook(content),
  };
}
const one: Snapshot = {
  fingerprint: "0".repeat(64),
  accepted: [1],
  skipped: [],
  roles: ["final"],
  quality: "clear",
};
const two: Snapshot = { ...one, accepted: [], skipped: [1], roles: ["draft"], quality: "errors" };

test("42 · stale erase can neither delete newer positions nor overwrite another tab's first save", async () => {
  const store = storage(),
    k = await bookKey("demo", "a");
  assert.ok(saveBook(store, k, undefined, one));
  assert.ok(!saveBook(store, k, undefined, undefined));
  assert.ok(saveBook(store, k, one, two));
  assert.ok(!saveBook(store, k, one, undefined));
  assert.deepEqual(store.book()[k], two);
  assert.ok(saveBook(store, k, two, undefined));
  assert.deepEqual(store.book(), {});
});

test("43 · scope by job and side even without persisted positions; purge only matching and ambiguous legacy entries", async () => {
  const store = storage(),
    job = "private job details";
  const key = await bookKey(job),
    a = await bookKey(job, "a"),
    b = await bookKey(job, "b"),
    other = await bookKey("other", "a");
  assert.equal(revokedSide(key, a), "a");
  assert.equal(revokedSide(key, b), "b");
  for (const signal of [key, undefined, a + "b", other, { key: a }])
    assert.equal(revokedSide(key, signal), undefined);
  assert.doesNotMatch(a, /private/);
  purgeSide(store, a);
  for (const k of [key, a, b, other]) assert.ok(saveBook(store, k, undefined, one));
  purgeSide(store, a);
  assert.deepEqual(store.book(), { [b]: one, [other]: one });
  assert.throws(() => purgeSide(store, key));
  assert.throws(() => readBook(JSON.stringify({ [key + ":x"]: one })));
});

test("44 · two sides count as one job, errors override missing, missing overrides clear", () => {
  const rows: Record<string, Snapshot> = {};
  for (let i = 0; i < 9; i++) {
    rows[i + ":a"] = one;
    rows[i + ":b"] = i < 3 ? one : i < 6 ? two : { ...one, quality: undefined };
  }
  const bands = { clear: "3–9", errors: "3–9", unknown: "3–9" };
  assert.deepEqual(aggregate(rows), bands);
  assert.deepEqual(aggregate(Object.fromEntries(Object.entries(rows).reverse())), bands);
  delete rows["2:b"];
  delete rows["2:a"];
  assert.equal(aggregate(rows), undefined);
});

test("30 · 3000 exclusions survive recovery storage, oversized arrays are rejected", async () => {
  const store = storage(),
    key = await bookKey("large", "b");
  const all = { ...one, accepted: [], skipped: Array.from({ length: 3000 }, (_, i) => i) };
  assert.ok(saveBook(store, key, undefined, all));
  assert.deepEqual(store.book()[key], all);
  assert.throws(() => saveBook(store, key, all, { ...all, skipped: [...all.skipped, 3000] }));
  assert.deepEqual(store.book()[key], all);
});
