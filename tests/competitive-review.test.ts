import releaseState from "../release-state.json";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { effectiveModelCapabilities, readProviderModelContract } from "@/lib/agent/provider-model-lifecycle";
import { prepareAgentReplay } from "@/features/agent/replay-validation";

const directory = mkdtempSync(path.join(os.tmpdir(), "competitive-review-"));
const previousDataDirectory = process.env.LOCAL_AGENT_DATA_DIR;
process.env.LOCAL_AGENT_DATA_DIR = directory;
let registry: typeof import("@/features/competitive/source-registry");
let route: typeof import("@/app/api/competitive/registry/route");
let RELEASE_TRAIN_MILESTONES: typeof import("@/features/experiments/release-train")["RELEASE_TRAIN_MILESTONES"];
const reviewedAt = "2026-12-21T00:00:00.000+08:00";
const reportName = `competitive-review-${reviewedAt.slice(0, 10)}.md`;
const now = Date.parse(reviewedAt);

before(async () => {
  registry = await import("@/features/competitive/source-registry");
  route = await import("@/app/api/competitive/registry/route");
  ({ RELEASE_TRAIN_MILESTONES } = await import("@/features/experiments/release-train"));
});

beforeEach(() => {
  rmSync(directory, { recursive: true, force: true });
  mkdirSync(directory, { recursive: true });
});
after(() => {
  rmSync(directory, { recursive: true, force: true });
  if (previousDataDirectory === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
  else process.env.LOCAL_AGENT_DATA_DIR = previousDataDirectory;
});

test("review seeds cover all eighteen sources with dated claim digests", () => {
  const result = registry.readCompetitiveSourceRegistry({ now });
  assert.equal(result.records.length, 18);
  assert.equal(new Set(result.records.map((record) => record.id)).size, 18);
  for (const record of result.records) {
    assert.equal(new URL(record.url).protocol, "https:");
    assert.equal(record.reviewedAt, reviewedAt);
    assert.equal(record.fetchedAt, null);
    assert.equal(record.lastHttpStatus, null);
    assert.equal(record.contentDigest, createHash("sha256").update(JSON.stringify({
      url: record.url, reviewedAt: record.reviewedAt, stability: record.stability,
      claims: record.claims, modelIds: record.modelIds,
    })).digest("hex"));
  }
  assert.equal(existsSync(result.path), false);
});

test("current catalog identities do not promote retired or nightly references", () => {
  const records = registry.readCompetitiveSourceRegistry({ now }).records;
  const models = (id: string) => records.find((record) => record.id === id)!.modelIds;
  assert.ok(models("openai-models").includes("gpt-6-astra"));
  assert.ok(models("openai-models").includes("gpt-6.1-sol"));
  assert.ok(models("openai-models").includes("gpt-6-luna"));
  assert.ok(models("openai-models").includes("gpt-6.1-terra"));
  assert.ok(models("openai-models").includes("gpt-6-cyber"));
  assert.ok(models("openai-models").includes("gpt-6-rosalind"));
  assert.ok(models("openai-models").includes("gpt-6.2-astra"));
  assert.ok(models("openai-models").includes("gpt-6.2-sol"));
  assert.ok(models("openai-models").includes("gpt-6.3-astra"));
  assert.ok(models("openai-models").includes("gpt-live-1.2"));
  assert.ok(models("anthropic-models").includes("claude-fable-5-1"));
  assert.ok(models("anthropic-models").includes("claude-opus-5-5"));
  assert.ok(models("anthropic-models").includes("claude-sonnet-5-5"));
  assert.ok(models("anthropic-models").includes("claude-haiku-5-5"));
  assert.ok(models("anthropic-models").includes("claude-fable-5-2"));
  assert.ok(models("anthropic-models").includes("claude-mythos-5-2"));
  assert.ok(models("gemini-models").includes("gemini-3.8-flash"));
  assert.ok(models("gemini-models").includes("gemini-4-argon"));
  assert.ok(models("gemini-models").includes("gemini-4-carbon"));
  assert.ok(models("gemini-models").includes("gemini-4-hydrogen"));
  assert.ok(models("gemini-models").includes("gemini-4-neon"));
  assert.ok(models("gemini-models").includes("gemini-3.5-flash-lite"));
  assert.ok(models("gemini-models").includes("gemini-4-live"));
  for (const model of ["gemini-helium", "gemini-decision-2", "gemini-live-1", "gemini-live-duplex-1"]) {
    assert.ok(models("gemini-models").includes(model), model);
  }
  assert.ok(models("gemini-models").includes("gemini-decision-1"));
  assert.ok(models("gemini-models").includes("gemini-embedding-2"));
  assert.ok(!models("gemini-models").includes("gemini-embedding-2-preview"));
  assert.ok(models("gemini-models").includes("gemini-3.8-live"));
  assert.ok(models("deepseek-models").includes("deepseek-v4-pro"));
  assert.ok(models("deepseek-models").includes("deepseek-flash"));
  assert.ok(!models("deepseek-models").includes("deepseek-v4-flash"));
  assert.ok(models("minimax-models").includes("MiniMax-M3"));
  assert.ok(models("minimax-models").includes("MiniMax-M4"));
  assert.ok(models("minimax-models").includes("MiniMax-M4-Highspeed"));
  assert.ok(models("minimax-models").includes("DeepSeek-Flash"));
  assert.ok(!models("deepseek-models").includes("DeepSeek-V4.1-Flash-1214"));
  assert.ok(models("minimax-models").includes("MiniMax-M3.1-Flash"));
  assert.ok(!models("minimax-models").includes("MiniMax-M3.1-Flash-Preview"));
  assert.ok(models("kimi-models").includes("kimi-k3"));
  assert.ok(models("kimi-models").includes("kimi-k3.1-pro"));
  assert.ok(models("kimi-models").includes("kimi-k3.1-pro-highspeed"));
  assert.ok(!models("kimi-models").includes("kimi-k2.5"));
  assert.ok(!models("kimi-models").includes("kimi-for-coding"));
  assert.deepEqual(models("glm-models"), ["glm-5.3", "glm-5.4", "glm-5.3-flash", "glm-5.3-flashx", "glm-5.3-flashx-legal"]);
  assert.equal(records.find((record) => record.id === "qwen-agent")!.stability, "stable");
  assert.deepEqual(models("qwen-agent"), []);
  assert.equal(records.find((record) => record.id === "gemini-models")!.stability, "mixed");
  assert.equal(records.find((record) => record.id === "anthropic-models")!.stability, "mixed");
  assert.equal(records.find((record) => record.id === "openai-models")!.stability, "mixed");
  assert.equal(records.find((record) => record.id === "minimax-models")!.stability, "stable");
});

test("stable product references do not follow prerelease or package-only version ordering", () => {
  const records = registry.readCompetitiveSourceRegistry({ now }).records;
  for (const [id, tag] of [
    ["ollama-runtime", "v0.40.25"], ["open-webui", "v0.14.3"],
    ["anythingllm", "v1.21.0"], ["cherry-studio", "v2.2.9"],
    ["localai", "v5.3.0"], ["jan", "v0.8.8"],
    ["dify", "1.21.0"], ["llama-factory", "v0.9.5"],
    ["modelscope-swift", "v4.6.2"],
  ]) {
    const record = records.find((entry) => entry.id === id)!;
    assert.equal(new URL(record.url).pathname.split("/").at(-1), tag);
    assert.equal(record.stability, "stable");
  }
  const qwen = records.find((record) => record.id === "qwen-agent")!;
  assert.ok(qwen.url.endsWith("/v0.30.9"));
  assert.ok(records.find((record) => record.id === "lm-studio-runtime")!.url.endsWith("/bionic-v1.2.7"));
  assert.match(qwen.claims.join(" "), /preview and nightly streams are distinct.*planned/u);
});

test("catalog-only identities do not become reviewed runtime support", () => {
  for (const [target, model] of [
    ["openai-gpt54", "gpt-6.1-terra"],
    ["openai-gpt54", "gpt-6-cyber"],
    ["openai-gpt54", "gpt-6-rosalind"],
    ["openai-gpt54", "gpt-6.2-astra"],
    ["openai-gpt54", "gpt-6.2-sol"],
    ["openai-gpt54", "gpt-6.3-astra"],
    ["openai-gpt54", "gpt-live-1.2"],
    ["glm-api", "glm-5.4"],
    ["glm-api", "glm-5.3-flash"],
    ["glm-api", "glm-5.3-flashx"],
    ["glm-api", "glm-5.3-flashx-legal"],
    ["anthropic-claude", "claude-fable-5-2"],
    ["anthropic-claude", "claude-mythos-5-2"],
    ["gemini", "gemini-4-carbon"],
    ["gemini", "gemini-4-hydrogen"],
    ["gemini", "gemini-4-neon"],
    ["gemini", "gemini-decision-1"],
    ["gemini", "gemini-embedding-2"],
    ["anthropic-claude", "claude-opus-5-5"],
    ["anthropic-claude", "claude-sonnet-5-5"],
    ["anthropic-claude", "claude-haiku-5-5"],
    ["minimax-m3", "MiniMax-M3.1-Flash-Preview"],
    ["minimax-m3", "MiniMax-M3.1-Flash"],
    ["minimax-m3", "MiniMax-M4"],
    ["minimax-m3", "MiniMax-M4-Highspeed"],
    ["minimax-m3", "DeepSeek-Flash"],
    ["gemini", "gemini-helium"],
    ["gemini", "gemini-live-1"],
    ["gemini", "gemini-live-duplex-1"],
    ["gemini", "gemini-decision-2"],
    ["gemini", "gemini-4-argon"],
    ["gemini", "gemini-4-live"],
    ["gemini", "gemini-3.5-flash-lite"],
    ["kimi-api", "kimi-k3.1-pro"],
    ["kimi-api", "kimi-k3.1-pro-highspeed"],
    ["kimi-api", "kimi-for-coding"],
  ]) {
    const contract = readProviderModelContract(target, model);
    assert.equal(contract.status, "unreviewed");
    assert.equal(contract.reviewedAt, null);
    assert.equal(effectiveModelCapabilities(contract).vision, "probe-required");
  }
  assert.equal(readProviderModelContract("anthropic-claude", "claude-opus-5").status, "active");
  assert.equal(readProviderModelContract("kimi-api", "kimi-k2.5").status, "retired");
});

test("new built-ins never silently replace an operator's persisted review", () => {
  const seed = registry.readCompetitiveSourceRegistry({ now });
  const old = { ...seed.records.find((record) => record.id === "openai-models")!,
    reviewedAt: "2026-08-01T00:00:00.000Z", claims: ["operator-pinned review"],
    modelIds: ["operator-pinned-model"], contentDigest: "a".repeat(64) };
  mkdirSync(path.dirname(seed.path), { recursive: true });
  writeFileSync(seed.path, JSON.stringify({ schemaVersion: seed.schemaVersion, records: [old], decisions: [] }));
  const before = readFileSync(seed.path, "utf8");
  const result = registry.readCompetitiveSourceRegistry({ now });
  const preserved = result.records.find((record) => record.id === old.id)!;
  assert.deepEqual(preserved.claims, old.claims);
  assert.deepEqual(preserved.modelIds, old.modelIds);
  assert.equal(preserved.reviewedAt, old.reviewedAt);
  assert.equal(preserved.freshness.fresh, false);
  assert.equal(result.records.length, 18);
  assert.equal(readFileSync(seed.path, "utf8"), before);
});

test("review keeps gated, deprecated and experimental observations distinct", () => {
  const records = registry.readCompetitiveSourceRegistry({ now }).records;
  const claims = (id: string) => records.find(record => record.id === id)!.claims.join(" ");
  assert.match(claims("openai-models"), /trusted-access.*public beta/u);
  assert.match(claims("anthropic-models"), /verified-organization.*prefix.*account-team.*research-preview/u);
  assert.match(claims("gemini-models"), /preview is deprecated.*same embedding space/u);
  assert.match(claims("kimi-models"), /before November 1.*planned, not effective for all accounts/u);
  assert.match(claims("ollama-runtime"), /0\.40\.25.*stable.*interruption before native done/u);
  assert.match(claims("localai"), /dev-master.*unsupported prerelease/u);
  assert.match(claims("deepseek-models"), /server-managed.*distinct from local function execution/u);
});

test("new acceptance criteria retain implemented controls without claiming broad safety", () => {
  const next = (version: string) => RELEASE_TRAIN_MILESTONES.find(entry => entry.version === version)!.nextSlice;
  assert.match(next("v3.8.3"), /v6\.6\.11 human-only.*timeout must not grant permission/u);
  assert.match(next("v3.8.6"), /v6\.6\.13 inbound Host\/Origin.*fixtures are not deployed enforcement/u);
  assert.match(next("v3.8.4"), /v6\.6\.10.*not native signed replay.*complete system\/tools\/message prefix/u);
  assert.match(next("v3.8.9"), /v6\.6\.15 Responses truncation.*not complete Agent protocol/u);
  assert.match(next("v3.9.2"), /v6\.6\.18.*not an executed worker.*preview-only.*resume unsupported/u);
});

test("changed fetched content cannot accept claims or refresh their review date", async () => {
  const original = registry.readCompetitiveSourceRegistry({ now }).records;
  for (const content of ["first fetched document", "changed official document"]) {
    await registry.refreshCompetitiveSourceRegistry({
      sourceIds: ["openai-models"], now: now + 86400000,
      fetchImpl: async () => new Response(content, { status: 200 }),
    });
  }
  const result = registry.readCompetitiveSourceRegistry({ now });
  assert.equal(result.totals.reviewRequired, 1);
  assert.equal(result.decisions[0].decision, "review-required");
  assert.deepEqual(result.records.map((record) => record.claims), original.map((record) => record.claims));
  assert.ok(result.records.every((record) => record.reviewedAt === reviewedAt));
  assert.equal(result.policy.contentChangeAutoUpdatesClaims, false);
  assert.equal(result.policy.vendorBenchmarksAreProductEvidence, false);
});

test("failed source fetch does not turn stale review into fresh evidence", async () => {
  const result = await registry.refreshCompetitiveSourceRegistry({
    sourceIds: ["glm-models"], now: now + 16 * 86400000,
    fetchImpl: async () => new Response("unavailable", { status: 503 }),
  });
  assert.equal(result.totals.stale, 18);
  assert.equal(result.decisions[0].decision, "fetch-failed");
  assert.equal(result.records.find((record) => record.id === "glm-models")!.reviewedAt, reviewedAt);
});

test("registry GET keeps its read-only contract with the revised seeds", async () => {
  const response = await route.GET();
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.schemaVersion, registry.COMPETITIVE_SOURCE_REGISTRY_SCHEMA_VERSION);
  assert.equal(body.totals.sources, 18);
  assert.equal(body.policy.firstPartyOnly, true);
  assert.equal(existsSync(body.path), false);
});

