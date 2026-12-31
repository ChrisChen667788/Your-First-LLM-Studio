import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {chromium,webkit,type Locator} from "playwright";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const digest=(data:string|Buffer)=>createHash("sha256").update(data).digest("hex");
const file=(buffer:Buffer)=>({name:"local-stock-private.json",mimeType:"application/json",buffer});
const attachment=(data:unknown)=>file(Buffer.from(JSON.stringify(data)));
const show=(panel:Locator)=>panel.locator(":scope > summary").press("Enter");

// The report bytes come from the published sample. The following service
// observations are synthetic, not additional evidence about that machine.
function identity(source:string){
  function lane(service:"lm-studio"|"ollama"){
    const revision=digest(service+"-revision");
    return {service,modelHash:digest(service+"-same-model"),catalog:revision,reply:revision,
      resident:service==="ollama"?revision:null,quantizationHash:digest(service+"-q"),
      variantHash:digest(service+"-variant"),maxContext:32768,loadedContext:4096};
  }
  return {schema:"studio.stock-identity.v1",tasks:"inventory.zh.1",source,A:lane("lm-studio"),B:lane("ollama")};
}

async function checkCommands(panel:Locator,kind:"stock"|"retry"){
  const opt=panel.locator("[data-"+kind+"-identity-opt]");
  const commands=panel.locator("[data-"+kind+"-command]");
  assert.equal(await opt.isChecked(),false);
  await opt.press("Space");
  if(kind==="retry")await panel.locator("[data-retry-confirm]").press("Space");
  await panel.locator("[data-"+kind+"-prepare]").press("Enter");
  const lines=await commands.allInnerTexts();
  assert.equal(lines.length,2);
  for(const line of lines)assert.match(line,/\s--identity(?:\s|$)/);
  assert.doesNotMatch(lines[0],/\s--run(?:\s|$)/);
  assert.match(lines[1],/\s--run(?:\s|$)/);
  await opt.press("Space");
  assert.equal(await commands.count(),0,"an old opt-in command must not survive opt-out");
}

async function exportedCounts(review:Locator){
  const preview=review.locator("[data-correction-preview]");
  await show(preview);
  const [download]=await Promise.all([
    review.page().waitForEvent("download"),
    preview.locator("[data-correction-download]").press("Enter"),
  ]);
  const raw=await readFile(await download.path(),"utf8");
  await show(preview);
  assert.doesNotMatch(raw,/[a-f0-9]{64}|modelHash|service|source|local-stock-private|sku|units/i);
  return JSON.parse(raw);
}

