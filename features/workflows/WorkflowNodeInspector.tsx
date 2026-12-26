import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import type { WorkflowGraph, WorkflowNode } from "./graph-contract";
import { nodeIcons } from "./WorkflowGraphCanvas";
import { workflowLabel, workflowTerm, workflowCondition } from "./workflow-copy";

type Props = {
  graph: WorkflowGraph;
  node: WorkflowNode;
  onSelect: (id: string) => void;
};

export function WorkflowNodeInspector({ graph, node, onSelect }: Props) {
  const { locale } = useLocale();
  const ui = useInterfaceText();
  const tr = (value: string) => workflowTerm(value, locale);
  const routes = graph.edges.flatMap((edge, index) => {
    const upstream = edge.to === node.id;
    if (!upstream && edge.from !== node.id) return [];
    const other = graph.nodes.find((item) => item.id === (upstream ? edge.from : edge.to));
    if (!other) return [];
    return [{ other, upstream, condition: edge.condition, index }];
  });
  return (
    <div className="flow-readonly-node">
      <div className="flow-node-title" aria-live="polite">
        <span className="flow-node-emblem" data-kind={node.kind}>
          <StudioIcon name={nodeIcons[node.kind]} size={20} />
        </span>
        <div>
          <strong title={node.label}>{workflowLabel(node.label, locale)}</strong>
          <code>{node.id}</code>
        </div>
      </div>
      <dl className="flow-facts">
        <div>
          <dt>{ui("节点类型", "Kind", "節點類型", "노드 유형", "ノードの種類")}</dt>
          <dd>{tr(node.kind)}</dd>
        </div>
        <div>
          <dt>{ui("操作类型", "Side effect", "操作類型", "작업 유형", "操作の種類")}</dt>
          <dd>{tr(node.sideEffect)}</dd>
        </div>
        <div>
          <dt>{ui("恢复方式", "Resume policy", "復原方式", "복구 방식", "復旧方法")}</dt>
          <dd>{tr(node.resumePolicy)}</dd>
        </div>
      </dl>
      {routes.length > 0 && (
        <div className="flow-routes">
          {routes.map(({ other, upstream, condition, index }) => (
            <button key={index} type="button" onClick={() => onSelect(other.id)}>
              <StudioIcon name={upstream ? "left" : "right"} size={16} />
              <span>{upstream ? (ui("上游", "From", "上游", "이전 단계", "前段")) : ui("下游", "To", "下游", "다음 단계", "後段")}</span>
              <strong>{workflowLabel(other.label, locale)}</strong>
              {condition && (
                <small>
                  {ui("条件", "When", "條件", "조건", "条件")} · {workflowCondition(condition, locale)}
                </small>
              )}
            </button>
          ))}
        </div>
      )}
      <details>
        <summary>
          {ui("节点参数 (JSON)", "Config JSON", "節點參數 (JSON)", "노드 설정 (JSON)", "ノード設定 (JSON)")} · {Object.keys(node.config).length}
        </summary>
        <pre dir="ltr">{JSON.stringify(node.config, null, 2)}</pre>
      </details>
    </div>
  );
}