test("review follow-ups stay planned without changing existing milestone status", () => {
  const expected = {
    "v3.8.1": /effective Argon route.*existing projects.*new projects.*1214.*requested and served IDs/,
    "v3.8.2": /reasoning tokens.*cache writes and reads.*Jan 12, 2027.*PDF text.*known price/,
    "v3.8.3": /late results.*call ID.*not a stop receipt.*parallel tool results.*429/,
    "v3.8.4": /system\/tool revisions.*implicit cache persistence/,
    "v3.8.6": /fresh and upgraded sandbox egress.*separate grants/,
    "v3.8.7": /Responses audio and video_read separately from Chat.*Helium PDF.*Decision 2/,
    "v3.8.8": /effective context size.*persistent prompt cache.*sampling defaults.*Unknown cache/,
    "v3.8.9": /bounded open-loop arrivals.*native Ollama done independently of SSE.*premature EOF.*exact Ollama tags.*W11/,
    "v3.9.0": /exported logs and disk checkpoints.*deletion/,
    "v3.9.2": /mcore-bridge.*PLE\/Engram placement.*trainable parameters.*410 is terminal/,
    "v3.9.3": /webhook caller.*legacy full-access keys.*revocation.*served plugin revisions/,
  };
  for (const [version, criteria] of Object.entries(expected)) {
    const entry = RELEASE_TRAIN_MILESTONES.find((milestone) => milestone.version === version)!;
    assert.equal(entry.status, "evidence-needed");
    const unchanged = ["v3.8.4", "v3.8.6", "v3.9.0"].includes(version);
    const date = unchanged ? "2026-12-14" : reviewedAt.slice(0, 10);
    assert.ok(entry.nextSlice?.startsWith(`Planned follow-up (${date}):`), version);
    assert.match(entry.nextSlice ?? "", criteria, version);
  }
});

