"use client";

import { useState } from "react";
import { deploymentScopeDiff } from "./deployment-policy";
import type { WorkflowGraph } from "./graph-contract";

type Revision = {
  graph: WorkflowGraph;
  graphDigest: string;
  revision: number;
  deploymentSlug?: string;
};

export function WorkflowDeploymentControl({ active, sources, en, onSwitch, disabled }: {
  active: Revision;
  sources: Revision[];
  en: boolean;
  disabled: boolean;
  onSwitch: (body: Record<string, unknown>) => void;
}) {
  const [key, setKey] = useState("");
  const [slug, setSlug] = useState("");
  const t = (zh: string, english: string) => en ? english : zh;
  const current = sources.find((entry) => entry.deploymentSlug === slug) || sources[0];
  if (!current) return null;
  const diff = deploymentScopeDiff(current.graph, active.graph);
  return (
    <details className="rounded-lg border border-white/10 bg-black/10 px-4 py-3 text-xs leading-5 text-slate-300">
      <summary className="cursor-pointer">
        {t("切换已有部署", "Switch existing deployment")} · {current.deploymentSlug} · v{current.graph.version} → v{active.graph.version}
        {diff.blocked && <span className="ml-2 text-amber-200">{t("权限或审批路径有变化", "Permissions or approval path changed")}</span>}
      </summary>
      <div className="mt-3 space-y-2">
        {sources.length > 1 && (
          <select aria-label={t("当前部署", "Current deployment")} className="rounded border border-white/10 bg-slate-950 px-2 py-2"
            value={current.deploymentSlug} onChange={(event) => { setSlug(event.target.value); setKey(""); }}>
            {sources.map((source) => <option key={source.deploymentSlug} value={source.deploymentSlug}>{source.deploymentSlug}</option>)}
          </select>
        )}
        <p className="break-all">
          {t("当前", "Current")} · v{current.graph.version} / r{current.revision} · {current.graphDigest.slice(0, 23)}
          <br />
          {t("目标", "Target")} · v{active.graph.version} / r{active.revision} · {active.graphDigest.slice(0, 23)}
        </p>
        {diff.removed.length > 0 && <p>{t("移除", "Removed")} · {diff.removed.join(", ")}</p>}
        {diff.changed.length > 0 && <p>{t("新增或修改", "Added or modified")} · {diff.changed.join(", ")}</p>}
        {diff.pathChanged && <p>{t("审批节点或执行路径有变化。", "Approval controls or paths have changed.")}</p>}
        {diff.blocked ? <p className="text-amber-200">{t("请核对连接器和审批范围。当前版本无法直接替换此部署。", "Check connector and approval scope before switching.")}</p> : (
          <>
            <p>{t("未发现新增连接器或扩大的权限。切换后，调用方需使用目标版本的密钥。", "No new connector or additional permission detected. Clients will need a key for the target version.")}</p>
            <div className="flex flex-wrap gap-2">
              <input type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)}
                aria-label={t("目标版本调用密钥", "Target invocation key")} placeholder={t("目标版本调用密钥", "Target invocation key")}
                className="min-w-0 rounded border border-white/10 bg-black/25 px-3 py-2" />
              <button type="button" disabled={disabled || !key.trim()} className="rounded border border-cyan-300/30 px-3 py-2 text-cyan-100 disabled:opacity-40"
                onClick={() => {
                  if (!window.confirm(t(`将 ${current.deploymentSlug} 切换到 v${active.graph.version}？`, `Switch ${current.deploymentSlug} to v${active.graph.version}?`))) return;
                  onSwitch({
                    action: "switch-deployment", deploymentSlug: current.deploymentSlug, graphId: active.graph.id,
                    graphVersion: active.graph.version, expectedRevision: active.revision, expectedDigest: active.graphDigest,
                    sourceDigest: current.graphDigest, sourceRevision: current.revision, targetKey: key.trim(),
                  });
                  setKey("");
                }}>{active.graph.version < current.graph.version ? t("回滚部署", "Roll back") : t("切换部署", "Switch deployment")}</button>
            </div>
          </>
        )}
      </div>
    </details>
  );
}
