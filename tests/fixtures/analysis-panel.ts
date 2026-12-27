import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Locator } from "playwright";
import type axeCore from "axe-core";

// Only call this with fixture-backed panels. Never capture the surrounding workspace.
export async function checkAnalysisPanel(panel: Locator, name: string) {
  const page = panel.page();
  await panel.waitFor();
  await panel.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const directory = process.env.ANALYSIS_UI_SCREENSHOTS;
  if (directory) {
    await mkdir(directory, { recursive: true });
    // Keep sticky navigation out of tall panel captures. Restore the real test
    // viewport before measuring overflow or running accessibility checks.
    const viewport = page.viewportSize();
    const fit = Math.ceil((await panel.boundingBox())?.height ?? 0) + 360;
    const expand = viewport && fit > viewport.height && fit < 15000;
    try {
      if (expand) {
        await page.setViewportSize({ ...viewport, height: fit });
        await panel.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
      }
      await panel.screenshot({ path: join(directory, name + ".png"), animations: "disabled" });
    } finally {
      if (expand) await page.setViewportSize(viewport);
    }
  }
  const bounds = await panel.evaluate(node => {
    const rect = node.getBoundingClientRect();
    return {
      panel: node.scrollWidth - node.clientWidth,
      page: document.documentElement.scrollWidth - window.innerWidth,
      clipped: rect.left < -1 || rect.right > window.innerWidth + 1,
    };
  });
  assert.ok(bounds.panel <= 1 && bounds.page <= 1 && !bounds.clipped, name + " " + JSON.stringify(bounds));
  await page.addScriptTag({ path: require.resolve("axe-core/axe.min.js") });
  const violations = await panel.evaluate(async node => {
    const { axe } = window as unknown as { axe: typeof axeCore };
    const results = await axe.run(node, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return results.violations.map(v => [v.id, v.nodes.map(n => n.target)]);
  });
  assert.deepEqual(violations, [], name + " accessibility " + JSON.stringify(violations));
}