test("W07 remains planned and requires recovery without duplicate dispatch or losing originals", () => {
  for (const [version, criteria] of Object.entries({
    "v1.7.3": /W07.*polling fallback.*run ID without redispatch/,
    "v1.10.5": /W07.*group unknown requests.*must not retry on 429/,
    "v1.11.1": /W07.*read them back before switching.*without reclaiming original shards/,
  })) {
    const entry = RELEASE_TRAIN_MILESTONES.find(row => row.version === version)!;
    assert.equal(entry.status, "planned", version);
    assert.match(entry.nextSlice ?? "", criteria, version);
  }
});

test("research does not number releases or change the public version", async () => {
  const train = await import("@/features/experiments/release-train");
  assert.equal(train.RELEASE_TRAIN_MILESTONES.length, 420);
  assert.equal(new Set(train.RELEASE_TRAIN_MILESTONES.map(entry => entry.version)).size, 420);
  assert.equal(train.RELEASE_TRAIN_MILESTONES.at(-1)?.version, "v6.6.19");
  assert.equal(train.RELEASE_TRAIN_ACTIVE_VERSION, releaseState.activeMilestone);
  assert.equal(train.RELEASE_TRAIN_DEVELOPMENT_VERSION, releaseState.activeMilestone);
  assert.equal(readFileSync("VERSION", "utf8").trim(), releaseState.sourceVersion);
  assert.match(train.RELEASE_TRAIN_MILESTONES.find(entry => entry.version === "v3.8.8")!.nextSlice!, /failed replacement leaves the prior model usable/);
});

