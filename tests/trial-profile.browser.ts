import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { check, options } from "../scripts/local-device-check.mjs";
import { choiceLifetime, ticketLifetime } from "../features/benchmark/trial-profile";

test("Choose a local model before generation, cancel, reject stale selections and check results in five locales", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3481";
  const label = "test-lab/receipt-model:0.8b";
  const cfg = options([
    "--model",
    label,
    "--local-execution",
    "--verify-artifact",
    "--workload",
    "mixed",
    "--levels",
    "1",
    "--requests",
    "4",
    "--windows",
    "1",
    "--pressure-limit",
    "warning",
    "--timeout-ms",
    "60000",
    "--max-seconds",
    "100",
  ]);
  assert.ok(cfg);
  // An interrupted test can truthfully return a receipt without any inference.
  const stopped = await check({ ...cfg, requireLocalGuard: true }, AbortSignal.abort(), () => ({
    level: "normal",
    sensor: "darwin-vm",
  }));
  for (const [locale, width] of [
    ["zh-CN", 1280],
    ["en", 320],
    ["ko", 688],
    ["ja", 1040],
    ["zh-TW", 460],
  ] as const) {
    const page = await browser.newPage({
      locale,
      viewport: { width, height: 1300 },
      colorScheme: width > 700 ? "light" : "dark",
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(20000);
    let starts = 0,
      shown = 0,
      revoked = 0,
      scenario = "pressure";
    const errors: string[] = [];
    let resume!: () => void;
    const pending = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const listing = Promise.withResolvers<void>();
    const choice = randomUUID();
    let ticket = randomUUID();
    let taskLanguage = "zh";
    const stoppedTickets = new Set<string>();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/api/benchmarks/device-check", async (route) => {
      const req = route.request(),
        h = req.headers(),
        action = h["x-device-action"];
      if (
        req.method() !== "POST" ||
        req.postData() ||
        JSON.stringify(h).includes(label) ||
        h["x-device-protocol"] !== "2"
      )
        errors.push("private configuration sent");
      if (action === "available") return route.fulfill({ json: { enabled: true, protocol: 2 } });
      if (action === "catalog") {
        shown++;
        if (scenario === "listing") await listing.promise;
        return route.fulfill({
          json: {
            options: [{ id: choice, label, bytes: 1386519426, quantization: "Q8_0" }],
            excluded: 2,
            ttlMs: choiceLifetime,
          },
        }).catch(() => {});
      }
      if (action === "prepare") {
        if (h["x-device-choice"] !== choice || h["x-device-language"] !== taskLanguage || h["x-device-profile"] !== "extended")
          errors.push("wrong recipe");
        ticket = randomUUID();
        return route.fulfill({ json: { ticket, ttlMs: ticketLifetime, version: "0.30.1" } });
      }
      if (action === "stop") {
        stoppedTickets.add(h["x-device-ticket"]);
        revoked++;
        return route.fulfill({ json: { requested: true } });
      }
      if (action === "start" && h["x-device-confirm"] === "local-ollama" && h["x-device-ticket"] === ticket) {
        starts++;
        if (scenario === "delay") await pending;
        else if (scenario === "wrong")
          return route.fulfill({ json: { ...stopped.summary, modelHash: "f".repeat(64) } });
        else if (scenario === "pressure") return route.fulfill({ status: 412, json: { reason: "pressure" } });
        return route.fulfill({ json: stopped.summary }).catch(() => {});
      }
      errors.push("unexpected request");
      return route.abort();
    });
    await page.goto(base + "/benchmarks/device-check");
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    const section = page.locator("[data-local-trial]");
    const by = (key: string) => section.locator("[data-trial-" + key + "]");
    const enter = (key: string) => by(key).press("Enter");
    const verify = async () => {
      await enter("list");
      await by("model").selectOption(choice);
      await by("profile").selectOption("extended");
      await enter("prepare");
      await by("start").waitFor();
      assert.ok(await by("start").isDisabled());
      await section.getByRole("checkbox").press("Space");
      assert.ok(await by("start").isEnabled());
    };
    await section.waitFor();
    assert.equal(shown, 0);
    if (locale === "en") {
      scenario = "listing";
      const catalog = page.waitForRequest(req => req.headers()["x-device-action"] === "catalog");
      await enter("list");
      await catalog;
      await enter("stop");
      await section.locator('[data-trial-status="cancelled"]').waitFor();
      listing.resolve();
      assert.match(await by("status").innerText(), /No inference started/);
      assert.equal(await by("model").count(), 0);
      assert.equal(revoked, 0);
      scenario = "pressure";
    }
    await verify();
    assert.equal(starts, 0);
    await checkAnalysisPanel(section, "trial-profile-" + locale);
    // 5.3.2 A task-language change must stop the actual lease, even after consent.
    const initialTicket = ticket;
    for (const [index, language] of ["en", "ja", "zh"].entries()) {
      const previous = ticket;
      const revokedRequest = page.waitForRequest(req =>
        req.headers()["x-device-action"] === "stop" && req.headers()["x-device-ticket"] === previous);
      taskLanguage = language;
      await page.locator('input[name="workload-language"]').nth((index + 1) % 3).check();
      await revokedRequest;
      await section.waitFor();
      assert.equal(await by("start").count(), 0);
      assert.equal(await section.getByRole("checkbox").count(), 0);
      assert.equal(await page.locator("html").getAttribute("lang"), locale);
      await verify();
      assert.ok(stoppedTickets.has(previous));
      assert.notEqual(ticket, previous);
      assert.equal(starts, 0);
    }
    assert.notEqual(ticket, initialTicket);
    await enter("list");
    await by("model").waitFor();
    assert.equal(await by("start").count(), 0);
    assert.equal(await by("model").inputValue(), "");
    await verify();
    await enter("start");
    await section.locator('[data-trial-status="pressure"]').waitFor();
    assert.equal(starts, 1);
    assert.ok(revoked > 0);
    scenario = "delay";
    await verify();
    const sent = page.waitForRequest(req => req.headers()["x-device-action"] === "start");
    await enter("start");
    await sent;
    const before = revoked;
    const ack = page.waitForResponse(res => res.request().headers()["x-device-action"] === "stop");
    await enter("stop");
    await ack;
    await section.locator('[data-trial-status="stopping"]').waitFor();
    assert.ok(stoppedTickets.has(ticket));
    assert.equal(revoked, before + 1);
    assert.ok(await by("list").isDisabled());
    assert.ok(await by("stop").isDisabled());
    assert.ok(await page.locator(".device-import.primary input").isDisabled());
    assert.equal(await by("view").count(), 0);
    resume();
    await section.locator('[data-trial-status="uncertain"]').waitFor();
    await by("view").waitFor();
    assert.match(await by("tail").innerText(), /0\D+0/);
    await page.waitForFunction(() => document.activeElement?.hasAttribute("data-trial-view"));
    assert.equal(await page.locator(".device-result").count(), 0);
    assert.ok(await page.locator(".device-import.primary input").isEnabled());
    assert.equal(starts, 2);
    assert.equal(revoked, before + 1);
    await checkAnalysisPanel(section, "trial-return-" + locale);
    if (locale === "en") {
      await enter("view");
      await page.locator(".device-result").waitFor();
      assert.equal(starts, 2);
    }
    if (locale === "zh-CN") {
      scenario = "wrong";
      await verify();
      assert.equal(await by("view").count(), 0);
      await enter("start");
      await section.locator('[data-trial-status="invalid"]').waitFor();
      scenario = "done";
      await verify();
      await enter("start");
      await page.locator(".device-result").waitFor();
      assert.equal(await section.count(), 0);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test("5.4.2 local preflight timeout, stale selection and post-start uncertainty have separate recovery paths", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3481";
  const page = await browser.newPage({ locale: "en", viewport: { width: 320, height: 1024 }, reducedMotion: "reduce" });
  page.setDefaultTimeout(15000);
  // Accelerate the existing client deadline. Model a transport that ignores abort
  // during generation so the UI cannot rely on fetch rejecting to release the lock.
  await page.addInitScript(() => {
    localStorage.setItem("agent-ui-locale", "en");
    const network = window.fetch.bind(window);
    window.fetch = (input, init) =>
      network(input, new Headers(init?.headers).get("x-device-action") === "start" ? { ...init, signal: null } : init);
    const real = AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout = (ms) => {
      if (ms !== 63000) return real(ms);
      const clock = new AbortController();
      window.addEventListener("expire-trial", () => clock.abort(new DOMException("Test clock", "TimeoutError")), {
        once: true,
      });
      return clock.signal;
    };
  });
  let release!: () => void;
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  const late = Promise.withResolvers<void>();
  let starts = 0;
  let reads = 0;
  await page.route("**/api/benchmarks/device-check", async (route) => {
    const action = route.request().headers()["x-device-action"];
    if (action === "available") return route.fulfill({ json: { enabled: true, protocol: 2 } });
    if (action === "catalog") {
      if (++reads === 1) return route.fulfill({ status: 504, json: { reason: "timeout" } });
      return route.fulfill({
        json: {
          options: [{ id: randomUUID(), label: "receipt:tiny", bytes: 100000, quantization: "Q4_0" }],
          excluded: 0,
          ttlMs: choiceLifetime,
        },
      });
    }
    if (action === "prepare") {
      if (reads === 2) return route.fulfill({ status: 409, json: { reason: "expired" } });
      return route.fulfill({ json: { ticket: randomUUID(), version: "0.30.1", ttlMs: ticketLifetime } });
    }
    if (action === "start") {
      starts++;
      await (starts === 1 ? delayed : late.promise);
      return route.fulfill({ status: 412, json: { reason: "pressure" } }).catch(() => {});
    }
    if (action === "stop") return route.fulfill({ json: { requested: true } });
    return route.abort();
  });
  await page.goto(base + "/benchmarks/device-check");
  const panel = page.locator("[data-local-trial]");
  const enter = (key: string) => panel.locator("[data-trial-" + key + "]").press("Enter");
  const status = (kind: string) => panel.locator('[data-trial-status="' + kind + '"]');
  await enter("list");
  await status("check-timeout").waitFor();
  assert.match(await status("check-timeout").innerText(), /No inference started/);
  for (const phase of ["expired", "ready"]) {
    await enter("list");
    await panel.locator("[data-trial-model]").selectOption({ index: 1 });
    await panel.locator("[data-trial-profile]").selectOption("short");
    await enter("prepare");
    if (phase === "expired") await status("expired").waitFor();
  }
  assert.equal(starts, 0);
  await panel.getByRole("checkbox").press("Space");
  const sending = page.waitForRequest((req) => req.headers()["x-device-action"] === "start");
  await enter("start");
  await sending;
  await page.evaluate(() => {
    window.dispatchEvent(new Event("expire-trial"));
  });
  try {
    await status("run-timeout").waitFor();
  } finally {
    release();
  }
  assert.match(await status("run-timeout").innerText(), /may still be running/);
  await checkAnalysisPanel(panel, "trial-timeout-en");
  assert.equal(starts, 1);
  assert.equal(await panel.locator("[data-trial-start]").count(), 0);
  assert.equal(await page.locator(".device-result").count(), 0);

  // A stop acknowledgement cannot extend the wait indefinitely. A delayed
  // result must not undo the next selection or start a second generation.
  await enter("list");
  await panel.locator("[data-trial-model]").selectOption({ index: 1 });
  await enter("prepare");
  await panel.getByRole("checkbox").press("Space");
  const sent = page.waitForRequest(req => req.headers()["x-device-action"] === "start");
  await enter("start");
  await sent;
  await enter("stop");
  await status("stopping").waitFor();
  assert.match(await status("stopping").innerText(), /up to 5 s/);
  try {
    await status("uncertain").waitFor({ timeout: 9000 });
    assert.equal(await panel.locator("[data-trial-view]").count(), 0);
    await enter("list");
  } finally {
    late.resolve();
  }
  await panel.locator("[data-trial-model]").selectOption({ index: 1 });
  await enter("prepare");
  await panel.locator("[data-trial-start]").waitFor();
  assert.ok(await panel.locator("[data-trial-start]").isDisabled());
  assert.equal(await status("pressure").count(), 0);
  assert.equal(starts, 2);
});
