/* Capture the public, author-written December 2026 examples from the running lab.
   Run with Node 22 from the repo root. Requires Playwright with Chromium and ffmpeg.
   LAB_URL points to the workspace with the procurement session; PREVIEW_URL points
   to the unpacked W16 preview. Capturing does not start any model inference. */
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdirSync, mkdtempSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { tmpdir } = require("node:os");

const out = resolve(__dirname, "..");
const tmp = mkdtempSync(join(tmpdir(), "first-llm-readme-"));
const lab = new URL(process.env.LAB_URL || "http://127.0.0.1:3079");
const preview = new URL(process.env.PREVIEW_URL || "http://127.0.0.1:3088");
for (const target of [lab, preview]) assert.ok(["127.0.0.1", "localhost"].includes(target.hostname));
const procurement = "70f2892a-8e83-4f3a-a7c4-2f804129ad0b";
const pack = {
  citation: "d9a8bd30ee43e54313c231a02102a81610a9734b18261d60aaf277b01ecd2757",
  lora: "2159d699213d46ffb7a79cfdefe04054b64345e774df1ab42f65bc722330efb0",
};
const output = name => join(out, name);
const wait = ms => new Promise(r => setTimeout(r, ms));
async function scrollTopAt(locator, y = 142) {
  await locator.evaluate((el, top) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - top), y);
}
async function bounds(locator) {
  return locator.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return {left: rect.left, right: rect.right,
      top: rect.top, bottom: rect.bottom};
  });
}
async function crop(page, name, first, last = first, widthRef = first) {
  await scrollTopAt(first);
  const top = await bounds(first), bottom = await bounds(last), wide = await bounds(widthRef);
  const x = Math.max(0, Math.floor(wide.left - 10)), y = Math.max(0, Math.floor(top.top - 10));
  const width = Math.min(page.viewportSize().width - x, Math.ceil(wide.right + 10) - x);
  const height = Math.ceil(bottom.bottom + 10) - y;
  assert.ok(y + height <= page.viewportSize().height, "Capture taller than the viewport: " + name);
  await page.screenshot({path: output(name), clip: {x, y, width, height}, caret:"hide"});
}
async function readArchive(page, id, expected) {
  const picker = page.getByRole("combobox", {name:"本地已导入的归档"});
  await picker.selectOption(id);
  await page.getByText(new RegExp("规则复判 " + expected + " 份原答")).waitFor();
  return page.locator("summary").filter({hasText:"· 复判"}).first();
}
async function captureSetup(page) {
  await page.goto(new URL("/benchmarks/upgrade", lab).href);
  const base = page.getByLabel("基线模型（当前使用）");
  await base.locator('option[value="local-qwen3-0.6b"]').waitFor({state:"attached"});
  await base.selectOption("local-qwen3-0.6b");
  await page.getByLabel("候选模型（准备尝试）").selectOption("local-qwen3-4b-4bit");
  await page.getByRole("combobox", {name:"任务包",exact:true}).selectOption({label:"长文逐字引用 · 12 段 / 篇"});
  await page.getByLabel("取题方式").selectOption("stratified");
  await page.getByLabel("本次取题范围").selectOption("holdout");
  await page.getByLabel("按材料分组留出（%）").fill("100");
  await page.getByLabel("调用上限").fill("8");
  await page.getByRole("heading", {name:"比较一次升级"}).click();
  const plan = page.getByRole("region", {name:"选题方案"});
  const budget = plan.getByLabel("调用上限").locator("..");
  await crop(page,"setup.png",page.getByRole("heading",{name:"比较一次升级"}),budget,plan);
}
async function captureProcurement(page) {
  await page.goto(new URL("/benchmarks/upgrade?id=" + procurement, lab).href);
  const heading = page.getByRole("heading", {name:"正式评测性能"});
  const performance = heading.locator("..");
  await performance.getByText("93.91 tokens/s",{exact:true}).waitFor();
  await crop(page,"performance.png",performance);
  const choice = page.locator("summary").filter({hasText:"中文金额抽取 · 证据不足"});
  await choice.click();
  const scene = choice.locator("..");
  await scene.locator("summary").filter({hasText:"签批 79 元"}).waitFor();
  assert.match(await scene.innerText(),/签批 79 元/);
  assert.match(await scene.innerText(),/已付 36 元/);
  assert.match(await scene.innerText(),/旧错例 1 对/);
  await crop(page,"regression.png",scene);
}
async function captureAnswers(page, name, id, expected, query) {
  await page.goto(new URL("/benchmarks/upgrade/portable",preview).href);
  const heading = await readArchive(page,id,expected);
  await heading.click();
  const scene = heading.locator("..");
  let found;
  for (const title of await scene.locator("details > summary").all()) {
    await title.click();
    const row = title.locator("..");
    await row.getByRole("heading",{name:"候选原答"}).waitFor();
    if (query.test(await row.innerText())) { found = row; break; }
    await title.click();
  }
  assert.ok(found,"Example answer not found");
  const section = scene.locator("xpath=ancestor::section[1]");
  const start = section.getByRole("heading",{name:"私有复跑包"});
  await crop(page,name,start,found,section);
}
async function recordWalkthrough(browser) {
  const viewport = {width:960,height:800};
  const c = await browser.newContext({locale:"zh-CN",viewport,recordVideo:{dir:tmp,size:viewport}});
  const p = await c.newPage();
  await p.goto(new URL("/benchmarks/upgrade/portable",preview).href);
  const picker=p.getByRole("combobox",{name:"本地已导入的归档"}); await picker.waitFor();
  await scrollTopAt(p.getByRole("heading",{name:"恢复评测归档"}),142);
  await picker.focus();
  // Clip early navigation/blank frames out of the video.
  const durationBeforeStart = Date.now();
  await wait(850);
  const s=await readArchive(p,pack.citation,8);
  await wait(1200);
  await s.focus();
  await s.press("Enter");
  const scene=s.locator("..");
  await scene.getByText("影响判定的样本（3 对）").waitFor();
  await scrollTopAt(p.getByRole("heading",{name:"私有复跑包"}),142);
  await wait(1600);
  const row=scene.locator("details").first();
  await row.locator(":scope > summary").focus();
  await row.locator(":scope > summary").press("Enter");
  await row.getByRole("heading",{name:"候选原答"}).waitFor();
  await wait(2800);
  const elapsed = (Date.now() - durationBeforeStart)/1000;
  const clip=p.video();
  await c.close();
  const video=await clip.path();
  const length=Number(execFileSync("ffprobe",["-v","error","-show_entries","format=duration","-of","csv=p=0", video],{encoding:"utf8"}).trim());
  const filter="crop=960:680:0:108,fps=8,split[frames][colours];[colours]palettegen=max_colors=200[palette];[frames][palette]paletteuse=dither=bayer:bayer_scale=4";
  execFileSync("ffmpeg",["-y","-loglevel","error","-ss",String(Math.max(0,length-elapsed)),"-i",video,"-vf",filter,"-loop","0",output("walkthrough.gif")]);
}
async function main() {
  mkdirSync(out,{recursive:true});
  const b=await chromium.launch();
  try {
    const page=await b.newPage({locale:"zh-CN",viewport:{width:960,height:1150},deviceScaleFactor:1.25});
    await captureSetup(page);
    await captureProcurement(page);
    await captureAnswers(page,"decision.png",pack.citation,8,/白榆二号/);
    await captureAnswers(page,"lora.png",pack.lora,6,/"10"/);
    await recordWalkthrough(b);
  } finally {await b.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