test("identity sidecars gate the selected stock retry, preserve unknowns and return keyboard focus",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const initial=await readFile("examples/stock-replay/inventory-stopped.json");
  const retry=await readFile("examples/stock-replay/inventory-retry.json");
  const first=identity(digest(initial)),second=identity(digest(retry));
  const other=digest("different-build-of-same-model");
  const changed={...second,B:{...second.B,catalog:other,reply:other,resident:other}};
  const unknown={...second,B:{...second.B,reply:null}};
  const secrets=[first.source,second.source,first.B.modelHash,first.B.reply,other,"local-stock-private"];
  const headings=new Set<string>();
  for(const locale of ["zh-CN","en","zh-TW","ko","ja"]){
    const page=await browser.newPage({locale,viewport:{width:320,height:1400},reducedMotion:"reduce",
      colorScheme:locale==="en"||locale==="ko"?"dark":"light"});
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{
      const content=r.url()+(r.postData()??"");
      if(secrets.some(value=>content.includes(value))||/\/chat\/completions|\/api\/generate/.test(content))
        errors.push("unexpected transmission during "+locale+" replay");
    });
    await page.goto(base+"/benchmarks/device-check");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    for(const selector of ['[data-load="local-capacity"]','[data-personal-json-check]','[data-personal-json-batch]']){
      await show(page.locator(selector));
    }
    await page.locator("[data-dual-toggle]").press("Space");
    const root=page.locator("[data-inventory]");
    await show(root);
    await checkCommands(root,"stock");
    const upload=root.locator("[data-stock-file]");
    await upload.setInputFiles(file(initial));
    const recovery=root.locator("[data-stock-recovery]"),attempts=root.locator("[data-stock-attempts]");
    await show(recovery);
    await checkCommands(recovery,"retry");
    await show(attempts);
    await attempts.locator("[data-attempt-file]").setInputFiles(file(retry));
    const review=root.locator("[data-stock-correction]");
    await show(review);
    await review.locator('[data-correction-critical="3"]').press("Space");
    const after=review.locator('[data-correction-verdict="after"]');
    await after.waitFor(); // Existing reports without attachments remain usable.
    const panel=root.locator("[data-stock-identity]");
    await show(panel);
    headings.add(await panel.locator(":scope > summary").innerText());
    const left=panel.locator('[data-identity-file="initial"]'),right=panel.locator('[data-identity-file="retry"]');
    const compare=panel.locator("[data-identity-compare]:enabled");
    await left.setInputFiles(attachment(first));
    await after.waitFor({state:"detached"});
    // The second report references the first, but its own file hash is different.
    await right.setInputFiles(attachment(first));
    await panel.locator("[data-identity-error]").waitFor();
    assert.equal(await compare.count(),0);
    assert.equal(await after.count(),0);
    await right.setInputFiles(attachment(changed));
    await compare.waitFor();
    assert.equal(await panel.locator("[data-identity-result]").count(),0);
    await compare.press("Enter");
    await panel.locator('[data-identity-result="conflict"]').waitFor();
    assert.equal(await after.count(),0);
    assert.equal(await review.locator('[data-correction-verdict="before"]').count(),1);
    const jump=panel.locator("[data-identity-jump]");
    await jump.press("Enter");
    assert.ok(await panel.locator("[data-identity-conflict]").first().evaluate(el=>el===document.activeElement));
    await panel.locator("[data-identity-back]").press("Enter");
    assert.ok(await jump.evaluate(el=>el===document.activeElement));
    await checkAnalysisPanel(panel,"stock-identity-conflict-"+locale);
    if(locale==="en")assert.equal((await exportedCounts(review)).after,null);
    for(const [data,state] of [[unknown,"partial"],[second,"consistent"]] as const){
      await right.setInputFiles(attachment(data));
      await compare.waitFor();
      assert.equal(await panel.locator("[data-identity-result]").count(),0);
      assert.equal(await after.count(),0);
      await compare.press("Enter");
      await panel.locator('[data-identity-result="'+state+'"]').waitFor();
      await after.waitFor();
      assert.equal(await after.getAttribute("data-verdict"),"insufficient");
    }
    if(locale==="en"){
      const counts=await exportedCounts(review);
      assert.equal(counts.before.comparable,3);
      assert.equal(counts.after.comparable,5);
      assert.equal(counts.after.keyGaps,1);
    }
    // Changing one byte of the bound input invalidates a previously usable pair.
    await right.setInputFiles(attachment({...second,source:digest(Buffer.concat([retry,Buffer.from("\n")]))}));
    await panel.locator("[data-identity-error]").waitFor();
    assert.equal(await after.count(),0);
    assert.equal(await panel.locator("[data-identity-result]").count(),0);
    if(locale==="zh-CN"||locale==="en"){
      // A differently serialized duplicate counts once. Its bytes, not the old
      // report object, must be used when binding a new attachment.
      const edited=Buffer.concat([retry,Buffer.from("\n")]);
      await attempts.locator("[data-attempt-file]").setInputFiles(file(edited));
      await attempts.locator("[data-attempt-duplicate]").waitFor();
      assert.equal(await attempts.locator("[data-attempt-select] option").count(),2);
      await right.setInputFiles(attachment(second));
      await panel.locator("[data-identity-error]").waitFor();
      assert.equal(await after.count(),0);
      await right.setInputFiles(attachment({...second,source:digest(edited)}));
      await compare.press("Enter");
      await after.waitFor();
      await attempts.locator("[data-attempt-select]").selectOption("-1");
      await after.waitFor({state:"detached"});
      await attempts.locator("[data-attempt-select]").selectOption("0");
      assert.equal(await compare.count(),0);
      assert.equal(await after.count(),0);
      await panel.locator("[data-identity-clear]").press("Enter");
      assert.equal(await root.locator("[data-attempt-active]").count(),0);
      assert.ok(await left.evaluate(el=>el===document.activeElement));
      assert.ok(await review.locator('[data-correction-critical="3"]').isChecked());
    }
    await upload.setInputFiles(file(initial));
    await root.locator("[data-stock-diagnosis]").waitFor();
    assert.equal(await root.locator("[data-identity-error],[data-identity-result],[data-attempt-active]").count(),0);
    assert.equal(await after.count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  assert.equal(headings.size,5,"each locale needs a translated review heading");
});
