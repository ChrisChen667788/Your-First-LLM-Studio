// Run from the repository root with Playwright Chromium and ffmpeg available.
// node capture-review.mjs http://127.0.0.1:3196 <public-receipt-session-id> output/review.gif
// Use an isolated profile containing the four public receipt questions only.
// Review the output manually before publishing. All interactions are read-only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const { chromium } = createRequire(resolve('package.json'))('playwright');
const [base, session, destination = 'output/review.gif'] = process.argv.slice(2);
const url = new URL(base);
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  && url.protocol === 'http:' && !url.username && !url.password && url.href === url.origin + '/',
  'Use the HTTP origin of your isolated local production build.');
assert.ok(/^[a-f0-9-]{36}$/i.test(session), 'Provide the public test session ID.');
assert.match(destination, /\.gif$/i);
url.pathname = '/benchmarks/upgrade';
url.searchParams.set('id', session);
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined });
const frames = [];
try {
  const page = await browser.newPage({
    viewport: { width: 945, height: 825 }, deviceScaleFactor: 1.25,
    serviceWorkers: 'block', locale: 'zh-CN',
  });
  page.setDefaultTimeout(10000);
  await page.route('**/*', route => route.request().method() === 'GET'
    && new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
  await page.goto(url.href);
  const panel = page.getByRole('region', { name: 'LoRA 质量归因' });
  const disclosure = panel.locator('summary').filter({ hasText: '逐题核对格式' });
  const control = panel.locator('select');
  await panel.waitFor();
  await page.evaluate(() => document.fonts.ready);
  await disclosure.click();
  await control.waitFor();
  const labels = await control.locator('option').allTextContents();
  assert.equal(labels.length, 4);
  const questions = ['订单原支付 86 元，已退款 16 元。计算最终支付金额。',
    '停车收据显示实付 18 元。提取实付金额。',
    '茶饮标价 29 元，收银条显示实付 24 元。提取实付金额。',
    '原收据 128 元，更正后应付 108 元。提取更正后的应付金额。'];
  for (const [i, question] of questions.entries()) assert.ok(labels[i].startsWith(`${i + 1}. ${question} 只输出单字段 JSON`));
  await panel.evaluate(el => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -150); });
  const box = await panel.boundingBox();
  assert.ok(box.y > 108 && box.y + box.height + 5 < 825 && box.width >= 820);
  const clip = { x: box.x - 6, y: box.y - 5, width: box.width + 12, height: box.height + 10 };

  // Hold each real browser state for a legible duration. No custom cursor, overlays or DOM writes.
  async function hold(tenths) {
    const current = await panel.boundingBox();
    assert.ok(current.x === box.x && current.y === box.y && current.height <= box.height);
    const visible = await page.evaluate(area => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      const lines = [];
      while (walker.nextNode()) {
        range.selectNodeContents(walker.currentNode);
        const r = range.getBoundingClientRect();
        if (r.width && r.height && r.bottom > area.y && r.top < area.y + area.height
          && r.right > area.x && r.left < area.x + area.width) lines.push(walker.currentNode.textContent);
      }
      return lines.join(' ');
    }, clip);
    assert.ok(!visible.includes(session) && !/https?:|localhost|127\.0\.0\.1|\/(Users|home|tmp|private|Volumes)\/|api[_ -]?key|bearer |@/i.test(visible),
      'Stop and review the local profile for private data.');
    const png = await page.screenshot({ clip });
    for (let i = 0; i < tenths; i++) frames.push(png);
  }

  await disclosure.click();
  await hold(8);
  await disclosure.focus();
  await disclosure.press('Enter');
  await control.waitFor();
  assert.equal(await control.evaluate(el => el.selectedIndex), 0);
  await hold(11);
  await disclosure.press('Tab');
  assert.ok(await control.evaluate(el => el === document.activeElement));
  await hold(4);
  for (const [index, value, duration] of [[1, 18, 12], [2, 24, 12], [3, 108, 12], [0, 69, 10]]) {
    await control.selectOption({ index });
    await panel.locator('details p').filter({ hasText: questions[index] }).first().waitFor();
    const answers = await panel.locator('pre').allTextContents();
    assert.ok(answers.length === 2 && answers.every(s => s.trim().match(/^\{\s*"amount"\s*:\s*\d+\s*\}$/)
      && JSON.parse(s).amount === value));
    await hold(duration);
  }
  // Select the real mismatch with the browser's native text highlight.
  const mismatch = panel.getByText('amount · 预期 70，实际 69', { exact: true }).last();
  const { x, y, width } = await mismatch.evaluate(p => {
    const r = document.createRange();
    r.selectNodeContents(p);
    const b = r.getBoundingClientRect();
    return { x: b.left, y: b.top + b.height / 2, width: b.width };
  });
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 5; step++) {
    await page.mouse.move(x + width * step / 5, y);
    await hold(1);
  }
  await page.mouse.up();
  assert.ok(await page.evaluate(() => getSelection().toString().includes('预期 70，实际 69')));
  await hold(19);
  await mismatch.click();
  await hold(5);
} finally {
  await browser.close();
}
const encoder = spawn(process.env.FFMPEG_PATH || 'ffmpeg', [
  '-hide_banner', '-loglevel', 'error', '-n', '-f', 'image2pipe', '-framerate', '10', '-i', 'pipe:0',
  '-filter_complex', 'split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
  '-loop', '0', resolve(destination),
], { stdio: ['pipe', 'ignore', 'inherit'] });
const finished = once(encoder, 'close');
for (const png of frames) if (!encoder.stdin.write(png)) await once(encoder.stdin, 'drain');
encoder.stdin.end();
assert.equal((await finished)[0], 0, 'Could not encode GIF. Choose a new output file.');
console.log(`Review loop: ${frames.length / 10}s at 10 fps.`);
