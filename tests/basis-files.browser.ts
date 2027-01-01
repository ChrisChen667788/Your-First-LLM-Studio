import assert from "node:assert/strict";
import { test } from "node:test";
import { webkit, chromium } from "playwright";
import { openSession } from "./fixtures/triage-session";
import { session, table, marker } from "./fixtures/basis-session";
test("9.291–295 · offline protocol examples, invalid file replacement, reload and reselect", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "en",
    viewport: { width: 380, height: 850 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(8000);
  const errors = await openSession(page, "en");
  const { demo, drafts, enter, get, value, space, send } = session(page);
  await demo();
  await drafts();
  await enter("basis-open");
  await enter("basis-lock");
  const panel = get("basis-input=a");
  const by = (k: string) => panel.locator("[data-bi-" + k + "]");
  const file = (s: string) =>
    by("file").setInputFiles({
      name: marker + ".json",
      mimeType: "application/json",
      buffer: Buffer.from(s),
    });
  for (const format of ["lmstudio", "ollama", "vllm", "promptfoo"]) {
    await by("engine").selectOption(format);
    const example = await panel.locator("details pre").first().textContent();
    assert.ok(example);
    await file(example);
    await by("choice").waitFor();
    assert.equal(await by("choice").inputValue(), "0", format);
    await file("{malformed-" + marker);
    await panel.getByRole("alert").waitFor();
    assert.equal(await by("choice").count(), 0, format);
    assert.ok(await by("accept").isDisabled(), format);
  }
  await by("engine").selectOption("lmstudio");
  const record = JSON.parse((await panel.locator("details pre").first().textContent())!);
  record.artifact = "example-model";
  record.request_id = marker;
  await file(JSON.stringify(record));
  await by("choice").waitFor();
  await by("delivered").press("Space");
  await by("verified").press("Space");
  await by("accept").press("Enter");
  await value("basis-when=a", "updated");
  await value("basis-reply=a", "expected");
  const csv = (s: string) =>
    get("bs-file=a").setInputFiles({ name: "same.csv", mimeType: "text/csv", buffer: Buffer.from(s) });
  await csv(table());
  await get("bs-output=a").waitFor();
  await space("bs-scope=a");
  await enter("bs-apply=a");
  await enter("bs-edit=a");
  await csv(table("21"));
  await page.locator('[data-bs-output="a"][data-state="ambiguous"]').waitFor();
  assert.equal(await get("bs-scope=a").isChecked(), false);
  assert.ok(await get("bs-apply=a").isDisabled());
  await enter("bs-clear=a");
  assert.equal(await get("bs-text=a").inputValue(), "");
  await enter("basis-cancel");
  assert.deepEqual([...send, ...errors], []);
});
