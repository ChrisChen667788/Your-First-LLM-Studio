import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { parseCatalog, diffCatalog, shareCatalogDiff } from "../features/models/catalog-diff";

test("catalog snapshots are transient, private, searchable after reveal and export only full counts", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const marker = "fixture-private-directory";
  const example = (after: boolean) => ({
    models: Array.from({ length: 9 }, (_, i) => ({
      name: "/home/" + marker + "/模型-" + i,
      digest: (after && i === 8 ? "a" : String(i)).repeat(64),
      size: after && i === 8 ? 300 : 200,
    })),
  });
  const a = parseCatalog(JSON.stringify(example(false))),
    b = parseCatalog(JSON.stringify(example(true)));
  assert.ok(a.ok && b.ok);
  const minimal = shareCatalogDiff(diffCatalog(a.catalog, b.catalog));
  for (const [locale, width] of [
    ["zh-CN", 1320],
    ["en", 1024],
    ["ko", 740],
    ["ja", 390],
    ["zh-TW", 320],
  ] as const) {
    const page = await browser.newPage({
      locale,
      reducedMotion: "reduce",
      viewport: { width, height: 1620 },
      colorScheme: width < 500 ? "dark" : "light",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("request", (r) => {
      if ((r.postData() || "").includes(marker) || r.url().includes(marker)) errors.push("private name in request");
    });
    await page.goto((process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011") + "/models#model-library");
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    const pane = page.locator("[data-catalog-view]");
    const toggle = pane.locator(":scope > summary");
    await toggle.press("Enter");
    const button = (key: string) => pane.locator("[data-" + key + "]");
    const load = (side: string, data: unknown) =>
      pane.locator('[data-catalog-input="' + side + '"]').setInputFiles({
        name: "private-file.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(data)),
      });
    const matches = (count: number) => pane.locator('[data-matched="' + count + '"]').waitFor();
    await button("catalog-example").press("Enter");
    await matches(6);
    assert.equal(await button("export-catalog").count(), 0);
    await load("before", example(false));
    await button("example").waitFor({ state: "detached" });
    assert.equal(await button("catalog-item").count(), 0);
    await load("after", example(true));
    await matches(9);
    assert.equal(await button("catalog-item").count(), 6);
    assert.equal(await button("catalog-item").first().getAttribute("data-catalog-item"), "changed");
    assert.ok(!(await pane.innerHTML()).includes(marker));
    await button("next-page").press("Enter");
    await button("previous-page").press("Enter");
    await button("priority").press("Enter");
    await matches(1);
    await checkAnalysisPanel(pane, "catalog-view-" + locale);
    await button("catalog-filter").selectOption("same");
    await matches(8);
    await button("reveal-catalog").press("Space");
    const query = button("catalog-search");
    await query.fill("模型-6");
    await matches(1);
    assert.ok((await pane.innerText()).includes(marker));
    await button("catalog-share").locator("summary").press("Enter");
    assert.deepEqual(JSON.parse(await pane.locator("pre").innerText()), minimal);
    const [download] = await Promise.all([page.waitForEvent("download"), button("export-catalog").press("Enter")]);
    assert.deepEqual(JSON.parse(await readFile(await download.path(), "utf8")), minimal);
    if (await button("reveal-catalog").isChecked()) await button("reveal-catalog").press("Space");
    await query.waitFor({ state: "detached" });
    assert.ok(!(await pane.innerHTML()).includes(marker));
    if (locale === "zh-CN") {
      await button("reveal-catalog").press("Space");
      await query.fill("none");
      await matches(0);
      await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      await query.waitFor({ state: "detached" });
      await matches(8);
      assert.ok(!(await pane.innerHTML()).includes(marker));
      await load("after", { unsuitable: [] });
      await pane.getByRole("alert").waitFor();
      await matches(8);
      await load("after", { data: [] });
      await button("catalog-item").first().waitFor({ state: "detached" });
      await pane.getByRole("alert").waitFor();
      await button("catalog-undo").press("Enter");
      await matches(9);
      assert.ok(!(await pane.innerHTML()).includes(marker));
      await page.evaluate(() => {
        const original = FileReader.prototype.readAsArrayBuffer;
        FileReader.prototype.readAsArrayBuffer = function (blob) {
          FileReader.prototype.readAsArrayBuffer = original;
          window.addEventListener(
            "resume-fixture-read",
            () => {
              this.addEventListener("loadend", () => (document.body.dataset.fixtureRead = "done"));
              original.call(this, blob);
            },
            { once: true },
          );
        };
      });
      await load("after", { data: [] });
      await button("cancel-catalog").press("Enter");
      await page.evaluate(() => window.dispatchEvent(new Event("resume-fixture-read")));
      await page.waitForFunction(() => document.body.dataset.fixtureRead === "done");
      await matches(9);
      assert.equal(await pane.getByRole("alert").count(), 0);
    }
    await toggle.press("Enter");
    await button("catalog-example").waitFor({ state: "detached" });
    await toggle.press("Enter");
    await button("catalog-example").waitFor();
    assert.ok(await button("catalog-undo").isDisabled());
    assert.equal(await button("catalog-item").count(), 0);
    // 4.16.3 Compare native selection, service declarations and execution evidence separately.
    const [scope, declared, selected, runtime, unknown] = {
      "zh-CN": ["加载记录", "目录量化", "选中变体", "本次推理量化", "未经核实"],
      "zh-TW": ["載入記錄", "目錄量化", "已選變體", "本次推論量化", "未經核實"],
      en: ["load record", "Catalog quantization", "Selected variant", "Runtime quantization", "Unverified"],
      ko: ["로드 기록", "목록의 양자화", "선택한 변형", "추론 시 양자화", "미확인"],
      ja: ["読み込み記録", "一覧の量子化", "選択中のバリアント", "推論時の量子化", "未確認"],
    }[locale];
    const catalog = {models: [{
      key: "demo", variants:["tiny-a", "tiny-b"], selected_variant:"tiny-b",
      quantization: {name:"Q4_K_M"}, loaded_instances:[{config:{context_length:1024}}]
    }]};
    await load("before", catalog);
    await pane.locator('[data-count="before"]').waitFor();
    await load("after", catalog);
    await matches(1);
    assert.ok((await button("catalog-scope").innerText()).includes(scope));
    await button("reveal-catalog").press("Space");
    const values = button("catalog-item").locator("details");
    await values.locator("summary").press("Enter");
    const fields = values.locator("dl");
    for (const [name, value] of [[declared, "Q4_K_M"], [selected, "tiny-b"], [runtime, unknown]]) {
      const row = fields.getByText(name, {exact:true});
      await row.waitFor();
      assert.deepEqual(await row.evaluate(el => [
        el.nextElementSibling?.querySelector("bdi")?.textContent,
        el.nextElementSibling?.nextElementSibling?.querySelector("bdi")?.textContent
      ]), [value, value]);
    }
    await load("after", { data: [{id:"model",object:"model",owned_by:marker}] });
    const source = pane.locator('[data-count="after"]');
    await source.filter({hasText:"/v1/models"}).waitFor();
    assert.doesNotMatch(await source.innerText(), /openai|owned_by|fixture-private-directory/i);
    assert.deepEqual(errors, []);
    await page.close();
  }
});