test("signature-only thinking is preserved locally without claiming provider account or prefix acceptance", () => {
  const assistant = { role: "assistant", content: [
    { type: "thinking", thinking: "", signature: "opaque-fixture-signature" },
    { type: "tool_use", id: "a", name: "fixture_noop", input: {} },
  ] };
  const result = { role: "user", content: [{ type: "tool_result", tool_use_id: "a", content: "fixture" }] };
  const messages = [assistant, result];
  assert.deepEqual(prepareAgentReplay(messages, { maxMessages: 1 }), messages);
  assert.equal(prepareAgentReplay(messages)[0].content[0], assistant.content[0]);
  const contract = readProviderModelContract("anthropic-claude", "claude-haiku-5-5");
  assert.equal(contract.status, "unreviewed");
});

test("current review distinguishes effective routing and protocol-specific preview features", () => {
  const records = registry.readCompetitiveSourceRegistry({ now }).records;
  const google = records.find(entry => entry.id === "gemini-models")!;
  assert.match(google.claims.join(" "), /2\.5 Pro is deprecated and now routes to 3\.8 Flash.*thought_signature/);
  assert.ok(google.modelIds.includes("gemini-3.8-live-extended-thinking"));
  assert.equal(google.stability, "mixed");
  const qwen = records.find(entry => entry.id === "qwen-agent")!;
  assert.match(qwen.claims.join(" "), /preview and nightly streams are distinct.*planned/);
  assert.match(google.claims.join(" "), /tool retrieval is preview on Interactions v1beta, not generateContent/);
  assert.ok(!qwen.url.includes("sdk-typescript"));
  assert.equal(qwen.modelIds.length, 0);
  assert.match(records.find(entry => entry.id === "minimax-models")!.claims.join(" "), /service_tier is not listed here/);
});

