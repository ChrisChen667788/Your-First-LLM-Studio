import assert from "node:assert/strict";
import test from "node:test";
import {
  blankAttachment,
  compareMedia,
  complete,
  imageLimit,
  localRaster,
  raster,
  slotLimit,
  type Attachment,
} from "@/features/agent/basis-media";
import { mediaWords } from "@/features/agent/basis-media-copy";

const one = "a".repeat(64),
  two = "b".repeat(64);
const approved = (hash: string, extras: Partial<Attachment> = {}): Attachment => ({
  ...blankAttachment(),
  hash,
  mode: "image",
  transform: "original",
  field: "inside",
  approved: true,
  ...extras,
});

test("22 · a paraphrase has an explicit source and a separate received text", () => {
  const a = approved(one, { mode: "manual", text: "Quantity 21", actual: "" });
  assert.equal(complete(a), false);
  const b = { ...a, actual: "21 kg" };
  assert.equal(complete(b), true);
  assert.equal(compareMedia([b], [{ ...b, approved: false }]).evidence.state, "unknown");
  assert.equal(compareMedia([b], [{ ...b, actual: "12 kg" }]).evidence.state, "different");
  assert.equal(compareMedia([b], [{ ...b, text: "21 kg", mode: "ocr" }]).evidence.state, "same");
  assert.equal(compareMedia([b], [approved(one)]).evidence.state, "different");
  assert.equal(
    compareMedia([approved(one, { mode: "ocr", actual: "12 kg" })], [b]).evidence.state,
    "unknown",
  );
});

test("23 · ordinal references are not a set, even when both files occur on both sides", () => {
  const a = approved(one),
    b = approved(two);
  const check = compareMedia([a, b, a], [b, a, a]);
  assert.equal(check.evidence.state, "different");
  assert.deepEqual(
    check.rows.map((x) => x.moved),
    [true, true, false],
  );
  assert.deepEqual(check.evidence.affected, [1, 2]);
  assert.deepEqual(check.evidence.files, [one, two]);
  const same = compareMedia([a, b], [a, b], ["alpha", "beta"], ["gamma", "delta"]);
  assert.equal(same.evidence.state, "same");
  assert.deepEqual(same.evidence.affected, []);
  assert.equal(compareMedia([a, b], [a]).evidence.state, "unknown");
  const aliases = compareMedia([], [], ["a", "b"], ["b", "a"]);
  assert.equal(aliases.evidence.state, "unknown");
  assert.ok(aliases.rows.every((x) => x.moved));
});

test("24 · file equality cannot prove delivery, crop scope or target readability", () => {
  const a = approved(one);
  for (const invalid of [
    { transform: "" },
    { field: "" },
    { transform: "crop", details: " " },
    { transform: "both" },
    { transform: "resize" },
    { hash: undefined },
  ] as const) {
    assert.equal(compareMedia([a], [{ ...a, ...invalid }]).evidence.state, "unknown");
  }
  const cropped = approved(one, { transform: "crop", details: "0,0,128,96" });
  assert.equal(compareMedia([cropped], [cropped]).evidence.state, "same");
  assert.equal(compareMedia([cropped], [{ ...cropped, details: "8,8,32,32" }]).evidence.state, "different");
  const outside = { ...cropped, field: "outside" as const };
  assert.equal(compareMedia([cropped], [outside]).evidence.state, "different");
  assert.equal(compareMedia([outside], [outside]).evidence.state, "unknown");
});

test("25 · identifiers never trigger a fetch or stand in for actual images", () => {
  const url = "https://example.invalid/file.png";
  const code = compareMedia([], [], [url], [url]);
  assert.equal(code.evidence.state, "unknown");
  assert.doesNotMatch(code.evidence.authorized, /example|file\.png/);
  const mismatch = compareMedia([approved(one)], [approved(two)], ["same"], ["same"]);
  assert.equal(mismatch.evidence.state, "different");
  assert.equal(mismatch.rows[0].alias, true);
  const collision = compareMedia(
    [approved(one), approved(two)],
    [approved(one), approved(two)],
    ["same", "same"],
    ["a", "b"],
  );
  assert.ok(collision.rows.every((x) => x.alias));
  assert.equal(collision.evidence.state, "unknown");
  const big = Array.from({ length: slotLimit + 1 }, () => approved(one));
  assert.equal(compareMedia(big, big).evidence.state, "unknown");
  assert.equal(compareMedia(big, big).evidence.authorized, "");
  assert.equal(compareMedia([], []).evidence.state, "unknown");
});

test("22,25 · decode only bounded local rasters and bind identity to content", async () => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    "base64",
  );
  const a = await localRaster(new File([png], "a.png"));
  const b = await localRaster(new File([png], "b.png"));
  assert.deepEqual([a.width, a.height, a.blob.type], [1, 1, "image/png"]);
  assert.equal(a.hash, b.hash);
  const jpeg = Uint8Array.from([
    255, 216, 255, 224, 0, 6, 1, 2, 3, 4, 255, 192, 0, 12, 8, 0, 32, 0, 2, 0, 1, 1, 1, 1, 255, 217,
  ]);
  assert.deepEqual(raster(jpeg.buffer), { width: 2, height: 32, type: "image/jpeg" });
  await assert.rejects(() =>
    localRaster(new Blob(["<svg><image href='https://example.invalid'/></svg>"], { type: "image/png" })),
  );
  const tall = Uint8Array.from(png);
  new DataView(tall.buffer).setUint32(20, 8193);
  assert.throws(() => raster(tall.buffer));
  await assert.rejects(() => localRaster(new Blob([new Uint8Array(imageLimit + 1)])));
});
test("47 · five localized headings for media review", () => {
  const labels = ["zh-CN", "en", "zh-TW", "ko", "ja"].map((x) => mediaWords(x).title);
  assert.equal(new Set(labels).size, 5);
});
