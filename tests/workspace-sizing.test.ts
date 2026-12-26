import test from "node:test";
import assert from "node:assert/strict";
import {
  applyPreset,
  defaultDock,
  paneSize,
  readDock,
  resizeDock,
} from "@/components/layout/workspace-sizing";

test("panel layouts reject damaged or unrecognised preferences without mutating defaults", () => {
  for (const value of [
    null,
    "",
    "[",
    "42",
    '{"width":250}',
    '{"width":-3,"flip":false}',
    '{"width":300,"flip":"yes"}',
  ]) {
    assert.deepEqual(readDock(value), defaultDock);
  }
  const dock = readDock('{"flip":true,"width":493,"other":"ignored"}');
  assert.deepEqual(dock, { flip: true, width: 493 });
  assert.equal(paneSize("workflow", 1240, dock).right, false);
  assert.equal(paneSize("compare", 1240, dock).right, true);
});

test("a saved width survives narrow and stacked layouts and leaves room for the main editor", () => {
  const dock = { flip: false, width: 530 };
  assert.equal(paneSize("workflow", 640, dock).enabled, false);
  assert.equal(paneSize("workflow", 900, dock).width, 388);
  assert.equal(paneSize("workflow", 1240, dock).width, 530);
  for (const id of ["chat", "retrieval", "compare", "draft", "workflow"] as const) {
    for (let span = 280; span <= 2300; span += 11) {
      const s = paneSize(id, span, dock);
      assert.ok(s.min <= s.width && s.width <= s.max);
      if (s.enabled) assert.ok(span - s.width - 18 >= 412);
      assert.equal(s.limit(-1), s.min);
      assert.equal(s.limit(1600), s.max);
    }
  }
});

test("the two rails keep their sides, offer a bounded canvas and never overlap across fold combinations", () => {
  for (const flip of [true, false])
    for (const folded of [true, false])
      for (const paletteFolded of [true, false]) {
        const dock = { width: 506, flip, paletteWidth: 256, folded, paletteFolded };
        for (let span = 1020; span < 2100; span += 13) {
          const { width, max, right, rail, palette } = paneSize("draft", span, dock);
          assert.equal(right, !flip);
          assert.equal(palette.right, flip);
          assert.ok(width <= max && palette.width <= palette.max);
          const remaining =
            span - rail - palette.rail - (folded ? 0 : width) - (paletteFolded ? 0 : palette.width);
          assert.ok(remaining >= 478);
        }
        const spacious = paneSize("draft", 2000, dock);
        assert.equal(spacious.width, 506);
        assert.equal(spacious.palette.width, 256);
      }
});

test("Focus preserves custom widths, adaptive presets fit the viewport and dragging only changes one side", () => {
  const custom = { width: 385, flip: true, paletteWidth: 182 };
  const focus = applyPreset("editor", custom, "draft");
  assert.deepEqual(focus, { ...custom, folded: true, paletteFolded: true });
  const balanced = applyPreset("balanced", focus, "draft");
  assert.equal(paneSize("draft", 1240, balanced).width, 300);
  const details = applyPreset("details", focus, "draft");
  const normal = paneSize("draft", 1240, details);
  assert.equal(normal.width, normal.max);
  assert.ok(paneSize("draft", 1024, details).width < normal.width);
  const resized = resizeDock(details, normal, "palette", 172);
  assert.equal(resized.preset, undefined);
  assert.equal(resized.width, normal.width);
  assert.equal(resized.paletteWidth, 172);
  const panel = resizeDock(details, normal, "panel", 320);
  assert.equal(panel.paletteWidth, normal.palette.width);
  assert.equal(panel.width, 320);
  assert.equal(panel.flip, true);
});

test("fold preferences do not cross to chat or leak palette fields to two-column layouts", () => {
  const saved = JSON.stringify({
    width: null,
    flip: true,
    folded: true,
    paletteFolded: true,
    paletteWidth: 200,
    preset: "details",
    draft: "private",
  });
  const shared = { width: null, flip: true, preset: "details" };
  assert.deepEqual(readDock(saved, "chat"), shared);
  assert.deepEqual(readDock(saved, "workflow"), { ...shared, folded: true });
  assert.deepEqual(readDock(saved, "draft"), {
    ...shared,
    folded: true,
    paletteFolded: true,
    paletteWidth: 200,
  });
  assert.deepEqual(
    readDock(
      '{"width":null,"flip":false,"folded":"no","paletteWidth":850,"paletteFolded":1,"preset":"debug"}',
      "draft",
    ),
    defaultDock,
  );
});
