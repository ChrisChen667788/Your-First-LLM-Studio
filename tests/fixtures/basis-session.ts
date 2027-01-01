import assert from "node:assert/strict";
import type { Page } from "playwright";
export const table = (value = "12", key = "0012") =>
  "ID,Qty,Unit,Due\n" + key + "," + value + ",kg,2026-01-01";
export const marker = "LOCAL_ONLY_2099";
export function session(page: Page) {
  const get = (key: string) => page.locator("[data-" + key + "]:visible");
  const enter = (key: string) => get(key).press("Enter");
  const space = (key: string) => get(key).press("Space");
  const details = (key: string) => get(key).locator(":scope > summary").press("Enter");
  const value = (key: string, v: string) => get(key).selectOption(v);
  const send: string[] = [];
  page.on("request", (r) => {
    if ([r.url(), r.postData() ?? "", ...Object.values(r.headers())].some((x) => x.includes(marker)))
      send.push(r.method());
  });
  async function demo() {
    for (const key of [
      "cross-open=direct",
      "cross-demo",
      "cross-lock",
      "cross-compare",
      "cross-follow",
      "use-open=example",
      'use-page="0"',
    ])
      await enter(key);
    await get("review-open").first().press("Enter");
  }
  async function drafts() {
    for (const [k, v] of [
      ["draft", "21"],
      ["sent", "12"],
    ]) {
      await enter("rv-add");
      await value("rv-order", "known");
      await value("rv-kind", k);
      await get("rv-text").fill(table(v));
      await enter("rv-confirm");
      if (k === "draft") await value('rv-reason="0"', "fact");
      else {
        await value("revision-key", "0");
        await enter("revision-map");
        await value('rv-reason="1"', "fact");
        await get('rv-issue="1"').selectOption({ index: 1 });
        await enter("rv-carry");
      }
    }
    assert.equal(await get("rv-counts").innerText(), "1 / 1 / 0");
  }
  async function fill(k: "a" | "b", style = "same", timing = "updated") {
    const part = get("basis-input=" + k);
    const field = (attr: string) => part.locator("[data-bi-" + attr + "]");
    const src = style === "old" ? table("21") : table();
    await value("basis-when=" + k, timing);
    for (const [name, text] of Object.entries({
      source: style === "missing" ? table("12", "0013") : src,
      answer: "0012 · " + (k === "a" ? "21" : "12") + " kg",
      request: marker + "-" + k,
      artifact: "build-" + k,
      budget: "128",
      settings: "temp=0",
    }))
      await field(name).fill(text);
    await field("delivered").press("Space");
    await field("verified").press("Space");
    await field("accept").press("Enter");
    await value("basis-reply=" + k, k === "a" ? "previous" : "expected");
    await get("bs-text=" + k).fill(src);
    await space("bs-scope=" + k);
    await enter("bs-apply=" + k);
  }
  return { get, enter, details, space, value, demo, drafts, fill, send };
}
