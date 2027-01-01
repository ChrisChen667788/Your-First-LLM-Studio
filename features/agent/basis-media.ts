import type { MediaEvidence } from "./basis-types";

// Records remain in memory. Display ordinals instead of file names or untrusted URLs.
export const imageLimit = 8 * 1024 * 1024;
export const slotLimit = 8;
export const modes = ["image", "ocr", "manual"] as const;
export const transforms = ["original", "crop", "resize", "both"] as const;
export type Attachment = {
  hash?: string;
  mode: (typeof modes)[number] | "";
  text: string;
  actual: string;
  transform: (typeof transforms)[number] | "";
  details: string;
  field: "inside" | "outside" | "";
  approved: boolean;
};
export const blankAttachment = (): Attachment => ({
  mode: "",
  text: "",
  actual: "",
  transform: "",
  details: "",
  field: "",
  approved: false,
});

// Reject unsupported and oversized sources before asking the browser to decode.
// In particular no XML, SVG, HTML or address-like paste can become a preview.
function dimensions(width: number, height: number, type: "image/png" | "image/jpeg") {
  if (!width || !height || width > 8192 || height > 8192 || width * height > 8_400_000) throw Error("size");
  return { width, height, type };
}
export function raster(bytes: ArrayBuffer) {
  const x = new DataView(bytes);
  if (x.byteLength < 24 || x.byteLength > imageLimit) throw Error("size");
  if (
    x.getUint32(0) === 0x89504e47 &&
    x.getUint32(4) === 0x0d0a1a0a &&
    x.getUint32(8) === 13 &&
    x.getUint32(12) === 0x49484452
  )
    return dimensions(x.getUint32(16), x.getUint32(20), "image/png");
  if (x.getUint16(0) !== 0xffd8) throw Error("format");
  let pos = 2;
  while (pos + 8 < x.byteLength && x.getUint8(pos) === 0xff) {
    const code = x.getUint8(pos + 1);
    if (code === 0xff) {
      pos++;
      continue;
    }
    if (code === 0xda || code === 0xd9) break;
    const length = x.getUint16(pos + 2);
    if (length < 2 || pos + 2 + length > x.byteLength) break;
    if ([0xc0, 0xc1, 0xc2].includes(code) && length >= 8)
      return dimensions(x.getUint16(pos + 7), x.getUint16(pos + 5), "image/jpeg");
    pos += length + 2;
  }
  throw Error("format");
}
export async function localRaster(file: Blob) {
  if (!file.size || file.size > imageLimit) throw Error("size");
  const bytes = await file.arrayBuffer();
  const { type, width, height } = raster(bytes);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return { hash, width, height, blob: new Blob([bytes], { type }) };
}

export function complete(x?: Attachment) {
  return !!(
    x &&
    x.hash &&
    /^[0-9a-f]{64}$/.test(x.hash) &&
    (x.field === "inside" || x.field === "outside") &&
    x.mode &&
    modes.includes(x.mode) &&
    x.transform &&
    transforms.includes(x.transform) &&
    (x.transform === "original" || x.details.trim()) &&
    (x.mode === "image" || (x.text.trim() && x.actual.trim()))
  );
}
function supplied(x: Attachment) {
  return [
    x.hash,
    x.transform,
    x.transform === "original" ? "" : x.details,
    x.field,
    x.mode === "image" ? null : x.actual,
  ];
}
function authorized(x: Attachment) {
  return [supplied(x), x.mode, x.mode === "image" ? "" : x.text, x.approved];
}
export function compareMedia(a: Attachment[], b: Attachment[], idsA: string[] = [], idsB: string[] = []) {
  const n = Math.max(a.length, b.length, idsA.length, idsB.length);
  const files = new Map<string, Set<string>>();
  for (const [images, ids] of [
    [a, idsA],
    [b, idsB],
  ] as const) {
    for (const [i, slot] of images.entries()) {
      if (!ids[i] || !slot.hash) continue;
      if (!files.has(ids[i])) files.set(ids[i], new Set());
      files.get(ids[i])!.add(slot.hash);
    }
  }
  const rows = Array.from({ length: Math.min(n, slotLimit) }, (_, i) => {
    const left = a[i],
      right = b[i];
    const paired = !!left?.approved && !!right?.approved && complete(left) && complete(right);
    const moved = !!(
      (left?.hash && b.some((y, j) => i !== j && y.hash === left.hash) && left.hash !== right?.hash) ||
      (right?.hash && a.some((y, j) => i !== j && y.hash === right.hash) && right.hash !== left?.hash) ||
      (idsA[i] && idsB[i] !== idsA[i] && idsB.includes(idsA[i])) ||
      (idsB[i] && idsB[i] !== idsA[i] && idsA.includes(idsB[i]))
    );
    const alias = [idsA[i], idsB[i]].some((id) => (files.get(id)?.size ?? 0) > 1);
    const state: MediaEvidence["state"] = !paired
      ? "unknown"
      : JSON.stringify(supplied(left)) !== JSON.stringify(supplied(right))
        ? "different"
        : left.field === "outside" || alias || moved
          ? "unknown"
          : "same";
    return { position: i + 1, state, moved, alias };
  });
  const overflow = n > slotLimit;
  const state: MediaEvidence["state"] =
    !n || overflow || rows.some((x) => x.state === "unknown")
      ? "unknown"
      : rows.some((x) => x.state === "different")
        ? "different"
        : "same";
  const evidence: MediaEvidence = {
    state,
    files: overflow ? undefined : [...new Set([...a, ...b].flatMap((x) => (x.hash ? [x.hash] : [])))],
    affected: rows.filter((x) => x.state !== "same" || x.moved || x.alias).map((x) => x.position),
    authorized: overflow || !n ? "" : JSON.stringify([a.map(authorized), b.map(authorized)]),
  };
  return { rows, evidence, overflow };
}
