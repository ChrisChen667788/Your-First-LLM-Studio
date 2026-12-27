import test from "node:test";
import assert from "node:assert/strict";
import { pendingFreezeKey } from "@/features/benchmark/upgrade-import";

test("a denied tab or full quota keeps per-manifest retry identity even after editing away and back", () => {
  const denied = () => {
    throw new Error("denied");
  };
  for (const tab of [undefined, { getItem: denied, setItem: denied }, { getItem: () => null, setItem: denied }]) {
    const pending = new Map<string, string>();
    const first = pendingFreezeKey("a", tab, pending);
    assert.notEqual(pendingFreezeKey("b", tab, pending), first);
    assert.equal(pendingFreezeKey("a", tab, pending), first);
    assert.equal(pending.size, 2);
  }
});

test("recover a previously submitted digest on refresh and ignore malformed tab IDs", () => {
  const store = new Map([["upgrade.pending.a", "-".repeat(36)]]);
  const tab = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
  const first = pendingFreezeKey("a", tab, new Map());
  assert.notEqual(first, "-".repeat(36));
  assert.equal(pendingFreezeKey("a", tab, new Map()), first);
  assert.deepEqual([...store], [["upgrade.pending.a", first]]);
});

test("a failed read must not replace an unknown pending key even if writes work", () => {
  let writes = 0;
  const tab = {
    getItem() {
      throw Error("blocked");
    },
    setItem() {
      writes++;
    },
  };
  const pending = new Map<string, string>();
  const id = pendingFreezeKey("a", tab, pending);
  assert.ok(id);
  assert.equal(writes, 0);
});
