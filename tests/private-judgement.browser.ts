import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { agentTargets } from "@/lib/agent/catalog";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { privatePilotFixture } from "./fixtures/private-judgement";

test("5.24.5 five-language keyboard path from chat selection to a private pilot, count-only download and blinded review", async (t) => {
  const browser = await (
    process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium
  ).launch();
  t.after(() => browser.close());
  const base = new URL(
    "/benchmarks/upgrade",
    process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011",
  );
  const first = agentTargets.find((t) => t.execution === "local")!;
  const targets = [first, { ...first, id: "second-local" }];
  const variants = Object.fromEntries(
    targets.map((t) => [JSON.stringify([t.id, "standard"]), t.id]),
  );
  for (const [locale, width] of [
    ["en", 320],
    ["zh-CN", 1280],
    ["ko", 390],
    ["zh-TW", 900],
    ["ja", 720],
  ] as const) {
    const page = await browser.newPage({
      locale,
      viewport: { width, height: 930 },
      colorScheme: width < 500 ? "dark" : "light",
      reducedMotion: "reduce",
    });
    const unexpected: string[] = [];
    const { session, pilot } = privatePilotFixture();
    page.setDefaultTimeout(20000);
    page.on("pageerror", (e) => unexpected.push(e.message));
    await page.addInitScript(
      (lang) => localStorage.setItem("agent-ui-locale", lang),
      locale,
    );
    await page.route("**/api/**", (route) => {
      const request = route.request(),
        url = new URL(request.url());
      if (
        request.method() !== "GET" ||
        /private-text|delivery update|Include the total/i.test(
          decodeURIComponent(request.url()),
        )
      )
        unexpected.push(request.method());
      return route.fulfill({
        json:
          url.searchParams.get("id") === session.id
            ? { session, pilot, evaluation: null, progress: null }
            : {
                targets,
                variants,
                destinations: variants,
                sessions: [],
                promptSets: [],
                regressions: [],
              },
      });
    });
    await page.goto(base.href);
    await page.waitForFunction(
      (l) => document.documentElement.lang === l,
      locale,
    );
    await page
      .locator('option[value="second-local"]')
      .first()
      .waitFor({ state: "attached" });
    const chat = page.locator("[data-conversation-import]");
    await chat.locator(":scope > summary").press("Enter");
    await chat.locator("[data-conversation-example]").press("Enter");
    await chat.locator("[data-question-batch]").press("Enter");
    await chat.locator("[data-question-consent]").press("Space");
    await chat.locator("[data-question-handoff]").press("Enter");
    const draft = page.locator("[data-import-review]");
    await draft
      .getByRole("button", {
        name: /使用所选任务|Use selected tasks|使用所選任務|선택한 문제 사용|選択した課題を使用/,
      })
      .press("Enter");
    await draft.waitFor({ state: "detached" });
    const panel = page.locator("[data-judgement-setup]");
    await panel.locator(":scope > summary").press("Enter");
    await panel.locator("select").selectOption({ index: 1 });
    const text = panel.locator("textarea");
    await text.fill("private-text");
    const fields = panel.locator("input");
    await fields.first().fill("total");
    await fields.last().fill("TOTAL");
    assert.equal(await fields.first().getAttribute("aria-invalid"), "true");
    await fields.last().fill("tomorrow");
    assert.equal(await fields.first().getAttribute("aria-invalid"), "false");
    await checkAnalysisPanel(panel, "private-pilot-" + locale);
    if (locale === "en") {
      const counts = panel.locator("[data-count-preview]");
      await counts.locator("summary").press("Enter");
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        counts.getByRole("button").press("Enter"),
      ]);
      assert.equal(download.suggestedFilename(), "judgement-changes.json");
      assert.deepEqual(
        JSON.parse(await readFile(await download.path(), "utf8")),
        { added: 1, removed: 0, changed: 0, unchanged: 0 },
      );
      await panel.getByRole("button", { name: /Remove task/ }).press("Enter");
      await panel
        .getByRole("button", { name: /Undo selection/ })
        .press("Enter");
      assert.equal(await text.inputValue(), "private-text");
    }
    await page.goto(base.href + "?id=" + session.id);
    await page.waitForFunction(
      (l) => document.documentElement.lang === l,
      locale,
    );
    const review = page.locator("[data-judgement-review]");
    const trigger = review.locator(":scope > button");
    await trigger.press("Enter");
    const dialog = review.getByRole("dialog");
    await dialog.waitFor();
    assert.doesNotMatch(
      await dialog.innerText(),
      /key-old|key-new|\bold\b|\bnew\b/,
    );
    await dialog.locator("select").first().selectOption("unclear");
    assert.equal(await dialog.locator("select").count(), 4);
    await checkAnalysisPanel(dialog, "private-blind-" + locale);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await trigger.press("Enter");
    assert.equal(
      await dialog.locator("select").first().inputValue(),
      "unclear",
    );
    await page.keyboard.press("Escape");
    assert.deepEqual(unexpected, []);
    await page.close();
  }
});
