import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { session } from "./fixtures/basis-session";
import { openSession } from "./fixtures/triage-session";

// Freeze the expected cause before looking at the UI. No personal data or live inference.
const cases = [
  { cause: "answer", source: "same", when: "updated", retry: 0 },
  { cause: "changed", source: "old", when: "updated", retry: 1 },
  { cause: "missing", source: "missing", when: "updated", retry: 1 },
  { cause: "late", source: "old", when: "old", retry: 1 },
] as const;

test(
  "9.299 · 48 · alternate evidence order on four pre-labelled synthetic cases",
  { timeout: 120000 },
  async (t) => {
    const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
    t.after(() => browser.close());
    const page = await browser.newPage({
      locale: "en",
      viewport: { width: 380, height: 840 },
      reducedMotion: "reduce",
      serviceWorkers: "block",
    });
    page.setDefaultTimeout(7000);
    const errors = await openSession(page, "en");
    const { demo, drafts, get, enter, space, details, fill, send } = session(page);
    await demo();
    await drafts();
    const observations = [];
    for (const reverse of [false, true]) {
      for (const item of reverse ? [...cases].reverse() : cases) {
        await enter("basis-open");
        await enter("basis-lock");
        const area = get("basis-inquiry");
        await details("basis-time");
        await enter("bt-start");
        // One input event per field edit or selection, one activation per command.
        // Test-only, scoped to the two input forms and the comparison checkbox.
        await area.evaluate((node) => {
          node.dataset.actions = "0";
          for (const event of ["input", "click"])
            node.addEventListener(
              event,
              (e) => {
                const el = e.target;
                if (!(el instanceof Element) || !el.closest("[data-basis-side],[data-basis-equal]")) return;
                if (e.type === "click" && !el.closest("button")) return;
                node.dataset.actions = String(Number(node.dataset.actions) + 1);
              },
              true,
            );
        });
        if (reverse) await fill("b");
        await fill("a", item.source, item.when);
        if (!reverse) await fill("b");
        await space("basis-equal");
        await enter("bt-pause");
        const cause = await get("basis-result").getAttribute("data-basis-result");
        const retry = await get("basis-requests").getAttribute("data-basis-requests");
        const actions = Number(await area.getAttribute("data-actions"));
        const elapsed = await get("bt-total").locator("b").innerText();
        const seconds = Number(elapsed.match(/([\d.]+) s/)?.[1]);
        assert.ok(seconds > 0 && actions > 0);
        observations.push({
          order: reverse ? "B-A" : "A-B",
          expected: item.cause,
          cause,
          actions,
          automationSeconds: seconds,
          estimatedRequests: retry,
        });
        await area.getByRole("button", { name: "Back", exact: true }).press("Enter");
        await enter("basis-cancel");
      }
    }
    const unresolved = observations.filter((x) => !x.cause || x.cause === "unknown").length;
    const wrong = observations.filter(
      (x) => x.cause && x.cause !== "unknown" && x.cause !== x.expected,
    ).length;
    t.diagnostic(
      JSON.stringify({
        source: "synthetic browser automation, not human timing",
        wrong,
        unresolved,
        observations,
      }),
    );
    assert.equal(observations.length, 8);
    assert.equal(wrong + unresolved, 0);
    for (const row of observations)
      assert.equal(row.estimatedRequests, String(cases.find((x) => x.cause === row.expected)!.retry));
    assert.deepEqual(send, []);
    assert.deepEqual(errors, []);
  },
);
