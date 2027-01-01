import assert from "node:assert/strict";
import { test } from "node:test";
import { editorWords } from "@/features/agent/statement-editor-copy";
import {
  changePolicy,
  excerpt,
  fragment,
  hint,
  initialText,
  preference,
  removeClaim,
  selection,
  updateClaim,
  updateFragment,
} from "@/features/agent/statement-editor";
import { statementExample } from "@/features/agent/statement-paper";
import { scopeOf } from "@/features/agent/statement-resolve-events";

test("02 · a short authorized selection in a long message stays within the selected UTF-16 boundaries", () => {
  const before = "不纳入".repeat(1500) + "🏷️";
  const use = "甲仓 0012 想从 12 改成 10 kg，先别动。";
  const raw = before + " " + use + " " + "https://example.invalid/file";
  const r = excerpt(raw, before.length, before.length + use.length + 2)!;
  assert.equal(raw.slice(r.start, r.end), use);
  assert.equal(r.value, use);
  assert.equal(excerpt(raw, 0, 0), undefined);
  for (const [a, b] of [
    [-1, 2],
    [1, 0],
    [3.5, 4],
    [0, 10],
  ])
    assert.equal(excerpt("1234", a, b), undefined);
  assert.equal(excerpt("🤖 8", 1, 3), undefined);
  assert.equal(excerpt("\u202E12", 0, 0), undefined);
  assert.equal(excerpt("  ", 0, 0), undefined);
  const f = fragment("M1", "chat", r.value);
  assert.ok(f.missing && !f.early);
  assert.equal(f.role, "unknown");
});
test("03–04 · quoted writing does not inherit this week's scope and explicit overrides survive independent edits", () => {
  const f = {
    ...fragment("M2", "mail", ">> 上周更正为 10\n> 请核对\n本周仍为 12"),
    scope: "current" as const,
    period: "current" as const,
  };
  const quoted = selection(f, "a", 3, f.text.indexOf("\n"))!;
  assert.deepEqual([quoted.layer, quoted.intent, quoted.relation], ["nested", "relay", "forward"]);
  assert.equal(scopeOf(quoted, f), "unknown");
  assert.equal(scopeOf({ ...quoted, period: "other" }, f), "other");
  assert.equal(selection(f, "b", f.text.indexOf("请"), f.text.indexOf("请") + 3)?.layer, "quote");
  const p = statementExample("message");
  const fresh = updateClaim(p, "c3", { layer: "nested" });
  const c = fresh.claims.find((x) => x.id === "c3")!;
  assert.equal(scopeOf(c, f), "unknown");
  assert.equal(c.verified, false);
  assert.equal(fresh.replies.length, 0);
  assert.equal(fresh.claims.find((x) => x.id === "c3b")?.verified, true);
});
test("05 · initial preview never includes later replies or private reasons, even when the policy changes", () => {
  const p = statementExample("message");
  const text = initialText(preference(p, "c3", "LOCAL ONLY"));
  assert.ok(text.includes(p.fragments.find((f) => f.id === "M1")!.text));
  assert.ok(!text.includes(p.fragments.find((f) => f.id === "M6")!.text));
  assert.ok(!text.includes("LOCAL ONLY"));
  const revised = updateFragment(p, "M3", { early: false });
  assert.ok(!initialText(revised).includes("实收更正"));
  assert.equal(revised.replies.length, 0);
});
test("06 · two non-contiguous assertions in one receipt can be edited independently", () => {
  const p = statementExample("notice");
  const f = p.fragments.find((f) => f.id === "M3")!;
  const i = f.text.indexOf("，");
  const a = selection(f, "x", 0, i)!,
    b = selection(f, "y", i + 1, f.text.length)!;
  assert.deepEqual([a.kind, a.qty, b.kind, b.qty], ["set", "10", "keep", "8"]);
  const remaining = removeClaim({ ...p, claims: [a, b] }, "x");
  assert.deepEqual(remaining.claims, [b]);
  assert.equal(f.text.slice(b.start, b.end).includes("0013"), true);
  assert.equal(removeClaim(p, "c6").replies.length, 0);
});
test("07–09 · proposals, placeholders, old values and deltas do not silently become confirmed quantities", () => {
  const f = fragment("M1", "chat", "甲仓 0012 想从 12 改成 10 kg，先别动。");
  const c = selection(f, "m", 0, 0)!;
  assert.deepEqual([c.intent, c.verified, c.kind, c.qty], ["proposal", false, "unknown", ""]);
  const i = f.text.indexOf("10");
  assert.equal(selection(f, "m", i, i + 2), undefined);
  assert.equal(hint('{"id":"货号","qty":0}').layer, "example");
  const patch = hint("从 12 改为 10");
  assert.deepEqual([patch.from, patch.qty, patch.kind, patch.intent], ["12", "10", "set", "unknown"]);
  const delta = hint("再减 2");
  assert.deepEqual([delta.from, delta.qty, delta.kind], ["", "-2", "delta"]);
  assert.equal(hint("别按 12，按 10").qty, "");
  assert.equal(hint("别按 10，还是 12").qty, "");
});
test("10 · five languages and mixed-language negations stay reviewable with no automatic approval", () => {
  const labels = new Set<string>();
  for (const [locale, negation, change] of [
    ["zh-CN", "别按 12，按 10", "数量改为 10"],
    ["zh-TW", "別按 12，改為 10", "數量改為 10"],
    ["en", "Do not use 12, use 10.", "Change from 12 to 10"],
    ["ja", "12ではなく10", "数量を10に変更"],
    ["ko", "12 말고 10", "10으로 변경"],
    ["en", "SKU 0012 · 先不要改成 10", "Quantity 変更 10"],
  ]) {
    const copy = editorWords(locale);
    labels.add(copy.paste);
    assert.equal(hint(negation).negative, true);
    assert.equal(hint(negation).kind, "unknown");
    const item = selection(fragment("M", "chat", change), "x", 0, 0)!;
    assert.equal(item.kind, "set");
    assert.equal(item.verified, false);
  }
  assert.equal(labels.size, 5);
  const fallback = selection(fragment("M1", "mail", "Sélectionner la quantité"), "x", 0, 0)!;
  assert.deepEqual([fallback.intent, fallback.kind], ["unknown", "unknown"]);
});
test("11–13 · changing the voice or authority invalidates earlier attestation and dependent confirmation", () => {
  const p = statementExample("message");
  const a = preference(p, "c3", "signature verified");
  const changed = changePolicy(a, { role: "sender" });
  assert.equal(changed.replies.length, 0);
  assert.ok(changed.claims.every((c) => !c.verified && !c.selected));
  const changedSource = updateFragment(a, "M3", { source: "chat" });
  assert.equal(changedSource.replies.length, 0);
  assert.equal(changedSource.claims.find((c) => c.id === "c3")?.verified, false);
  const edited = updateClaim(a, "c3", { relation: "translation" });
  assert.equal(edited.claims.find((c) => c.id === "c3")?.selected, undefined);
});
test("14–15 · one reason per conflict, reversible without withdrawing a preference for another order", () => {
  const p = statementExample("pending");
  const c = p.claims.find((c) => c.id === "c3")!;
  p.claims.push({ ...c, id: "a", qty: "12" }, { ...c, id: "b", order: "another" });
  const first = preference(preference(p, "c3", "first"), "b", "other");
  assert.equal(preference(first, "a", " "), first);
  assert.equal(preference(first, "a", "x\u202E"), first);
  assert.equal(preference(first, "c1", "proposal"), first);
  const next = preference(first, "a", "second");
  assert.equal(next.claims.find((c) => c.id === "c3")?.selected, undefined);
  assert.equal(next.claims.find((c) => c.id === "b")?.selected, "other");
  assert.equal(next.claims.find((c) => c.id === "a")?.selected, "second");
  assert.equal(first.claims.find((c) => c.id === "c3")?.selected, "first");
  assert.equal(
    updateClaim(next, "a", { selected: undefined }).claims.find((c) => c.id === "a")?.selected,
    undefined,
  );
});

test("15 · new evidence reopens its own conflict without losing decisions for a different batch", () => {
  const p = statementExample("pending");
  const c = p.claims.find((c) => c.id === "c3")!;
  p.claims.push({ ...c, id: "rival", qty: "12", verified: false }, { ...c, id: "other", order: "X" });
  const choice = preference(preference(p, "c3", "signed"), "other", "signed order X");
  const preferred = (p: typeof choice) => p.claims.filter((c) => c.selected).map((c) => c.id);
  const reopened = updateClaim(choice, "rival", { verified: true });
  assert.deepEqual(preferred(reopened), ["other"]);
  const chosen = preference(reopened, "c3", "recheck");
  assert.deepEqual(preferred(updateClaim(chosen, "rival", { qty: "9" })), ["other"]);
  assert.deepEqual(preferred(removeClaim(chosen, "rival")), ["other"]);
});
