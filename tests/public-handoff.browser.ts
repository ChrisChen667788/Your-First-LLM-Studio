import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { publicShards } from "@/features/benchmark/public-catalog";

const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
const shards = ["mmmlu-ar", "mmmlu-ja"].map((id) => publicShards.find((s) => s.id === id)!);
const recipe = {
  format: "first-llm-studio/public-selection/1",
  protocol: "choice-v1",
  fingerprint: "d".repeat(64),
  files: shards.map(({ id, sha256 }) => ({ id, sha256 })),
  items: [
    [0, "mmmlu.marketing.158"],
    [1, "mmmlu.marketing.158"],
  ],
};
const upload = (value: object) => ({
  name: "shared.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(value)),
});
test("restore detects revision substitution, requests only missing Japanese after consent, and reads back a lost result", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(8000);
  const received: string[] = [],
    installed = [shards[0].id];
  let id = "", attempts = 0;
  const host = "https://" + ("hub-".repeat(13) + "a.").repeat(4) + "example.org";
  await page.route("**/api/**", async (route) => {
    const r = route.request();
    if (r.method() === "GET")
      return route.fulfill({
        json: {
          installed,
          partial: {},
          damaged: [],
          busy: [],
          targets: [],
          sessions: [],
          promptSets: [],
          seen: [],
          regressions: [],
        },
      });
    const body = r.postDataJSON();
    received.push(body.action);
    assert.ok(r.url().endsWith("/public-packs"));
    const file = shards[1];
    if (body.action === "review") {
      id = randomUUID();
      assert.equal(body.id, file.id);
      assert.equal(body.operation, "install");
      return route.fulfill({
        json: {
          id,
          shard: file.id,
          sha256: file.sha256,
          revision: file.revision,
          sources: [host],
          dest: "/cache/نسخة",
          action: "install",
          freeBytes: 1e8,
          expires: Date.now() + 300000,
        },
      });
    }
    if (body.action === "status") {
      assert.equal(body.id, id);
      // An unrelated completed receipt must not resolve the lost response.
      return route.fulfill({ json: { id: attempts === 1 ? randomUUID() : id, state: "completed" } });
    }
    assert.equal(body.action, "install");
    assert.equal(body.id, file.id);
    assert.equal(r.headers()["x-studio-operation"], id);
    if (++attempts === 2) installed.push(file.id);
    await route.abort("connectionreset");
  });
  await page.goto(base + "/benchmarks/upgrade");
  await page.getByText(/Find public tests/).click();
  await page.getByText("Restore public question IDs").click();
  const picker = page.locator("[data-public-picker] input[accept='.json']"),
    recovery = page.locator("[data-public-recovery]");
  await picker.setInputFiles(
    upload({ ...recipe, files: [{ ...recipe.files[0], sha256: "f".repeat(64) }, recipe.files[1]] }),
  );
  await recovery.getByText(/Revision mismatch/).waitFor();
  assert.equal(await recovery.getByText("Download just this file").count(), 0);
  await picker.setInputFiles(upload(recipe));
  await recovery.getByText(/Verified locally/).waitFor();
  const btn = recovery.getByRole("button", { name: "Download just this file" });
  assert.equal(await btn.count(), 1);
  assert.deepEqual(received, []);
  await btn.click();
  const destination = recovery.getByText(host, { exact: true });
  await destination.waitFor();
  assert.ok(
    await destination.evaluate(
      (el) => el.getAttribute("dir") === "ltr" && document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await recovery.getByText("Cancel", { exact: true }).click();
  assert.deepEqual(received, ["review"]);
  await btn.click();
  await recovery.getByText("Confirm download", { exact: true }).click();
  await page.getByText(/Unknown outcome\. Check the operation/).waitFor();
  assert.deepEqual(received, ["review", "review", "install", "status"]);
  assert.equal(await page.getByText("Verify and select locally").count(), 0);
  const previous = id;
  await btn.click();
  await recovery.getByText("Confirm download", { exact: true }).click();
  assert.notEqual(previous, id);
  await page.getByText(/Selecting resets/).waitFor();
  assert.equal(await recovery.getByText(/Verified locally/).count(), 2);
  assert.equal(await btn.count(), 0);
  assert.deepEqual(received, ["review", "review", "install", "status", "review", "install", "status"]);
  await page.getByText("Verify and select locally").waitFor();
});
test("an archive file is never submitted on selection or cancellation", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await browser.newPage({ locale: "zh-CN", viewport: { width: 390, height: 844 } });
  p.setDefaultTimeout(8000);
  const posts: string[] = [];
  await p.route("**/api/**", async (r) => {
    if (r.request().method() === "POST") posts.push(r.request().url());
    await r.fulfill({ json: { archives: [], labels: {} } });
  });
  await p.goto(base + "/benchmarks/upgrade/portable");
  await p
    .getByLabel("导入本地 JSON")
    .setInputFiles(
      upload({
        format: "local-llm-lab/upgrade",
        version: 1,
        sha256: "c".repeat(64),
        kind: "private",
        data: { prompt: "sensitive" },
      }),
    );
  await p.getByText(/私有包可能含原题/).waitFor();
  assert.ok((await p.locator("[data-archive-confirm] bdi").textContent())?.includes(new URL(base).host));
  await p.getByText("取消", { exact: true }).click();
  assert.deepEqual(posts, []);
  assert.equal(await p.locator("[data-archive-confirm]").count(), 0);
});