test("effective account restrictions and protocol-list omissions do not retire existing models early", () => {
  const records = registry.readCompetitiveSourceRegistry({ now }).records;
  const kimi = records.find(entry => entry.id === "kimi-models")!;
  assert.match(kimi.claims.join(" "), /before November 1 can continue.*end-December retirement remains planned/);
  assert.equal(readProviderModelContract("kimi-api", "kimi-k2.6").status, "active");
  assert.equal(readProviderModelContract("minimax-m3", "MiniMax-M2.7").status, "active");
  assert.match(records.find(entry => entry.id === "minimax-models")!.claims.join(" "), /not global retirement/);
});

test("new acceptance criteria do not promote research into runtime or production receipts", () => {
  const next = (version: string) => RELEASE_TRAIN_MILESTONES.find(entry => entry.version === version)!.nextSlice!;
  assert.match(next("v3.8.1"), /v6\.6\.5 API-wire.*catalog observations never establish runtime acceptance/);
  assert.match(next("v3.8.3"), /owned-process cancellation.*nested-workflow stop\/resume/);
  assert.match(next("v3.8.6"), /address-pinned Hub[\s\S]*remaining media\/connector[\s\S]*not deployed enforcement/);
  assert.match(next("v3.8.7"), /unified-budget.*default synchronous.*opt-in long decode/);
  assert.match(next("v3.9.2"), /decision-task.*preview-only.*unsupported/);
  assert.match(next("v3.9.3"), /data-layer checks.*real MFA\/recovery evidence/);
});

