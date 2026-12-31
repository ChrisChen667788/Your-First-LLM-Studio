import { createPortablePlan } from "./portable-sheet";

export function publicWaitPlan() {
  return createPortablePlan(
    {
      scenario: "Public sample",
      draft: null,
      at: null,
      tasks: [
        {
          source: "Sample",
          prompt: "包裹共 7 件，已寄出 2 件。还剩几件？请用 left 表示剩余件数。/no_think",
          critical: true,
          exact: true,
          fields: [{ key: "left", type: "number", value: "5" }],
        },
      ],
    },
    [1],
    "zh-CN",
    "publicWait",
  );
}
