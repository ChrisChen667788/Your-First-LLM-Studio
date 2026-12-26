import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";

test("comparison history pages five summaries, retries, isolates project changes and discards stale searches", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en-US", viewport: {width: 390, height: 850} });
  page.setDefaultTimeout(12000);
  const sessions = Array.from({length: 7}, (_, i) => ({
    id: "cccccccc-abcd-4321-aaaa-abcdabcdabc" + i, label: "Trial " + i, createdAt: new Date().toISOString(),
  }));
  let older = 0;
  let slow!: () => void;
  const slowDone = new Promise<void>(resolve => { slow = resolve; });
  const queries: URLSearchParams[] = [];
  const writes: string[] = [];
  await page.route("**/api/**", async route => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (route.request().method() !== "GET") writes.push(pathname);
    if (!pathname.endsWith("/upgrade"))
      return route.fulfill({ json: { sessions: [], targets: [], regressions: [], variants: {}, destinations: {}, promptSets: [] } });
    queries.push(searchParams);
    if (searchParams.get("model") === "local/模型 4B") return route.fulfill({ json: {
      sessions: [{ ...sessions[0], project: "project", lineage: "demo", baseline: "A", candidate: "local/模型 4B",
        state: searchParams.get("state") === "reuse" ? "reuse" : "pending" }], nextCursor: null,
    } });
    if (searchParams.get("cursor")) {
      older++;
      if (older === 1) return route.fulfill({ status: 503, json: { error: "Retry later" } });
      return route.fulfill({ json: { sessions: sessions.slice(5), nextCursor: null } });
    }
    const project = searchParams.get("projectId");
    if (project) {
      if (project === "old") await slowDone;
      return route.fulfill({ json: {
        sessions: project === "empty" ? [] : [{ ...sessions[0], label: "Filtered " + project }], nextCursor: null,
      } });
    }
    return route.fulfill({ json: { sessions: sessions.slice(0, 5), nextCursor: sessions[4].id } });
  });
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  await page.goto(new URL("/benchmarks/upgrade", base).href);
  const summary = page.locator("summary").filter({hasText: /^History$/});
  await summary.click();
  const drawer = summary.locator("..");
  assert.equal(await drawer.getByRole("link").count(), 5);
  await drawer.getByRole("button", {name:"Load older comparisons"}).click();
  await drawer.getByRole("alert").waitFor();
  assert.equal(await drawer.getByRole("link").count(), 5);
  await drawer.getByRole("button", {name: "Retry", exact: true}).click();
  await drawer.getByText("Trial 6").waitFor();
  assert.equal(await drawer.getByRole("link").count(), 7);
  const project = drawer.getByLabel("History project ID");
  const search = drawer.getByRole("button", {name:"Search", exact:true});
  await drawer.getByLabel("Search by task pack").fill("語言 & 42");
  const pending = page.waitForRequest(req => new URL(req.url()).searchParams.get("projectId") === "old");
  await project.fill("old");
  await search.click();
  await pending;
  assert.equal(await drawer.getByRole("link").count(), 0);
  await project.fill("new");
  await search.click();
  await drawer.getByText("Filtered new").waitFor();
  slow();
  assert.equal(queries.at(-1)?.get("q"), "語言 & 42");
  assert.equal(await drawer.getByRole("link").count(), 1);
  await project.fill("empty");
  await search.click();
  await drawer.getByText("No matching comparisons.").waitFor();
  await drawer.getByRole("button", {name:"Clear", exact:true}).click();
  await drawer.getByText("Trial 0").waitFor();
  assert.equal(await drawer.getByRole("link").count(), 5);
  await drawer.getByLabel("Model or series").fill("local/模型 4B");
  const status = drawer.getByLabel("Comparison state");
  await status.selectOption("reuse");
  await search.click();
  const reuse = drawer.getByRole("link", { name: /Compare again/ });
  await reuse.waitFor();
  assert.equal(await reuse.count(), 1);
  const url = new URL(await reuse.getAttribute("href") ?? "", base);
  assert.deepEqual([...url.searchParams], [["id", sessions[0].id], ["reuse", "1"]]);
  assert.equal(queries.at(-1)?.get("state"), "reuse");
  await status.selectOption("pending");
  await search.click();
  await drawer.getByText("A", { exact: true }).waitFor();
  assert.equal(await reuse.count(), 0);
  assert.equal(queries.at(-1)?.get("state"), "pending");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.ok(queries.every(p => p.get("view") === "history" && p.get("limit") === "5" && !p.has("id")));
  assert.deepEqual(queries.map(p => p.get("cursor")).filter(Boolean), [sessions[4].id, sessions[4].id]);
  assert.deepEqual(writes, []);
});

test("a series pick stays scoped on retry and restores the preceding search after a failed edit", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 320, height: 840 } });
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  page.setDefaultTimeout(12000);
  const row = { id: "cccccccc-abcd-4321-aaaa-abcdabcdabc0", label: "Invoice checks", state: "reuse",
    project: "work", lineage: "monthly", baseline: "base", candidate: "trial", createdAt: "2026-01-01T00:00:00.000Z" };
  const older = { ...row, id: "cccccccc-abcd-4321-aaaa-abcdabcdabc1", label: "April receipts" };
  const queries: URLSearchParams[] = [];
  await page.route("**/api/**", route => {
    const { pathname, searchParams: params } = new URL(route.request().url());
    if (!pathname.endsWith("/upgrade")) return route.fulfill({ json: {
      sessions: [], targets: [], regressions: [], variants: {}, destinations: {}, promptSets: [],
    } });
    queries.push(params);
    if (params.get("q") === "offline") return route.fulfill({ status: 503, json: {} });
    if (params.has("cursor")) return route.fulfill({ json: { sessions: [older], nextCursor: null } });
    return route.fulfill({ json: { sessions: [row], nextCursor: params.has("seriesOf") ? row.id : null } });
  });
  await page.goto(base + "/benchmarks/upgrade");
  const summary = page.locator("summary").filter({ hasText: /^History$/ });
  await summary.press("Enter");
  const drawer = summary.locator("..");
  await drawer.getByRole("button", { name: /Series history/ }).press("Enter");
  await drawer.locator("a.up-saved-run:focus").waitFor();
  assert.equal(queries.at(-1)?.get("seriesOf"), row.id);
  assert.ok(!queries.at(-1)?.has("projectId"));
  assert.equal(await drawer.getByLabel("History project ID").isEditable(), false);
  await drawer.getByRole("button", { name: "Load older comparisons" }).press("Enter");
  await drawer.locator("a.up-saved-run:focus").filter({ hasText: "April receipts" }).waitFor();
  assert.equal(queries.at(-1)?.get("seriesOf"), row.id);
  await checkAnalysisPanel(drawer, "series-history");
  await drawer.getByLabel("Search by task pack").fill("offline");
  await drawer.getByRole("button", { name: "Search", exact: true }).press("Enter");
  await drawer.getByRole("button", { name: "Restore previous filters" }).press("Enter");
  await drawer.locator("a.up-saved-run:focus").waitFor();
  assert.equal(await drawer.getByLabel("Search by task pack").inputValue(), "");
  assert.equal(queries.at(-1)?.get("seriesOf"), row.id);
  assert.ok(!queries.at(-1)?.has("cursor"));
  await drawer.getByRole("button", { name: "All series in project" }).press("Enter");
  await drawer.locator("a.up-saved-run:focus").waitFor();
  assert.equal(queries.at(-1)?.get("projectId"), row.project);
  assert.ok(!queries.at(-1)?.has("seriesOf"));
  assert.equal(await drawer.getByLabel("History project ID").isEditable(), true);
});