test("effective routing differs from future pricing and host-specific model contracts", () => {
  const records = registry.readCompetitiveSourceRegistry({ now }).records;
  const claims = (id: string) => records.find(entry => entry.id === id)!.claims.join(" ");
  assert.match(claims("gemini-models"), /Argon is deprecated.*December 15, 2026 existing projects route to Carbon.*new projects cannot/);
  assert.match(claims("gemini-models"), /January 12, 2027 \(scheduled\).*Helium and Live 1 are GA.*v1beta/);
  assert.match(claims("anthropic-models"), /Messages async tools require model support.*Managed Agents async tools are opt-in beta/);
  assert.match(claims("openai-models"), /video_read.*beta persistent reasoning.*Responses/);
  assert.match(claims("minimax-models"), /M4-Highspeed.*require thinking.*max_tokens includes thinking.*off in Messages and Responses but on in Chat/);
  assert.match(claims("deepseek-models"), /deepseek-flash alias now serves DeepSeek-V4\.1-Flash-1214/);
  assert.equal(readProviderModelContract("deepseek-api", "deepseek-flash").modelVersion, "DeepSeek-V4.1-Flash");
  assert.match(claims("openai-models"), /history shut down \(HTTP 410\).*can still serve/);
  assert.match(claims("anthropic-models"), /OpenTelemetry.*out of beta.*prior revision.*image results are beta/);
  assert.match(claims("glm-models"), /GLM-5\.4.*image.*GLM-5\.3 is text-only/);
  assert.match(claims("modelscope-swift"), /mcore-bridge 1\.7\.2.*PLE\/Engram.*frozen/);
  assert.match(claims("anythingllm"), /Existing keys keep full access/);
  assert.match(claims("localai"), /background Responses can outlive.*opt-in.*staged copies by default/);
  assert.match(claims("qwen-agent"), /429.*singleAttempt.*opt-in/);
});

