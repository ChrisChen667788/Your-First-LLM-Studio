import assert from "node:assert/strict";
import { test } from "node:test";
import { locate, redactColumn, type LocateClues, type LocatePage } from "@/features/agent/locate-engine";

const row = { key: "0012", group: "甲仓", unit: "kg", field: "Qty", qualifier: "待核" };
const page = (text: string, kind: LocatePage["kind"] = "body", id = "a"): LocatePage => ({ id, text, kind });
const final = (text: string, kind: LocatePage["kind"] = "table"): LocatePage => ({
  ...page(text, kind),
  role: "final",
});
const confirmed = (p: LocatePage): LocatePage => ({
  ...p,
  mapping: Object.fromEntries(locate([p], {}).columns.map((c) => [c.id, c.suggested ?? "ignore"])),
});
const find = (p: LocatePage, c: LocateClues = row) => locate([p], c);
const table = "ID,Group,Qty,Unit,Status\n0012,甲仓,10,kg,已确认\n0012,乙仓,8,kg,待核";
test("06–08 · authorized text, repeated sentences and escaped Markdown preserve their original spans and roles", () => {
  const same = "  - 📝 0012 \\*\\*尚未\\*\\*确认";
  const raw = ["背景一", "", "背景二", "# 示例", same, "# 正式交付", same].join("\r\n");
  for (const kind of ["body", "attachment"] as const) {
    const result = find(page(raw, kind), { key: "0012", phrase: "0012 尚未确认" });
    assert.equal(result.ambiguous, true);
    const both = result.items.filter((i) => !i.extra);
    assert.deepEqual(
      both.map((i) => [i.role, i.heading, i.start]),
      [
        ["final", "正式交付", raw.lastIndexOf(same)],
        ["example", "示例", raw.indexOf(same)],
      ],
    );
    for (const item of both) {
      assert.equal(raw.slice(item.start, item.end), same);
      assert.equal(item.text, same);
      assert.ok(!item.formatOnly);
    }
    assert.deepEqual(
      result.items.filter((i) => i.extra).map((i) => i.text),
      ["背景一", "背景二"],
    );
  }
  const allowed = page(same);
  assert.doesNotMatch(JSON.stringify(find(allowed)), /示例|背景/);
  assert.equal(find(page("12 kg"), { phrase: "12 kg" }).items[0].extra, true);
  assert.equal(find(page("0012 = 10"), { key: "12" }).items[0].extra, true);
});
test("09 · the same value with negation moved or condition deleted remains visible in all languages", () => {
  const phrases = [
    ["0012 未确认", "0012 已确认"],
    ["0012 未確認", "0012 已確認"],
    ["0012 not confirmed", "0012 confirmed"],
    ["0012 not confirmed", "not confirmed 0012"],
    ["0012 未確定", "0012 確定"],
    ["0012 미확정", "0012 확정"],
    ["若提交 0012", "已提交 0012"],
    ["0012 if allowed", "0012 allowed"],
  ];
  for (const [phrase, changed] of phrases) {
    const rows = find(page("  • " + phrase + "\n" + changed), { key: "0012", phrase }).items;
    assert.equal(rows[0].text, changed);
    assert.equal(rows[0].formatOnly, false);
    assert.ok(rows[0].conflicts.includes("qualifier"), phrase);
    assert.equal(rows[1].formatOnly, true);
    assert.ok(rows[0].risk > rows[1].risk);
  }
  for (const different of ["0012 “待核”", "0012 \\待核", "0012 待核 kg", "0012 待核 12"]) {
    assert.equal(find(page(different), { key: "0012", phrase: "0012 待核" }).items[0].formatOnly, false);
  }
});
test("10 · split claim and missing second half remain pending rather than implying two changes", () => {
  const phrase = "0012 待核，先确认撤回范围";
  const split = find(page("0012 待核，\n先确认撤回范围"), { phrase, key: "0012" });
  assert.equal(split.ambiguous, true);
  assert.ok(split.items.every((i) => i.conflicts.includes("partial") && !i.extra && !i.batch));
  const half = find(page("0012 待核"), { phrase, key: "0012" });
  assert.ok(half.items[0].conflicts.includes("partial"));
  assert.ok(!find(page(phrase), { phrase }).items[0].conflicts.includes("partial"));
});
test("11–12 · Markdown column tiers and CSV reordering preserve role offsets without ordinal fallback", () => {
  const p = final(
    "|基本|基本|现值|历史|备注|现值|\n|货号|仓别|数量|数量|数量|单位|\n|---|---|---|---|---|---|\n|0012|甲仓|10|12|数量\\|样例|kg|",
  );
  const result = find(p);
  assert.deepEqual(
    result.columns.map((c) => c.label),
    ["基本 / 货号", "基本 / 仓别", "现值 / 数量", "历史 / 数量", "备注 / 数量", "现值 / 单位"],
  );
  assert.equal(result.items[0].batch, false);
  const mapped = {
    ...p,
    mapping: Object.fromEntries(
      result.columns.map((c) => [
        c.id,
        c.label.startsWith("历史") || c.label.startsWith("备注") ? "ignore" : c.suggested!,
      ]),
    ),
  };
  const verified = find(mapped).items[0];
  assert.equal(verified.fields.value, "10");
  assert.equal(verified.batch, true);
  const note = verified.cells[4];
  assert.equal(note.text, "数量|样例");
  assert.equal(p.text.slice(note.start, note.end), "数量\\|样例");
  const reordered = confirmed(final('Qty,Unit,ID,Group,Note\r\n10,kg,0012,甲仓,"a,b""b\r\nc"'));
  const re = find(reordered);
  assert.equal(re.items[0].fields.value, "10");
  assert.equal(re.items[0].cells[4].text, 'a,b"b\r\nc');
  assert.equal(re.items[0].batch, true);
  const repeated = confirmed(final("Qty,Unit,ID,Group,Qty\n10,kg,0012,甲仓,12"));
  assert.ok(find(repeated).items[0].conflicts.includes("duplicate"));
  assert.equal(find(repeated).items[0].fields.value, undefined);
  const noHeader = final("0012,甲仓,10,kg\n0012,乙仓,8,kg");
  assert.equal(find(noHeader).columns.length, 0);
  assert.ok(find(noHeader).items.every((i) => !i.batch && i.conflicts.includes("mapping")));
});
test("13 · identity is an exact tuple. Blank lots, unknown lots and absent fields differ", () => {
  const p = confirmed(
    final("ID,Group,Order,Qty,Unit\n0012,甲仓,,10,kg\n0012,甲仓,?,10,kg\n12,甲仓,,10,kg\n0012,乙仓,,10,kg"),
  );
  const result = find(p, { ...row, order: "" });
  assert.equal(result.items.filter((i) => !i.extra).length, 1);
  assert.equal(result.items[0].fields.order, "");
  assert.equal(result.items[0].batch, true);
  assert.equal(find(p, { ...row, order: "?" }).items[0].fields.order, "?");
  const missing = find(confirmed(final(table)), { ...row, order: "" });
  assert.ok(missing.items[0].conflicts.includes("missing"));
  assert.equal(missing.items[0].batch, false);
  assert.ok(find(p, row).ambiguous);
});
test("14–15 · repeated headers, subtotals, omitted warehouses and duplicates across pages", () => {
  const p = final(table + "\nID,Group,Qty,Unit,Status\n0012,,10,kg,待核\n合计,,28,kg,");
  const report = locate([confirmed(p), confirmed({ ...p, id: "p2" })], row);
  assert.equal(report.items.length, 6);
  assert.ok(!report.items.some((i) => i.text.includes("ID") || i.text.includes("合计")));
  const exact = report.items.filter((i) => !i.extra);
  assert.equal(exact.length, 2);
  assert.ok(exact.every((i) => !i.batch && i.conflicts.includes("duplicate")));
  assert.ok(
    report.items.filter((i) => i.fields.group === "").every((i) => i.conflicts.includes("group") && i.extra),
  );
  const next = locate([p, { ...final("ID,Qty,Unit\n0012,12,kg"), id: "continued" }], row);
  assert.ok(next.items.find((i) => i.page === "continued")?.conflicts.includes("group"));
});
test("16–17 · arrays, escaped JSON properties, repeated object identities and role-specific field paths", () => {
  const input =
    '{"example":{"id":"0012","qty":12},"returns":{"qty":0},"final":[{"id":"0013","qty":8},{"id":"0012","q\\u0074y":10,"note":"qty"},{"id":"0012","qty":12}]}';
  const result = find(page(input, "json"), { key: "0012", field: "qty" });
  const rows = result.items.filter((i) => !i.extra);
  assert.deepEqual(
    rows.map((i) => i.path),
    ["$.final[1]", "$.final[2]", "$.example"],
  );
  assert.deepEqual(
    rows.map((i) => i.role),
    ["final", "final", "example"],
  );
  assert.equal(result.columns.filter((c) => c.suggested === "value").length, 3);
  assert.ok(result.items.some((i) => i.path === "$.returns" && i.extra));
  assert.deepEqual(
    rows.map((i) => i.fields.value),
    ["10", "12", "12"],
  );
  assert.equal(rows[0].cells[1].path, "$.final[1].qty");
  for (const item of rows) for (const c of item.cells) assert.equal(input.slice(c.start, c.end), c.text);
  const moved = find(page('{"final":[{"id":"0012","qty":10},{"id":"0013","qty":8}]}', "json"), {
    key: "0012",
  });
  assert.equal(moved.items[0].path, "$.final[0]");
  assert.equal(moved.items[0].fields.value, "10");
  const nonField = find(page('{"msg":"qty"}', "json"), { field: "qty" }).items[0];
  assert.ok(nonField.extra && nonField.conflicts.includes("field"));
});
test("18–19 · duplicate keys remain distinct, incomplete pages withhold bulk actions, falsy tokens survive", () => {
  const repeated = confirmed(final('{"id":"0012","qty":9,"q\\u0074y":0,"unit":"kg","group":"甲仓"}', "json"));
  const one = find(repeated).items[0];
  assert.ok(one.conflicts.includes("duplicate") && !one.batch);
  assert.deepEqual(
    one.cells.filter((c) => c.path === "$.qty").map((c) => c.text),
    ["9", "0"],
  );
  const p = page(
    '[{"id":"0012","qty":false},{"id":"0012","qty":0},{"id":"0012","qty":null},{"id":"0012","qty":""},{"id":"0012"}]',
    "json",
  );
  const rows = find(p, { key: "0012", field: "qty" }).items.sort((a, b) => a.start - b.start);
  assert.deepEqual(
    rows.map((i) => i.fields.value),
    ["false", "0", "null", '""', undefined],
  );
  assert.ok(rows[4].conflicts.includes("missing"));
  for (const input of [
    '{"id":"0012","qty":9,',
    '[{"id":"0012","qty":9}',
    '{"id":"0012"}broken',
    "[".repeat(60),
    '{"qty":01}',
  ]) {
    const incomplete = find(page(input, "json"));
    assert.ok(incomplete.truncated && incomplete.items.every((i) => !i.batch));
  }
});
test("20–25 · confirmed cross-format fields only, rank status before layout, report ties and extra content", () => {
  for (const p of [
    final(table),
    final('{"ID":"0012","Group":"甲仓","Qty":10,"Unit":"kg","Status":"已确认"}', "json"),
  ]) {
    const guessed = find(p).items[0];
    assert.equal(guessed.batch, false);
    assert.ok(guessed.conflicts.includes("mapping"));
    const q = confirmed(p);
    const item = find(q).items[0];
    assert.equal(item.batch, true);
    assert.ok(item.conflicts.includes("status"));
    assert.ok(item.matched.includes("unit"));
    assert.ok(!find({ ...q, role: "unknown" }).items[0].batch);
    assert.ok(!find(q, { ...row, unit: "lb" }).items[0].batch);
    assert.ok(!find({ ...q, truncated: true }).items[0].batch);
  }
  const original = confirmed(final(table));
  assert.equal(find(original).ambiguous, false);
  const relaxed = find(original, { key: "0012", unit: "kg" });
  assert.ok(relaxed.ambiguous && relaxed.items.every((i) => !i.batch));
  assert.ok(find(original, { key: "0009" }).items.every((i) => i.extra));
  assert.deepEqual(locate([], row), { items: [], columns: [], truncated: false, ambiguous: false });
  const changed = find(page(" * 0012 待核\n0012 已确认"), { key: "0012", phrase: "0012 待核" }).items;
  assert.ok(changed[0].conflicts.includes("status") && !changed[0].formatOnly && changed[1].formatOnly);
});
test("43 · column revocation strips headings and raw values, including JSON duplicates and quoted CSV", () => {
  for (const p of [
    final('ID,Group,Private,Qty\n0012,甲仓,"secret,1",10\nID,Group,Private,Qty\n0013,乙仓,"secret\n2",8'),
    final(
      '[{"id":"0012","Private":"secret","qty":12},{"id":"0013","Private":"secret","Private":"secret","qty":8}]',
      "json",
    ),
  ]) {
    const col = find(p).columns.find((c) => c.label.endsWith("Private"))!;
    const stripped = redactColumn(confirmed(p), col.id);
    assert.ok(stripped.text.includes("0012") && stripped.text.includes("0013"));
    assert.doesNotMatch(JSON.stringify([stripped, find(stripped)]), /Private|secret/);
    assert.equal(stripped.mapping, undefined);
    assert.equal(redactColumn(p, "stale").text, "");
    assert.equal(redactColumn({ ...p, truncated: true }, col.id).text, "");
  }
});
test("46 · frozen A/B/C deliveries: reorder, split, alias the columns and rotate JSON keys", () => {
  // The expected fields are independent of any scoring/locating function. Each
  // fixture has an unrelated row, a demonstration and a real delivery.
  const examples = [
    {
      letter: "A",
      body: "演示稿写了 12 kg。\nF7 最后核实为 10 kg，\n待确认撤回的是哪份。",
      status: "待核",
      qty: "",
      changed: false,
    },
    { letter: "B", body: "要先确认\n撤回对象。", status: "已确认", qty: "12", changed: true },
    {
      letter: "C",
      body: "若撤回 F7 则恢复 12 kg，\n否则仍为 10 kg。",
      status: "待核",
      qty: "0",
      changed: false,
    },
  ];
  for (const { body, status, qty, changed, letter } of examples) {
    const prose = page(body, "body", "explanation");
    const items = [
      { ID: "0012", Group: "乙仓", Qty: "12", Unit: "kg", Status: "已确认" },
      { Status: status, Qty: qty, Group: "甲仓", Unit: "kg", ID: "0012" },
    ];
    const line = [status, "kg", qty, "甲仓", "0012"].join("\t");
    const csv = confirmed(
      final(
        "状态\t单位\t数量\t仓别\t货号\n未确认\tkg\t8\t新仓\t0013\n" + line + "\n已确认\tkg\t12\t乙仓\t0012",
      ),
    );
    const object = confirmed(final(JSON.stringify({ example: items[0], final: items }), "json"));
    for (const p of [csv, object]) {
      const report = locate([prose, p], row);
      const relevant = report.items.filter((i) => !i.extra);
      assert.equal(relevant.length, 1, letter);
      const selected = relevant[0];
      assert.equal(selected.text, p.kind === "json" ? JSON.stringify(items[1]) : line, letter);
      assert.equal(selected.fields.value, p.kind === "json" ? JSON.stringify(qty) : qty);
      assert.equal(selected.conflicts.includes("status"), changed);
      assert.equal(selected.role, "final");
      assert.ok(report.items.some((i) => i.extra && i.fields.group?.includes("乙仓")));
      if (p.kind === "json") {
        assert.ok(report.items.some((i) => i.role === "example" && i.extra));
        assert.equal(selected.path, "$.final[1]");
      } else assert.ok(report.items.some((i) => i.fields.group === "新仓" && i.extra));
    }
  }
});
test("46 · two delivery pages, switched role, missing qualifiers, partial mapping and pathological inputs", () => {
  const p = confirmed(final(table));
  const d = confirmed({ ...final(table), id: "d" });
  const r = locate([p, d], row);
  assert.equal(r.items.filter((x) => !x.extra).length, 2);
  assert.ok(r.ambiguous && r.items.every((x) => !x.batch));
  const aliases = final("SKU,仓别,旧数值,新数值,单位,状态\n0012,甲仓,12,10,kg,已确认");
  const columns = find(aliases).columns;
  const wrong = {
    ...aliases,
    mapping: Object.fromEntries(columns.map((c) => [c.id, c.suggested ?? "ignore"])),
  };
  assert.ok(find(wrong).items[0].conflicts.includes("field"));
  const right: LocatePage = { ...wrong, mapping: { ...wrong.mapping, [columns[3].id]: "value" } };
  assert.equal(find(right).items[0].fields.value, "10");
  assert.ok(find(right).items[0].batch);
  assert.ok(!find({ ...right, role: "draft" }).items[0].batch);
  assert.equal(find(page("0013 待核"), { key: "0012", phrase: "0012 待核" }).items[0].extra, true);
  assert.equal(
    find(page("0012 未确认\n0012 确认"), { key: "0012", phrase: "0012 未确认" }).items[0].text,
    "0012 确认",
  );
  for (const bad of [
    page("x".repeat(130000)),
    page("a,b\n".repeat(5000), "table"),
    page('ID,Qty\n0012,"10"broken', "table"),
  ]) {
    assert.equal(find(bad).truncated, true);
  }
  const colliding = page('[{"id":"0012","private":"x"},{"id":"0012","private":{"nested":"secret"}}]', "json");
  const id = find(colliding).columns.find((c) => c.label === "$[*].private")!.id;
  assert.equal(redactColumn(colliding, id).text, "");
});
test("23,28 · a sign is not layout and an example cannot promote its own nested final to a delivery", () => {
  const value = find(page("- 12 kg for 0012"), { key: "0012", phrase: "12 kg for 0012" }).items[0];
  assert.equal(value.formatOnly, false);
  const nested = confirmed(
    final('{"example":{"final":[{"id":"0012","group":"甲仓","unit":"kg","qty":10}]}}', "json"),
  );
  const item = find(nested).items[0];
  assert.equal(item.role, "example");
  assert.equal(item.batch, false);
  const withNote = find(final("id,group,unit,qty,note\n0012,甲仓,kg,10,total"));
  assert.equal(withNote.items[0].fields.key, "0012");
});
