import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getLocalAgentDataPath } from "@/lib/agent/data-dir";

type LaneAnswer = { requestId: string; targetId: string; prompt: string; output: string };
function hashes(lane: LaneAnswer) {
  const digest = (value: string[]) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
  return {
    slot: digest(["compare-lane-v1", lane.requestId, lane.targetId]),
    answer: digest([lane.prompt, lane.output]),
  };
}
// Keep one small receipt per distinct successful lane output. Collecting full text is an explicit user action.
function receiptPath(lane: LaneAnswer) {
  const { slot, answer } = hashes(lane);
  return {
    directory: getLocalAgentDataPath("compare-original-receipts", slot.slice(0, 2)),
    filename: slot + "-" + answer,
    answer,
  };
}
export function recordCompareOriginal(lane: LaneAnswer) {
  if (!lane.prompt.trim() || !lane.output.trim()) return undefined;
  const { directory, filename, answer } = receiptPath(lane);
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    writeFileSync(join(directory, filename), answer, { flag: "wx", mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") return undefined;
  }
  return { requestId: lane.requestId, prompt: lane.prompt };
}
export function isRecordedCompareOriginal(lane: LaneAnswer) {
  const { directory, filename, answer } = receiptPath(lane);
  try {
    return readFileSync(join(directory, filename), "utf8") === answer;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}
