import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { agentTargets } from "@/lib/agent/catalog";

const guidePath = "docs/benchmark-lane-comparison.md";
const rows = readFileSync(guidePath, "utf8").split("\n").filter(line => line.startsWith("| "));
const example = readFileSync(".env.example", "utf8");

test("the setup guide documents the actual preset IDs, repositories and provider settings", () => {
  for (const preset of agentTargets) {
    const matches = rows.filter(row => row.split("|")[1].includes("`" + preset.id + "`"));
    assert.equal(matches.length, 1, preset.id + " needs one setup row");
    const fields = preset.execution === "remote"
      ? [preset.baseUrlEnv, preset.apiKeyEnv, preset.modelEnv, preset.thinkingModelEnv]
      : [preset.sourceRepoId];
    for (const field of fields) {
      if (!field) continue;
      assert.ok(matches[0].includes("`" + field + "`"), preset.id + " needs " + field);
      if (preset.execution === "remote") {
        // Some models need explicit opt-in, so commented examples are valid.
        assert.match(example, new RegExp("^(?:# *)?" + field + "=", "m"));
      }
    }
  }
});

test("each public overview links the setup guide and covers every configured remote family", () => {
  const presets = agentTargets.filter(t => t.execution === "remote");
  const providers = new Set(presets.map(t => t.providerLabel));
  const families = new Set(presets.map(t => t.label.split(" ")[0]));
  for (const file of ["README.md", "README.zh-CN.md", "modelscope/README.md"]) {
    const text = readFileSync(file, "utf8");
    const sections = text.split(/^## (?:Local models and APIs|本地模型与 API)$/m).slice(1);
    // ModelScope renders the bilingual card at the root of its default branch.
    const card = file === "modelscope/README.md" || (file === "README.md" && text.startsWith("---\nlicense: MIT"));
    assert.equal(sections.length, card ? 2 : 1, file);
    if (card || file === "README.md") assert.match(text, /^## Local models and APIs$/m);
    if (card || file === "README.zh-CN.md") assert.match(text, /^## 本地模型与 API$/m);
    for (const section of sections) {
      const support = section.split(/^## /m)[0];
      assert.ok(support.includes("/" + guidePath + ")"), file + " needs a setup link");
      const providerRow = support.split("\n").find(line => /^\| (?:A provider account|已有云端账号) \|/.test(line));
      assert.ok(providerRow, file + " needs the provider row");
      assert.match(providerRow, new RegExp(presets.length + " (?:presets|个预设)"));
      assert.match(providerRow, new RegExp(providers.size + " (?:providers|家服务商)"));
      for (const name of families) assert.ok(providerRow.includes(name), file + " missing " + name);
    }
  }
});
