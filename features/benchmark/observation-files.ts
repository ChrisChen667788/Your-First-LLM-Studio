import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { decodePiece, pairPieces, type Piece, canRead } from "./capture-pairs";
import { publicWaitPlan } from "./capture-sample";
import { timingDigest, type Timing } from "./portable-client-clock";
import {
  generateOnly,
  parseObservation,
  receiptPrefix,
  type SavedObservation,
  validLink,
} from "./observation-receipt";

export type InputFile = Omit<Piece, "data"> &
  (
    | { kind: "piece"; piece: Piece; hash: string; native: boolean }
    | { kind: "receipt"; receipt: SavedObservation }
    | { kind: "invalid"; problem: "format" | "size" | "receipt" }
  );
type LogData = Extract<Piece["data"], { kind: "log" }>;
export type ObservationRow = {
  key: number;
  log: LogData;
  timing?: Timing;
  clockKey?: number;
  receiptKey?: number;
  receipt?: SavedObservation;
  state: "missing" | "clock" | "verified" | "ambiguous" | "conflict";
  pass: boolean | null;
  reusedId: boolean;
};
export async function readInput(
  file: Pick<File, "size" | "name" | "arrayBuffer">,
  key: number,
): Promise<InputFile> {
  const header = { key, size: file.size, name: file.name };
  if (!canRead([file])) return { ...header, kind: "invalid", problem: "size" };
  try {
    const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
    let format;
    try {
      format = JSON.parse(raw.replace(/^\uFEFF/, ""))?.format;
    } catch {
      /* stream */
    }
    if (typeof format === "string" && format.startsWith(receiptPrefix)) {
      try {
        return { ...header, kind: "receipt", receipt: await parseObservation(raw) };
      } catch {
        return { ...header, kind: "invalid", problem: "receipt" };
      }
    }
    const piece = await decodePiece(header, raw);
    if (piece.data.kind === "invalid")
      return { ...header, kind: "invalid", problem: piece.data.issue === "size" ? "size" : "format" };
    return {
      ...header,
      kind: "piece",
      piece,
      native:
        piece.data.kind === "log" &&
        piece.data.preview.protocol === "ollama" &&
        generateOnly(raw, file.size, piece.data.preview.result.model),
      hash: piece.data.kind === "clock" ? await timingDigest(raw) : piece.data.digest,
    };
  } catch {
    return { ...header, kind: "invalid", problem: "format" };
  }
}

export function observeFiles(inputs: InputFile[]) {
  const pieces = inputs.flatMap((f) => (f.kind === "piece" ? [f.piece] : []));
  const groups = pairPieces(pieces);
  const task = publicWaitPlan().tasks[0];
  const rows: ObservationRow[] = [];
  const attached = new Set<number>();
  for (const g of groups) {
    const data = g.item.data;
    if (data.kind !== "log") continue;
    const r = data.preview.result;
    const row: ObservationRow = {
      key: g.item.key,
      log: data,
      state: g.status === "missing" ? "missing" : g.status === "ambiguous" ? "ambiguous" : "conflict",
      pass: null,
      reusedId: false,
    };
    if (r.status === "complete" && r.text.trim())
      row.pass = evaluatePersonalJson(r.text, task.rule, task.id).passed;
    rows.push(row);
    if (!g.pair) continue;
    const timing = g.pair.timing;
    const clock = inputs.find((p) => p.key === g.other);
    if (clock?.kind !== "piece") continue;
    attached.add(clock.key);
    row.timing = timing;
    row.clockKey = clock.key;
    row.state = "clock";
    const matches = inputs.flatMap((f) =>
      f.kind === "receipt" && (f.receipt.response === data.digest || f.receipt.timing === clock.hash) ? [f] : [],
    );
    if (matches.length > 1) {
      row.state = "ambiguous";
      continue;
    }
    const receipt = matches[0];
    if (!receipt) continue;
    row.receiptKey = receipt.key;
    const native = inputs.some((p) => p.kind === "piece" && p.piece === g.item && p.native);
    if (!validLink(receipt.receipt, data.preview, clock.hash, timing, row.pass, native)) {
      row.state = "conflict";
      continue;
    }
    attached.add(receipt.key);
    row.receipt = receipt.receipt;
    row.state = "verified";
  }
  for (const row of rows) {
    if (row.timing && rows.some((other) => other !== row && other.timing?.request === row.timing?.request)) {
      row.reusedId = true;
      row.state = "conflict";
      row.receipt = undefined;
      if (row.receiptKey) attached.delete(row.receiptKey);
    }
  }
  return { rows, attached };
}
