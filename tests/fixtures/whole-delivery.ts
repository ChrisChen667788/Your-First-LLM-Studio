import type { Page } from "playwright";
import { session } from "./basis-session";

const header = "ID,Group,Qty,Unit";
const list = ["0012,甲仓,12,kg", "0013,甲仓,8,kg", "0014,乙仓,8,kg", "0015,乙仓,2,kg"];
const claims = [",甲仓,20,kg", ",乙仓,10,kg", ",,30,kg"];
export const sourcePages = [
  [header, list[0], list[1], claims[0]].join("\n"),
  [header, list[2], list[3], claims[1], claims[2]].join("\n"),
];
export const answerSheet = (side: "a" | "b") =>
  [header, list[0], list[1], side === "a" ? list[2] : list[1], list[3], ...claims].join("\n");

export function whole(page: Page) {
  const controls = session(page);
  const { drafts, get, enter, fill, space, value } = controls;
  async function confirmed() {
    await drafts();
    await enter("basis-open");
    await enter("basis-lock");
    await fill("a");
    await fill("b");
    await space("basis-equal");
    await value("basis-review", "answer");
    await enter("basis-commit");
    await get('batch-open="0"').waitFor();
  }
  async function source(beforeFreeze?: () => Promise<void>) {
    await enter('batch-open="0"');
    await enter("batch-start");
    await get("bscope-text=p1").fill(sourcePages[0]);
    await enter("bscope-add");
    await get("bscope-text=p2").fill(sourcePages[1]);
    if (beforeFreeze) await beforeFreeze();
    await space("bscope-complete");
    await space("bscope-consent");
    await enter("bscope-apply");
    await enter("batch-freeze");
  }
  async function answers() {
    for (const k of ["a", "b"] as const) {
      await get("batch-answer=" + k).fill(answerSheet(k));
      const side = get("batch-side=" + k);
      await side.locator("[data-bt-finish]").selectOption("complete");
      await side.locator("[data-bt-linked]").press("Space");
      await side.locator("[data-bt-all]").press("Space");
      await value("batch-timing=" + k, "same");
      await space("batch-linked=" + k);
    }
    await space("batch-equal");
    await enter("batch-compare");
    await get("batch-result").waitFor();
  }
  return { ...controls, confirmed, source, answers };
}
