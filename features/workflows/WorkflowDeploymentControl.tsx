"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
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
  const ui = useInterfaceText();
  const [key, setKey] = useState("");
  const [slug, setSlug] = useState("");
  const t = (zh: string, english: string) => en ? english : zh;
  const current = sources.find((entry) => entry.deploymentSlug === slug) || sources[0];
  if (!current) return null;
  const diff = deploymentScopeDiff(current.graph, active.graph);
  return (
    <details className="rounded-lg border border-white/10 bg-black/10 px-4 py-3 text-xs leading-5 text-slate-300">
      <summary className="cursor-pointer">
        {ui("切换已有部署", "Switch existing deployment", "切換已有部署", "기존 배포 전환", "既存のデプロイを切り替え")} · {current.deploymentSlug} · v{current.graph.version} → v{active.graph.version}
        {diff.blocked && <span className="ml-2 text-amber-200">{ui("权限或审批路径有变化", "Permissions or approval path changed", "權限或審批路徑有變化", "권한 또는 승인 경로 변경됨", "権限または承認経路に変更あり")}</span>}
      </summary>
      <div className="mt-3 space-y-2">
        {sources.length > 1 && (
          <select aria-label={ui("当前部署", "Current deployment", "當前部署", "현재 배포", "現在のデプロイ")} className="rounded border border-white/10 bg-slate-950 px-2 py-2"
            value={current.deploymentSlug} onChange={(event) => { setSlug(event.target.value); setKey(""); }}>
            {sources.map((source) => <option key={source.deploymentSlug} value={source.deploymentSlug}>{source.deploymentSlug}</option>)}
          </select>
        )}
        <p className="break-all">
          {ui("当前", "Current", "當前", "현재", "現在")} · v{current.graph.version} / r{current.revision} · {current.graphDigest.slice(0, 23)}
          <br />
          {ui("目标", "Target", "目標", "대상", "対象")} · v{active.graph.version} / r{active.revision} · {active.graphDigest.slice(0, 23)}
        </p>
        {diff.removed.length > 0 && <p>{ui("移除", "Removed", "移除", "제거", "削除")} · {diff.removed.join(", ")}</p>}
        {diff.changed.length > 0 && <p>{ui("新增或修改", "Added or modified", "新增或修改", "추가 또는 변경", "追加・変更")} · {diff.changed.join(", ")}</p>}
        {diff.pathChanged && <p>{ui("审批节点或执行路径有变化。", "Approval controls or paths have changed.", "審批節點或執行路徑有變化。", "승인 노드나 실행 경로가 변경되었습니다.", "承認ノードまたは実行経路が変わりました。")}</p>}
        {diff.blocked ? <p className="text-amber-200">{ui("请核对连接器和审批范围。当前版本无法直接替换此部署。", "Check connector and approval scope before switching.", "請核對連線器和審批範圍。當前版本無法直接替換此部署。", "연결과 승인 범위를 확인하세요. 이 버전으로 바로 교체할 수 없습니다.", "コネクタと承認範囲を確認してください。この版へは直接切り替えられません。")}</p> : (
          <>
            <p>{ui("未发现新增连接器或扩大的权限。切换后，调用方需使用目标版本的密钥。", "No new connector or additional permission detected. Clients will need a key for the target version.", "未發現新增連線器或擴大的權限。切換後，呼叫方需使用目標版本的密鑰。", "새 연결이나 권한 확대가 없습니다. 전환 후에는 대상 버전의 키가 필요합니다.", "コネクタの追加や権限の拡大はありません。切り替え後は対象版のキーが必要です。")}</p>
            <div className="flex flex-wrap gap-2">
              <input type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)}
                aria-label={ui("目标版本调用密钥", "Target invocation key", "目標版本呼叫密鑰", "대상 버전 호출 키", "対象版の呼び出しキー")} placeholder={ui("目标版本调用密钥", "Target invocation key", "目標版本呼叫密鑰", "대상 버전 호출 키", "対象版の呼び出しキー")}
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
                }}>{active.graph.version < current.graph.version ? ui("回滚部署", "Roll back", "回復部署", "배포 되돌리기", "デプロイを戻す") : ui("切换部署", "Switch deployment", "切換部署", "배포 전환", "デプロイを切り替え")}</button>
            </div>
          </>
        )}
      </div>
    </details>
  );
}
