// Run from the repository root with Playwright Chromium and ffmpeg installed.
// node capture-review.mjs http://127.0.0.1:3196 <daily-test-session-id> output/daily-review.gif
// Use a separate local production build with only the published task pack.
// This script checks two recorded examples. Inspect the GIF manually before sharing.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const { chromium } = createRequire(resolve('package.json'))('playwright');
const [base, session, destination = 'output/daily-review.gif'] = process.argv.slice(2);
const url = new URL(base);
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  && url.protocol === 'http:' && url.href === url.origin + '/',
  'Use the HTTP origin of an isolated local production build.');
assert.ok(/^[a-f0-9-]{36}$/i.test(session), 'Provide the ID of the public test session.');
assert.match(destination, /\.gif$/i);
url.pathname = '/benchmarks/upgrade';
url.searchParams.set('id', session);

const examples = [
  {
    name: '代码调试',
    question: '帮我修这段 Python 代码。要求空列表返回 0，其他情况照常算平均值。只给修好后的函数，不要解释。\n\ndef mean(xs):\n    return sum(xs) / len(xs) /no_think',
    answers: ['def mean(xs):\n    return sum(xs) / len(xs)', 'def mean(xs):\n    if not xs:\n        return 0\n    return sum(xs) / len(xs)'],
  },
  {
    name: '群聊改期',
    question: '群聊里连续收到几条消息。小林：周三下午三点开周会。小周：我周三有事，改到周四上午十点吧？小林：可以。小周：对了，周五下午两点是客户演示，别记混了。我只想在日历上记周会。周会最终定在什么时候？只回复星期和时间。 /no_think',
    answers: ['周三上午十点', '周三下午三点'],
  },
];
const ffmpeg = process.env.FFMPEG_PATH || 'ffmpeg';
const frames = [];
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined });
try {
  const page = await browser.newPage({
    viewport: { width: 904, height: 950 }, deviceScaleFactor: 1.25,
    serviceWorkers: 'block', locale: 'zh-CN',
  });
  page.setDefaultTimeout(10000);
  // Never vote, change a report, or call a provider.
  await page.route('**/*', route => route.request().method() === 'GET'
    && new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
  await page.goto(url.href);
  const panel = page.getByRole('heading', { name: '匿名比较原答' }).locator('..');
  const control = panel.locator('select');
  await control.waitFor();
  await page.evaluate(() => document.fonts.ready);
  const options = await control.locator('option').allTextContents();
  const pair = panel.locator('section');
  const prompt = pair.locator(':scope > p').nth(1);
  const answers = pair.locator(':scope > div').first().locator('p');

  async function select(example) {
    const index = options.findIndex(text => text.includes(example.question.slice(0, 32)));
    assert.ok(index >= 0, 'The public example was not found.');
    await control.selectOption({ index });
    await pair.getByText(example.name + ' · 第 1 轮', { exact: true }).waitFor();
    assert.ok(await prompt.textContent() === example.question);
    const actual = (await answers.allTextContents()).map(s => s.replace(/ +\n/g, '\n').trim());
    // Blind answers can be on either side. Keep the original ordering.
    assert.ok(actual.length === 2 && example.answers.every(a => actual.includes(a)),
      'These are not the two approved public answers.');
    assert.ok(await pair.getByText('尚未投票', { exact: true }).isVisible());
    assert.ok(await pair.getByRole('textbox').inputValue() === '');
  }

  await select(examples[0]);
  await panel.evaluate(el => { el.scrollIntoView({ block: 'start' }); window.scrollBy(0, -150); });
  const box = await panel.boundingBox();
  assert.ok(box.y > 110 && box.y + box.height + 8 < 950 && box.width > 800);
  const clip = { x: box.x - 10, y: box.y - 7, width: box.width + 20, height: box.height + 14 };

  // Hold real browser frames for reading. No DOM edits, simulated menus or pointer overlays.
  async function hold(tenths) {
    const current = await panel.boundingBox();
    assert.ok(current.x === box.x && current.y === box.y && current.height <= box.height);
    const visible = await panel.innerText();
    assert.ok(!visible.includes(session) && !/https?:|localhost|127\.0\.0\.1|\/(Users|home|tmp|private|Volumes)\/|api[_ -]?key|bearer |@/i.test(visible),
      'Review the isolated profile before recording.');
    let png = await page.screenshot({ clip: { ...clip, height: current.height + 14 } });
    // The second question has fewer lines. Extend the bottom margin without including
    // parts of the following section or rescaling the actual page.
    if (frames.length && png.readUInt32BE(20) < frames[0].readUInt32BE(20)) {
      const h = frames[0].readUInt32BE(20);
      png = execFileSync(ffmpeg, [
        '-v', 'error', '-i', 'pipe:0', '-vf', 'pad=iw:' + h + ':0:0:color=0x0f172a',
        '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', 'pipe:1',
      ], { input: png, maxBuffer: 4 * 1024 * 1024 });
    }
    for (let i = 0; i < tenths; i++) frames.push(png);
  }

  // Drag over the real text, leaving Chromium's native selection visible.
  async function highlight(locator, fragment, pause) {
    const { x, y, width } = await locator.evaluate((p, text) => {
      const start = p.textContent.indexOf(text);
      const range = document.createRange();
      range.setStart(p.firstChild, start);
      range.setEnd(p.firstChild, start + text.length);
      if (range.getClientRects().length !== 1) throw Error('Check the text layout.');
      const r = range.getBoundingClientRect();
      return { x: r.left + 1, y: r.top + r.height / 2, width: r.width - 2 };
    }, fragment);
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let step = 1; step <= 4; step++) {
      await page.mouse.move(x + width * step / 4, y);
      await hold(1);
    }
    await page.mouse.up();
    assert.ok(await page.evaluate(text => getSelection().toString() === text, fragment));
    await hold(pause);
  }

  await hold(10);
  await highlight(prompt, '空列表返回 0', 9);
  await highlight(answers.filter({ hasText: 'if not xs:' }), 'return 0', 14);
  await control.focus();
  await hold(3);
  await select(examples[1]);
  await hold(10);
  await highlight(prompt, '改到周四上午十点', 13);
  await highlight(answers.first(), await answers.first().textContent(), 6);
  await highlight(answers.last(), await answers.last().textContent(), 10);
  await prompt.click();
  await hold(3);
} finally {
  await browser.close();
}
const encoder = spawn(ffmpeg, [
  '-hide_banner', '-loglevel', 'error', '-n', '-f', 'image2pipe', '-framerate', '10', '-i', 'pipe:0',
  '-filter_complex', 'split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
  '-loop', '0', resolve(destination),
], { stdio: ['pipe', 'ignore', 'inherit'] });
const finished = once(encoder, 'close');
for (const png of frames) if (!encoder.stdin.write(png)) await once(encoder.stdin, 'drain');
encoder.stdin.end();
assert.equal((await finished)[0], 0, 'Could not encode GIF. Choose a new output file.');
console.log(`Review loop: ${frames.length / 10}s at 10 fps.`);
