import { calibrationReport } from "./review-calibration";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { getLocalAgentDataPath } from "@/lib/agent/data-dir";
import { replaceJsonFileDurably } from "@/features/persistence/durable-json-file";
import { accountRows, type UpgradeSide } from "./upgrade-accounting";
import { buildUpgradePairs } from "./upgrade-report";
import { inspectPackage, replayPrivate } from "./upgrade-portable";

const root = () => getLocalAgentDataPath("portable-upgrade-archives");
export function listPortableArchives() {
  if (!existsSync(root())) return [];
  return readdirSync(root())
    .filter((f) => /^[0-9a-f]{64}\.json$/.test(f))
    .map((f) => f.slice(0, -5));
}
type Checked = ReturnType<typeof inspectPackage>;
const labelPath = (id: string) => path.join(root(), "labels", id + ".json");
const readOnlyLabels = new Map<string, string>();
function archiveLabel(checked: Checked) {
  if (checked.kind === "private")
    return "私有复跑包 · " + checked.data.label.replace(/\s+/g, " ").trim().slice(0, 96);
  if (checked.kind === "receipt") return "脱敏逐项记录 · " + checked.data.rows.length + " 条";
  return "可分享摘要 · " + checked.data.scenarios.length + " 个场景";
}
function storeLabel(checked: Checked) {
  const file = labelPath(checked.sha256),
    label = archiveLabel(checked);
  try {
    replaceJsonFileDurably(file, { label });
  } catch {
    // Read-only archives can still be browsed without reparsing each full report on every visit.
    readOnlyLabels.set(file, label);
  }
  return label;
}
function readArchive(id: string) {
  if (!/^[0-9a-f]{64}$/.test(id)) throw new Error("归档编号有误。");
  const file = path.join(root(), id + ".json");
  if (!existsSync(file)) throw new Error("此目录找不到该归档，请重新导入文件。");
  const checked = inspectPackage(JSON.parse(readFileSync(file, "utf8")));
  if (checked.sha256 !== id) throw new Error("归档编号与文件不一致。");
  return checked;
}
export function portableArchiveCatalog() {
  const archives = listPortableArchives(),
    labels: Record<string, string> = {};
  for (const id of archives) {
    const file = labelPath(id);
    try {
      const label = readOnlyLabels.get(file) ?? JSON.parse(readFileSync(file, "utf8")).label;
      if (typeof label === "string" && label.length > 0 && label.length <= 128) {
        labels[id] = label;
        continue;
      }
    } catch {
      /* A pre-index archive needs its label derived once. */
    }
    try {
      labels[id] = storeLabel(readArchive(id));
    } catch {
      /* Keep other archives accessible. Opening this file reports its verification error. */
    }
  }
  return { archives, labels };
}
export function portableView(checked: ReturnType<typeof inspectPackage>) {
  if (checked.kind === "summary") return { ...checked, archiveLabel: archiveLabel(checked) };
  if (checked.kind === "receipt") {
    const rows = checked.data.rows;
    const side = (key: UpgradeSide) => accountRows(rows.filter(r => r.side === key)
      .map(r => ({ ...r, execution: r.execution!, grade: r.grade! })));
    const accounting = rows.every(r => r.execution && r.grade)
      ? { baseline: side("baseline"), candidate: side("candidate") } : null;
    return { ...checked, accounting, archiveLabel: archiveLabel(checked) };
  }
  const data = checked.data;
  const { input } = data;
  const pairs = buildUpgradePairs(input);
  const reviews = new Map(data.votes.map(v => [v.pairId, v.check]));
  const byId = new Map(input.log.personalCaseSnapshot.map((c) => [c.caseId, c]));
  return {
    kind: checked.kind,
    sha256: checked.sha256,
    archiveLabel: archiveLabel(checked),
    label: data.label,
    seed: data.seed,
    settings: { contextWindow: data.contextWindow, maxTokens: data.maxTokens, thinkingMode: data.thinkingMode },
    configs: [input.baselineVariantKey, input.candidateVariantKey],
    original: data.frozenVerdicts,
    ...replayPrivate(data),
    calibration: calibrationReport(pairs, data.votes),
    answers: pairs.map((p) => ({
      review: p.language ? reviews.get(p.id) : undefined,
      pairId: p.id,
      caseId: p.caseId,
      prompt: p.prompt,
      round: p.round,
      rule: byId.get(p.caseId)?.jsonRule,
      choice: byId.get(p.caseId)?.choiceRule,
      baseline: p.baseline?.outputText,
      candidate: p.candidate?.outputText,
    })),
    taskPack: {
      label: data.label,
      ...(data.scope && {scope: data.scope}),
      cases: input.cases.map((c) => {
        const snap = byId.get(c.caseId)!;
        return {
          caseId: c.caseId,
          ...(c.localOnly && { localOnly: true as const }),
          sourceGroupId: c.sourceGroupId,
          prompt: c.prompt,
          scenario: c.scenario,
          source: snap.source,
          stratum: c.stratum,
          ...(c.language && { language:c.language }),
          critical: c.critical,
          previousRun: {holdout: c.holdout, ...(c.regressionId && {regressionId:c.regressionId})},
          contextProbe: c.contextProbe ?? snap.contextProbe,
          choiceRule: snap.choiceRule,
          jsonRule: snap.jsonRule,
        };
      }),
    },
  };
}
export function importPortable(value: unknown) {
  const checked = inspectPackage(value);
  const file = path.join(root(), checked.sha256 + ".json");
  const view = portableView(checked);
  if (!existsSync(file)) replaceJsonFileDurably(file, value);
  if (!existsSync(labelPath(checked.sha256))) storeLabel(checked);
  return view;
}
export function reopenPortable(id: string) {
  return portableView(readArchive(id));
}
