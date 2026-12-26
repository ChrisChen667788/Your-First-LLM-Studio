import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { publicShards } from "@/features/benchmark/public-catalog";

const base=process.env.BENCHMARK_BROWSER_BASE_URL||"http://localhost:3011";
const ja=publicShards.find(s=>s.id==="mmmlu-ja")!;
const row={caseId:"mmmlu-ja:mmmlu.marketing.1",prompt:"文書",sourceGroupId:"mmmlu.marketing.1",source:"example",scenario:"MMMLU",critical:false,
  previousRun:{holdout:false},choiceRule:{answer:"A",shardId:ja.id,version:"choice-v1",itemKey:"mmmlu.marketing.1",locale:"ja"}};
const sample={label:"Japanese fixture",cases:[row],sampling:{available:99,incomplete:1,conflicts:0,missing:0}};
test("catalog searches offline, keeps private drafts and will not install a missing second language in local-only mode",async t=>{
 const b=await chromium.launch();
 t.after(()=>b.close());
 const p=await b.newPage({locale:"en-GB",viewport:{width:390,height:844}});
 p.setDefaultTimeout(6500);
 const writes:string[]=[];
 let finish!:()=>void;
 const barrier=new Promise<void>(resolve=>{finish=resolve});
 await p.route("**/api/**",async r=>{
   const req=r.request(),path=new URL(req.url()).pathname;
   if(req.method()!=="GET")writes.push(path);
   if(path.endsWith("/public-packs")&&req.method()==="GET")return r.fulfill({json:{installed:[ja.id],partial:{},damaged:[],busy:[]}});
   if(path.endsWith("/public-packs")){
     assert.equal(req.postDataJSON().action,"sample");
     assert.deepEqual(req.postDataJSON().ids,[ja.id]);
     await barrier;
     return r.fulfill({json:{pack:sample}});
   }
   return r.fulfill({json:{targets:[],sessions:[],promptSets:[],regressions:[],seen:[]}});
 });
 await p.goto(base+"/benchmarks/upgrade");
 await p.locator('summary').filter({hasText:"Find public tests"}).click();
 const search=p.getByRole('searchbox',{name:"Search public tests"});
 await search.fill("not-in-the-catalog");await p.getByText("No matches.",{exact:false}).waitFor();
 await search.fill("日本語");
 await p.getByLabel("Installed only").check();
 assert.equal(await p.getByRole("combobox",{name:"Same questions in"}).locator("option").count(),1);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(writes,[]);
 const waiting=p.waitForRequest(req=>req.url().endsWith("public-packs")&&req.method()==="POST");
 await p.getByRole("button",{name:"Use installed tests"}).click();
 await waiting;
 const pack=p.getByRole("combobox",{name:"Task pack",exact:true});
 await pack.selectOption("parallel-v1-ar");
 finish();
 await p.getByText(/Your selection changed/).waitFor();
 assert.equal(await pack.inputValue(),"parallel-v1-ar");
 assert.deepEqual(writes,["/api/benchmarks/public-packs"]);
});
test("recipe inspection accepts only exact local pins and never auto-downloads",async t=>{
 const b=await chromium.launch();t.after(()=>b.close());
 const p=await b.newPage({locale:"en-US"});
 p.setDefaultTimeout(6000);
 const writes:string[]=[];
 await p.route("**/api/**", r=>{
   if(r.request().method()!=="GET")writes.push(r.request().url());
   return r.fulfill({json:{targets:[],sessions:[],promptSets:[],installed:[],busy:[],partial:{},damaged:[]}});
 });
 await p.goto(base+"/benchmarks/upgrade");
 await p.locator("summary").filter({hasText:"Find public tests"}).click();
 await p.getByText("Restore public question IDs").click();
 const picker=p.locator("[data-public-picker] input[accept='.json']");
 const file=(extra:object)=>({name:"tasks.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({
   format:"first-llm-studio/public-selection/1",protocol:"choice-v1",files:[{id:ja.id,sha256:ja.sha256}],
   items:[[0,row.choiceRule.itemKey]],subject:"marketing",fingerprint:"1".repeat(64),...extra}))});
 await picker.setInputFiles(file({model:"personal"}));
 await p.getByText(/Cannot verify this selection/).waitFor();
 await picker.setInputFiles(file({}));
 await p.getByText(/Install these files above first/).waitFor();
 assert.deepEqual(writes,[]);
});
