import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { locateWords } from "@/features/agent/locate-copy";
import { marker, session } from "./fixtures/basis-session";
import { openSession } from "./fixtures/triage-session";

// Seal the business target independently of both parsers. The warehouse comes
// from the operator's scope, never from the old line or the closest status.
const old = "0012 待核";
const header = "ID,Group,Status,Unit";
const target = "0012,甲仓,已确认,kg";
const other = "0012,乙仓,待核,kg";
const nearby = "0013,甲仓,已确认,kg";
const trials = [
  { id: "target-first", rows: [target, other, nearby], offset: header.length + 1, order: ["paste", "files"] },
  {
    id: "target-last",
    rows: [other, nearby, target],
    offset: header.length + other.length + nearby.length + 3,
    order: ["files", "paste"],
  },
] as const;

function chat(side: "a" | "b", content: string) {
  const user = { role: "user", content: "检查甲仓 0012 " + marker };
  const hidden = { role: "assistant", content: marker };
  const answer = { role: "assistant", content, model: "fixture-" + side, id: side, evidence: "M5" };
  return {
    name: side + ".json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        messages: side === "a" ? [user, hidden, user, answer, hidden, user, hidden] : [user, answer],
      }),
    ),
  };
}

test("9.379 · 48 · prepared passages vs saved chat files, same warehouse and status change", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const locale = "zh-CN";
  const page = await browser.newPage({
    locale,
    viewport: { width: 1280, height: 900 },
    serviceWorkers: "block",
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(18000);
  const errors = await openSession(page, locale);
  const w = session(page),
    c = locateWords(locale);
  let requests = 0,
    posts = 0,
    modelRequests = 0;
  page.on("request", (req) => {
    requests++;
    if (req.method() === "POST") posts++;
    if (
      /^\/api\/.*\b(chat|tool|run|generate|complete|execute|invoke|inference)\b/.test(
        new URL(req.url()).pathname,
      )
    )
      modelRequests++;
  });
  // One activation, field fill, selection or in-memory file choice = one driver
  // action. No OS clipboard, file picker navigation, source preparation or human
  // reading time. Each arm starts fresh and stops at one accepted candidate row.
  for (const trial of trials) {
    const table = [header, ...trial.rows].join("\n");
    const sources = { a: chat("a", old), b: chat("b", table) };
    for (const method of trial.order) {
      await w.enter("lc-launch");
      await w.get("lc-start").waitFor();
      const actions: string[] = [],
        pasted: string[] = [],
        authorized: string[] = [];
      const enter = async (key: string) => {
        await w.enter(key);
        actions.push(key);
      };
      const toggle = async (key: string, side?: string) => {
        await w.space(key);
        assert.ok(await w.get(key).isChecked());
        actions.push(key);
        if (side) authorized.push(side);
      };
      const fill = async (key: string, text: string, side?: string) => {
        await w.get(key).fill(text);
        actions.push(key);
        if (side) pasted.push(side);
      };
      const select = async (key: string, value: string) => {
        await w.value(key, value);
        actions.push(key);
      };
      const expand = async (key: string) => {
        await w.details(key);
        actions.push(key);
      };
      const before = { requests, posts, modelRequests };
      const start = performance.now();
      if (method === "paste") {
        await fill("lc-alias", "fixture");
        await fill("lc-key", "0012");
        await fill("lc-old", old, "a");
        await toggle("lc-permit", "a");
        await enter("lc-personal");
        await select("lc-issue", "status");
        await toggle("lc-confirm");
        await expand("lc-clues");
        await fill("lc-clue=group", "甲仓");
        await fill("lc-clue=qualifier", "待核");
        await select("lc-kind", "table");
        await select("lc-role", "final");
        await fill("lc-text", table, "b");
        await toggle("lc-consent", "b");
        await enter("lc-add");
        await toggle("lc-same");
      } else {
        await enter("ex-open");
        for (const side of ["a", "b"] as const) {
          await enter("ex-add=" + side);
          await w.get("ex-file").setInputFiles(sources[side]);
          actions.push("ex-file");
          if (side === "a") {
            await select("ex-task", "2");
            await select("ex-attempt", "1");
          }
          const content = side === "a" ? old : table;
          assert.equal(await w.get("ex-text").inputValue(), content);
          await select("ex-phase", "first");
          await enter("ex-quick");
          authorized.push(side);
          assert.equal(await w.get("ex-delivery=" + side).textContent(), content);
        }
        assert.equal(await w.get("ex-issue").inputValue(), "status");
        await fill("ex-clue=key", "0012");
        await fill("ex-clue=group", "甲仓");
        await fill("ex-clue=qualifier", "待核");
        await select("ex-relation", "distinct");
        await toggle("ex-verify");
        await w.get("ex-queue=b").waitFor();
        assert.ok(!(await w.get("ex-desk").innerText()).includes(marker));
      }
      // Use the same queue on both paths. Inspect suggestions before accepting
      // the first one, so a wrong leading match is never corrected by the test.
      await expand("lc-mapping");
      await enter("lc-map");
      const candidates = await w.get("lc-item").evaluateAll(
        (cards, extra) =>
          cards.map((card) => ({
            extra: card.querySelector("strong")!.textContent!.includes(extra),
            row: card.querySelector("[data-critical]")!.textContent!,
            conflicts: Array.from(card.querySelectorAll("strong"))
              .slice(1)
              .map((s) => s.textContent)
              .join(" "),
          })),
        c.new,
      );
      const matches = candidates.filter((x) => !x.extra);
      const missed = Number(!matches.some((x) => x.row === target && x.conflicts.includes(c.status)));
      const falseMatches = matches.length - Number(matches.some((x) => x.row === target));
      assert.equal(await w.get("lc-count=accepted").innerText(), "0");
      await enter('lc-jump="0"');
      const area = page.locator("[data-lc-area]:focus");
      const selected = await area.evaluate((el: HTMLTextAreaElement) => ({
        start: el.selectionStart,
        line: el.value.slice(el.selectionStart, el.selectionEnd),
      }));
      assert.deepEqual(selected, { start: trial.offset, line: target });
      await enter("lc-back");
      await page.locator('[data-lc-jump="0"]:focus').waitFor();
      await enter('lc-accept="0"');
      assert.equal(await w.get("lc-count=accepted").innerText(), "1");
      const result = {
        missed,
        falseMatches,
        posts: posts - before.posts,
        modelRequests: modelRequests - before.modelRequests,
      };
      t.diagnostic(
        JSON.stringify({
          source: "synthetic-excerpt",
          sample: trial.id,
          method,
          order: trial.order.indexOf(method),
          actions: actions.length,
          fileSelections: actions.filter((a) => a === "ex-file").length,
          pastes: pasted.length,
          repeatedPastes: pasted.length - new Set(pasted).size,
          authorizations: authorized.length,
          repeatedAuthorizations: authorized.length - new Set(authorized).size,
          driverMs: Math.round(performance.now() - start),
          humanSeconds: null,
          activeSeconds: null,
          allRequestsIncludingAssets: requests - before.requests,
          ...result,
        }),
      );
      assert.deepEqual(result, { missed: 0, falseMatches: 0, posts: 0, modelRequests: 0 });
      assert.deepEqual(authorized, ["a", "b"]);
      assert.deepEqual(pasted, method === "paste" ? ["a", "b"] : []);
      assert.deepEqual(candidates.map((x) => x.row).sort(), [...trial.rows].sort());
      await w.enter("lc-exit");
      await page.locator("[data-lc-launch]:focus").waitFor();
    }
  }
  assert.deepEqual([...errors, ...w.send], []);
  assert.equal(posts + modelRequests, 0);
});
