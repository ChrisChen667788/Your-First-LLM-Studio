import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { agentTargets } from "@/lib/agent/catalog";

test("a lost freeze receipt only retries on request with the same ID, even when tab storage or its cleanup fails", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  for (const denied of ["storage", "cleanup"] as const) {
    const page = await browser.newPage({ locale: "zh-CN" });
    await page.addInitScript((kind) => {
      if (kind === "storage") {
        Object.defineProperty(window, "sessionStorage", {
          get() {
            throw new DOMException("Blocked", "SecurityError");
          },
        });
      } else {
        const original = Storage.prototype.removeItem;
        Storage.prototype.removeItem = function (k) {
          if (k.startsWith("upgrade.pending.")) throw new DOMException("Blocked", "SecurityError");
          return original.call(this, k);
        };
      }
    }, denied);
    const target = agentTargets.find((r) => r.execution === "local")!;
    const targets = [target, { ...target, id: "next" }];
    const variants = Object.fromEntries(targets.map((m) => [JSON.stringify([m.id, "standard"]), m.id]));
    const posted: { action: string; id: string; digest: string }[] = [];
    await page.route("**/api/**", async (route) => {
      const req = route.request();
      if (req.method() === "POST") {
        const { action, id, plan } = req.postDataJSON();
        posted.push({ action, id, digest: plan?.manifestDigest });
        if (posted.length === 1) return route.fulfill({ status: 503, json: { error: "Receipt unavailable" } });
        const digest = posted.length === 2 ? "wrong" : plan.manifestDigest;
        return route.fulfill({ json: { session: { id, plan: { manifestDigest: digest } } } });
      }
      if (new URL(req.url()).searchParams.has("id"))
        return route.fulfill({ status: 404, json: { error: "Fixture complete" } });
      return route.fulfill({
        json: { ok: true, targets, variants, destinations: variants, regressions: [], sessions: [], promptSets: [] },
      });
    });
    await page.goto(
      new URL("/benchmarks/upgrade", process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011").href,
    );
    const choose = page.locator("[data-model-choice]");
    await choose.first().selectOption(target.id);
    await choose.nth(1).selectOption("next");
    await page.locator("#approve-dispatch").check();
    const save = page.getByRole("button", { name: "保存评测方案" });
    await save.click();
    await page.getByText("Receipt unavailable").waitFor();
    assert.equal(posted.length, 1);
    await save.click();
    await page.getByText(/保存回执与当前方案不符/).waitFor();
    assert.equal(posted.length, 2);
    await save.click();
    await page.waitForURL((url) => url.searchParams.get("id") === posted[0].id);
    assert.equal(posted[0].action, "freeze");
    assert.deepEqual(posted, [posted[0], posted[0], posted[0]]);
    await page.close();
  }
});
