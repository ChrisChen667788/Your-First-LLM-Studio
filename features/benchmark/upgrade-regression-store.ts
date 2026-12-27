import { restrictedTask } from "./private-scope";
import { createHash } from "node:crypto";
import { getLocalAgentDataPath } from "@/lib/agent/data-dir";
import { readJsonFileDurably, updateJsonFileDurably } from "@/features/persistence/durable-json-file";
import { scoreChoice } from "@/lib/agent/benchmark-choice";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { parseUpgradeScope, sameRegressionMaterial, sameUpgradeScope, type RegressionObservation, type StoredRegression, type UpgradeScope } from "./upgrade-regression-types";
import type { UpgradePoolCase } from "./upgrade-planner";

const path = () => getLocalAgentDataPath("benchmark-regressions-v1.json");
const empty = (): StoredRegression[] => [];
export const readRegressions = () => readJsonFileDurably<StoredRegression[]>(path(), empty, Array.isArray);
export const regressionCatalog = () =>
  readRegressions().map(({ id, item, active, scope }) => ({ id, item, active, scope }));

export function assignRegression(id: string, value: unknown) {
  const scope = parseUpgradeScope(value);
  updateJsonFileDurably<StoredRegression[]>(path(), empty, (rows) => {
    const entry = rows.find((row) => row.id === id);
    if (!entry) throw new Error("找不到待归属的错例。");
    if (entry.scope && !sameUpgradeScope(entry.scope, scope)) throw new Error("此错例已归属其他题包，请刷新。");
    if (rows.some(row => row !== entry && sameUpgradeScope(row.scope, scope) && sameRegressionMaterial(row.item, entry.item)))
      throw new Error("当前题包已有同一错例，请保留原收录记录。");
    entry.scope = scope;
    return rows;
  }, Array.isArray);
}
export function changeRegression(id: string, active: boolean) {
  updateJsonFileDurably<StoredRegression[]>(
    path(),
    empty,
    (rows) => {
      const found = rows.find((r) => r.id === id);
      if (!found) throw new Error("找不到该错例。");
      found.active = active;
      return rows;
    },
    Array.isArray,
  );
}
export function storeRegression(item: UpgradePoolCase, observation: Omit<RegressionObservation, "at">, owner?: UpgradeScope) {
  const scope = owner && parseUpgradeScope(owner);
  const key = JSON.stringify([scope, item.scenario, item.sourceGroupId, item.prompt, item.jsonRule ?? item.choiceRule ?? null,
    ...(item.language ? [item.language] : []), ...(item.contextProbe ? [item.contextProbe] : [])]);
  let id = createHash("sha256").update(key).digest("hex");
  updateJsonFileDurably<StoredRegression[]>(
    path(),
    empty,
    (rows) => {
      // A repeat import of an assigned legacy observation should keep its original id and ownership.
      let entry = rows.find((r) => sameRegressionMaterial(item, r.item) &&
        (sameUpgradeScope(r.scope, scope) || (!scope && (!r.scope || r.observations.some(o =>
          o.origin === observation.origin && o.runId === observation.runId && o.targetId === observation.targetId)))));
      if (!entry) {
        if (rows.some(row=>row.id === id)) id = createHash("sha256").update(key + observation.runId).digest("hex");
        entry = { id, active: true, scope, item: { ...item, critical: true }, observations: [] };
        rows.push(entry);
      }
      if (restrictedTask(item)) entry.item.localOnly = true;
      id = entry.id;
      const exists = entry.observations.some(
        (r) =>
          r.origin === observation.origin &&
          r.runId === observation.runId &&
          r.targetId === observation.targetId &&
          r.round === observation.round &&
          r.output === observation.output,
      );
      if (!exists) entry.observations.push({ ...observation, at: new Date().toISOString() });
      return rows;
    },
    Array.isArray,
  );
  const review = item.jsonRule ? evaluatePersonalJson(observation.output, item.jsonRule, id)
    : item.choiceRule ? scoreChoice(observation.output, item.choiceRule, id) : null;
  const saved = readRegressions().find((r) => r.id === id);
  return { id, inferredCalls: 0, review, active: saved?.active, scope: saved?.scope };
}