test("dated review links resolve from the documentation hub and roadmaps", () => {
  for (const file of ["docs/README.md",
    "docs/competitive-landscape.md", "docs/development-roadmap.md", "docs/next-10-release-train.md"]) {
    const content = readFileSync(file, "utf8");
    assert.ok(content.includes("competitive-review-2026-12-02.md"), file);
    const links = Array.from(content.matchAll(/\]\((\.{1,2}\/[^)#]+)/gu), match => path.resolve(path.dirname(file), match[1]));
    const mirrorLink = "https://www.modelscope.cn/models/haozi667788/First-LLM-Studio/file/view/master/docs/" + reportName;
    assert.ok(links.includes(path.resolve("docs", reportName)) || content.includes("](" + mirrorLink + ")"), file);
    assert.doesNotMatch(content, /api\.star-history\.com|star-history\.com\/svg/iu);
  }
  for (const report of ["docs/competitive-review-2026-09-14.md", "docs/competitive-review-2026-09-30.md", "docs/competitive-review-2026-10-12.md", "docs/competitive-review-2026-10-26.md", "docs/competitive-review-2026-11-16.md", "docs/competitive-review-2026-11-23.md", "docs/competitive-review-2026-12-02.md", "docs/competitive-review-2026-12-14.md", path.join("docs", reportName)]) {
    for (const match of readFileSync(report, "utf8").matchAll(/\]\((\.{1,2}\/[^)#]+)(?:#[^)]*)?\)/gu)) {
      assert.equal(existsSync(path.resolve(path.dirname(report), match[1])), true, match[1]);
    }
  }
  const latest = readFileSync(path.join("docs", reportName), "utf8");
  const officialDelta = latest.split("## Official Delta / 官方变化")[1].split("## Repository Reconciliation / 仓库核对")[0];
  const records = registry.readCompetitiveSourceRegistry({ now }).records;
  for (const source of ["LM Studio", "Ollama", "Open WebUI", "Jan", "AnythingLLM", "Dify",
    "Cherry Studio", "LLaMA-Factory", "ModelScope SWIFT", "LocalAI", "OpenAI", "Anthropic",
    "Google", "Qwen", "DeepSeek", "MiniMax", "Kimi", "Zhipu GLM"]) {
    const record = records.find(row => row.owner === source);
    assert.ok(record, source);
    const row = officialDelta.split("\n").find(line => line.startsWith(`| ${source} |`));
    assert.ok(row?.includes(`](${record.url})`), source);
  }
});

test("December review separates provider retirement, mode removal and mutable aliases from runtime acceptance", () => {
  const records = registry.readCompetitiveSourceRegistry({ now }).records;
  const claims = (id: string) => records.find(record => record.id === id)!.claims.join(" ");
  assert.match(claims("anthropic-models"), /retires Sonnet 4\.5.*removes Opus 4\.8 fast mode, not Opus 4\.8 itself/);
  assert.match(claims("anthropic-models"), /Bedrock Managed Agents is beta.*AWS IAM and billing/);
  assert.match(claims("gemini-models"), /introductory pricing ended.*standard rates apply December 1/);
  assert.match(claims("openai-models"), /mutable chat-latest.*healthcare.*neither establishes/);
  assert.equal(readProviderModelContract("anthropic-claude", "claude-opus-4-8").status, "active");
  // Catalog review does not secretly rewrite the runtime lifecycle table.
  assert.equal(readProviderModelContract("anthropic-claude", "claude-sonnet-4-5").status, "unreviewed");
  assert.equal(readProviderModelContract("gemini", "gemini-2.5-pro").status, "unreviewed");
});

test("December follow-ups keep routing, retry and retention evidence bounded", () => {
  const next = (v: string) => RELEASE_TRAIN_MILESTONES.find(entry => entry.version === v)!.nextSlice!;
  assert.match(next("v3.8.2"), /measured-quality eligibility.*do not copy first\/random-model routing.*Unknown price is not zero/);
  assert.match(next("v3.8.9"), /stream_options recovery must preserve the budget, caller abort and no-side-effect/);
  assert.match(next("v3.8.3"), /writer\/read-only ownership.*nightly pull-held turns are not stable/);
  assert.match(next("v3.9.0"), /Memory-off\/zero-retention.*logs, traces and worker files/);
});

test("December characterization: quality gate exists but unknown-price ceiling remains a planned gap", async () => {
  const { buildWorkloadRoutingScorecard } = await import("@/features/providers/workload-routing");
  const candidate = {
    targetId: "review-fixture", execution: "remote" as const, qualityStatus: "measured" as const,
    qualityScore: 90, sampleCount: 20, successRatePct: 100, latencyMs: 50,
    estimatedCostUsdPer1k: null, capabilities: { vision: false, tools: true, thinking: true },
  };
  const input = { workload: "chat" as const, candidates: [candidate], policy: { maxCostUsdPer1k: 0.001 } };
  const current = buildWorkloadRoutingScorecard(input);
  assert.equal(current.selectedTargetId, candidate.targetId);
  assert.equal(current.candidates[0].estimatedCostUsdPer1k, null);
  assert.equal(buildWorkloadRoutingScorecard({ ...input, candidates: [{ ...candidate, qualityStatus: "missing" }] }).selectedTargetId, null);
  assert.equal(buildWorkloadRoutingScorecard({ ...input, candidates: [{ ...candidate, estimatedCostUsdPer1k: 1 }] }).selectedTargetId, null);
  assert.match(RELEASE_TRAIN_MILESTONES.find(entry => entry.version === "v3.8.2")!.nextSlice!, /inspect missing-price behavior under a cost ceiling/);
});
