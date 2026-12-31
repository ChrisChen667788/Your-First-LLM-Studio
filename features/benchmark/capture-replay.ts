import { publicWaitPlan } from "./capture-sample";
import { freezeScope, makeBudget } from "./portable-scope";
import { timedStream, timingFormat } from "./portable-client-clock";
import { bindWait } from "./portable-wait-binding";

export async function replaySample() {
  const plan = publicWaitPlan();
  const active = await freezeScope(plan, [], makeBudget(plan, [1], "both"), 2, []);
  const runs = await Promise.all(
    (["A", "B"] as const).map(async (side) => {
      const at = side === "A" ? [120, 1420, 1550, 1600] : [400, 460, 500, 560];
      const raw = ['{"left":', "5", "}", ""]
        .map((response, index) => JSON.stringify({ model: "example-" + side, response, done: index === 3 }))
        .join("\n");
      const loaded = await timedStream(raw);
      if (!("parse" in loaded)) throw loaded.unavailable;
      const { parse, preview } = loaded;
      const timing = parse(
        JSON.stringify({
          format: timingFormat,
          unit: "ms",
          clock: "replay",
          request: "demo-" + side,
          digest: preview.logDigest,
          started: 0,
          sent: 10,
          firstByte: at[0],
          ended: at[3],
          frames: at.map((n, i) => ({ seq: i + 1, at: n })),
        }),
      );
      const run = bindWait({ plan, active, rows: [] }, preview, timing, side, 1, null);
      if (!run?.pass) throw Error("sample");
      return run;
    }),
  );
  return { runs, active };
}
