import type { Page } from "playwright";
import { openSession } from "./triage-session";
import { whole } from "./whole-delivery";

export async function openLocator(page: Page, locale: string, ready = true) {
  const errors = await openSession(page, locale);
  const w = whole(page);
  if (locale !== "zh-CN") {
    await w.enter("lc-launch");
    await w.enter("lc-practice");
  } else {
    await w.demo();
    await w.confirmed();
    await w.source();
    await w.answers();
    await w.enter("mv-open");
    await w.space("mv-authorize");
    await w.enter("st-open");
    await w.enter("st-demo");
    await w.get("st-report").waitFor();
    await w.details("sj-open");
    await w.enter("sj-freeze");
    await w.get("sj-open").locator("h4:focus").waitFor();
    await w.enter("fd-open=b");
    await w.enter("fd-demo");
    await w.get("fd-state=fail").waitFor();
    await w.enter("lc-open=row");
  }
  await page.locator("[data-lc-title]:focus").waitFor();
  await w.space("lc-confirm");
  if (ready) {
    await w.enter("lc-demo");
    await w.space("lc-same");
    await w.enter('lc-accept="0"');
    await w.details("lc-proof");
    await w.value("lc-source", "F7");
    for (const k of ["object", "source", "rules", "use", "explanation", "row"])
      await w.space("lc-check=" + k);
    await w.value("lc-action", "none");
    await w.details("lc-proof");
    await w.get("lc-trial").waitFor();
  }
  return { w, errors };
}
