import { build } from "esbuild";
import { chromium } from "playwright";
import { upgradeReportFixture } from "./fixtures/upgrade-report";
import { assertReviewBinding } from "@/features/benchmark/review-binding-server";
import { buildUpgradePairs, parseUpgradeVote } from "@/features/benchmark/upgrade-report";
import { test } from "node:test";
import assert from "node:assert/strict";

test("Chinese and English private translation review locks exactly the answers inspected in Chromium", async () => {
  const x = upgradeReportFixture(1, true);
  x.cases[0].language = { input: "zh-Hans", answer: "en", rubric: "translation", format: "plain", weight: 1 };
  const source = await build({
    stdin: {
      contents: `
    import React,{useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {UpgradeReportPanel} from './features/benchmark/UpgradeReportPanel';
    import {defaultUpgradePolicy, parseUpgradeVote} from './features/benchmark/upgrade-report';
    import {recordBlindVote} from './features/benchmark/blind-review';
    const input=${JSON.stringify(x)};
    function App(){const [votes,setVotes]=useState([]);return <UpgradeReportPanel isEnglish={location.pathname.includes('en')} input={input} policy={defaultUpgradePolicy()} votes={votes} onVote={async v=>{
      const parsed=parseUpgradeVote(v,input);
      const result=recordBlindVote(votes,parsed);
      window.votes=result;
      setVotes(result);
    }}/>;}
    createRoot(document.getElementById('root')).render(<App/>);
    `,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    jsx: "automatic",
    write: false,
    outfile: "review.js",
    platform: "browser",
    define: { "process.env": "{}", "process.env.NODE_ENV": '"production"' },
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(9000);
    await page.route("http://127.0.0.1:39000/**", (r) =>
      r.fulfill({ contentType: "text/html", body: '<meta charset="utf-8"><div id="root"></div>' }),
    );
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    for (const en of [false, true]) {
      const t = (zh: string, english: string) => (en ? english : zh);
      await page.goto("http://127.0.0.1:39000/" + (en ? "en" : "zh"));
      for (const asset of source.outputFiles) {
        if (asset.path.endsWith(".css")) await page.addStyleTag({ content: asset.text });
        if (asset.path.endsWith(".js")) await page.addScriptTag({ content: asset.text });
      }
      await page.getByLabel(t("评审语言", "Review language")).fill("ja-jp");
      await page.getByLabel(t("题中原文片段", "Exact excerpt from the prompt")).fill("题目0");
      await page.getByLabel(t("核对甲的关键事实", "Check the facts in A")).selectOption("pass");
      await page.getByLabel(t("核对乙的关键事实", "Check the facts in B")).selectOption("pass");
      await page.getByRole("button", { name: t("更喜欢甲", "Prefer A"), exact: true }).click();
      await page.getByText(t("对照已有裁判结果", "Compare an existing judge result")).click();
      await page.getByLabel(t("裁判模型和修订", "Judge model and revision")).fill("model@r1");
      await page.getByLabel(t("裁判提示版本", "Judge prompt version")).fill("r2");
      const judge = page.getByLabel(t("同题、同回答的裁判结论", "Judge result for these exact answers"));
      assert.deepEqual(await judge.locator("option").evaluateAll(opts => opts.map(o => (o as HTMLOptionElement).value)),
        ["", "A", "B", "tie", "both-bad"]);
      await judge.selectOption("A");
      await page
        .getByRole("button", { name: t("锁定人评并保存对照", "Lock review and save comparison") })
        .click();
      await page.getByText(/SHA-256 [a-f0-9]{64}/).waitFor();
      const v = parseUpgradeVote(await page.evaluate("window.votes[0]"), x);
      assertReviewBinding(buildUpgradePairs(x)[0], v);
      assert.equal(v.check?.judge, v.check?.left);
      assert.equal(v.check?.binding?.modelRevision, "model@r1");
      assert(await page.getByLabel(t("评审语言", "Review language")).isDisabled());
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
