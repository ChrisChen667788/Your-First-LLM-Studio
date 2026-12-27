import type { Page } from "playwright";
import { returnFixture } from "./decision-return";

const base=process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";
export async function openDecisionPage(page:Page) {
  const prior=returnFixture(),current=returnFixture(prior);
  const writes:string[]=[],errors:string[]=[],requests:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/api/**",route=>{
    const req=route.request();
    if(req.method()!=="GET") {
      writes.push(req.method());
      return route.abort();
    }
    const url=new URL(req.url()),id=url.searchParams.get("id");
    if(id===prior.session.id) {
      requests.push(url.search);
      return route.fulfill({json:prior});
    }
    return route.fulfill({json:id===current.session.id ? current : {sessions:[]}});
  });
  await page.goto(base+"/benchmarks/upgrade?id="+current.session.id,{waitUntil:"domcontentloaded"});
  const scene=page.locator("details.up-scene").first();
  await scene.locator(":scope > summary").press("Enter");
  const panel=scene.locator("[data-decision-return]");
  await panel.locator(":scope > summary").press("Enter");
  const load=panel.locator("[data-return-load]");
  await load.waitFor();
  return {panel,scene,load,prior,writes,requests,errors};
}
export const locales=[["zh-CN",1300],["en",1000],["zh-TW",320],["ko",680],["ja",390]] as const;
