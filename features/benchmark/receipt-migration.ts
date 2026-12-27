import { parseDeviceReceipt, type Receipt } from "./device-receipt";
export const rawV2 = "local-llm-lab.device-check.v2";
const rawV1 = "local-llm-lab.device-check.v1";

export async function legacyCopy(input: Receipt) {
  if (input.schema !== rawV2) throw Error("requires-v2");
  const original = await parseDeviceReceipt(new File([JSON.stringify(input)], "original.json"));
  // Validate before dropping anything. Never repair missing clocks or
  // authorization checks, even if doing so would make v1 import possible.
  const next = { ...original, schema: rawV1 };
  delete next.residency;
  next.stages = original.stages.map((stage) => {
    const copy = { ...stage };
    delete copy.pressureWindow;
    delete copy.inFlightAtStop;
    return copy;
  });
  const file = new File([JSON.stringify(next)], "device-summary-" + original.runId + "-v1.json", {
    type: "application/json",
  });
  const reread = await parseDeviceReceipt(file);
  if (
    reread.runId !== input.runId ||
    reread.recipeSha256 !== input.recipeSha256 ||
    reread.stopped !== input.stopped ||
    reread.schema !== rawV1 ||
    reread.stages.length !== input.stages.length ||
    reread.modelHash !== input.modelHash
  )
    throw Error("changed");
  return file;
}
