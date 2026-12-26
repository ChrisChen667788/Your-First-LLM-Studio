"use client";

import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { StudioIcon, type StudioIconName } from "@/components/layout/StudioIcon";
import { NODE_WIDTH, NODE_HEIGHT, connectNodes, adjacentNode } from "./canvas-geometry";
import { workflowLabel, workflowTerm, workflowCondition } from "./workflow-copy";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNodeKind,
  WorkflowNodePosition,
} from "@/features/workflows/graph-contract";

type Props = {
  graph: WorkflowGraph;
  selectedNodeId: string;
  currentNodeId?: string;
  completedNodeIds: string[];
  breakpointNodeIds: Set<string>;
  editable: boolean;
  selectionLocked?: boolean;
  pending?: boolean;
  onSelectNode: (nodeId: string) => void;
  onMoveNode: (nodeId: string, position: WorkflowNodePosition) => void;
  onRemoveEdge: (edge: WorkflowEdge) => void;
};

function positionFor(index: number, position?: WorkflowNodePosition) {
  return position || { x: 36 + (index % 5) * 204, y: 54 + Math.floor(index / 5) * 142 };
}

export const nodeIcons: Record<WorkflowNodeKind, StudioIconName> = {
  input: "input",
  model: "models",
  retrieval: "library",
  tool: "tool",
  guard: "branch",
  approval: "shield",
  evaluator: "scan",
  output: "output",
};

// Only wrap the built-in, read-only chains. The editor always uses saved coordinates.
function previewPositions(graph: WorkflowGraph, viewport: number, editable: boolean) {
  const { nodes, edges } = graph;
  const isChain =
    !editable &&
    graph.version === 1 &&
    (graph.id === "agent-protected-tool-resume" || graph.id === "retrieval-grounded-answer") &&
    nodes.length > 1 &&
    edges.length === nodes.length - 1 &&
    edges.every((e, i) => e.from === nodes[i].id && e.to === nodes[i + 1].id);
  if (!isChain || !viewport) return null;
  const cols = Math.max(
    1,
    Math.min(Math.ceil(nodes.length / 2), Math.floor((viewport - 12) / (NODE_WIDTH + 36))),
  );
  const stride = Math.min(292, Math.floor(viewport / cols));
  const inset = Math.max(12, Math.floor((viewport - (cols - 1) * stride - NODE_WIDTH) / 2));
  return new Map(
    nodes.map((node, index) => {
      const row = Math.floor(index / cols);
      const col = row % 2 ? cols - 1 - (index % cols) : index % cols;
      return [node.id, { x: inset + stride * col, y: 38 + row * 164 }];
    }),
  );
}

export function WorkflowGraphCanvas({
  graph,
  selectedNodeId,
  currentNodeId,
  completedNodeIds,
  breakpointNodeIds,
  editable,
  selectionLocked = false,
  pending = false,
  onSelectNode,
  onMoveNode,
  onRemoveEdge,
}: Props) {
  const ui = useInterfaceText();
  const { locale } = useLocale();
  const tr = (value: string) => workflowTerm(value, locale);
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null);
  const [maxHeight, setMaxHeight] = useState(0);
  const [moving, setMoving] = useState<{ id: string; point: WorkflowNodePosition } | null>(null);
  const drag = useRef<{
    id?: string;
    x: number;
    y: number;
    start: WorkflowNodePosition;
    moved: boolean;
  } | null>(null);
  const ignoreClick = useRef(false);
  const [panning, setPanning] = useState(false);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const observer = new ResizeObserver(() => setViewportWidth(viewport.clientWidth));
    observer.observe(viewport);
    const measureHeight = () => setMaxHeight(Math.max(180, Math.floor(window.innerHeight * 0.65) - 3));
    measureHeight();
    window.addEventListener("resize", measureHeight);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measureHeight);
    };
  }, []);
  const preview = useMemo(
    () => previewPositions(graph, viewportWidth, editable),
    [graph, viewportWidth, editable],
  );
  const saved = useMemo(
    () => preview ?? new Map(graph.nodes.map((node, index) => [node.id, positionFor(index, node.position)])),
    [graph.nodes, preview],
  );
  const positions = moving ? new Map(saved).set(moving.id, moving.point) : saved;
  const width = preview
    ? Math.max(viewportWidth, NODE_WIDTH + 24)
    : Math.max(520, ...[...saved.values()].map((position) => position.x + NODE_WIDTH + 52));
  const height = Math.max(
    310,
    ...[...saved.values()].map((position) => position.y + NODE_HEIGHT + (preview ? 38 : 72)),
  );
  const fit = Math.min(1, (viewportWidth || width) / width, maxHeight ? (maxHeight - 2) / height : 1);
  const scale = zoom === null ? (preview ? 1 : Math.max(0.85, fit)) : zoom || fit;
  const nodeIndex = graph.nodes.findIndex((n) => n.id === selectedNodeId);
  const stepZoom = (by: number) => setZoom(Math.min(1.5, Math.max(0.25, Math.round((scale + by) * 10) / 10)));
  const focusNode = useCallback(
    (id: string, factor = scale) => {
      const point = positions.get(id);
      const viewport = viewportRef.current;
      if (!point || !viewport) return;
      viewport.scrollTo({
        left: (point.x + NODE_WIDTH / 2) * factor - viewport.clientWidth / 2,
        top: (point.y + NODE_HEIGHT / 2) * factor - viewport.clientHeight / 2,
      });
    },
    [scale, positions],
  );

  const frameSelected = () => {
    setZoom(1);
    viewportRef.current
      ?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
      ?.focus({ preventScroll: true });
    focusNode(selectedNodeId, 1);
  };
  const previousScale = useRef(0);
  const previousNode = useRef("");
  const previousWidth = useRef(0);
  useEffect(() => {
    if (
      scale === previousScale.current &&
      selectedNodeId === previousNode.current &&
      viewportWidth === previousWidth.current
    )
      return;
    previousNode.current = selectedNodeId;
    previousWidth.current = viewportWidth;
    previousScale.current = scale;
    focusNode(selectedNodeId, scale);
  }, [scale, selectedNodeId, focusNode, viewportWidth]);

  return (
    <>
      <div className="flow-controls">
        <div className="flow-locate">
          <select
            aria-label={ui("定位节点", "Locate node", "定位節點", "노드 찾기", "ノードを表示")}
            disabled={selectionLocked}
            value={selectedNodeId}
            onChange={(event) => {
              onSelectNode(event.target.value);
              focusNode(event.target.value);
            }}
          >
            {graph.nodes.map((node, i) => (
              <option key={node.id} value={node.id}>
                {i + 1}. {workflowLabel(node.label, locale)}
              </option>
            ))}
          </select>
          <button
            className="flow-frame"
            type="button"
            onClick={frameSelected}
            title={ui("聚焦选中节点 (F)", "Focus selected node (F)", "聚焦選中節點 (F)", "선택 노드에 맞추기 (F)", "選択ノードに合わせる (F)")}
            aria-label={ui("聚焦选中节点", "Focus selected node", "聚焦選中節點", "선택 노드에 맞추기", "選択ノードに合わせる")}
          >
            <StudioIcon name="scan" size={16} />
          </button>
        </div>
        <div>
          <button type="button" onClick={() => setZoom(0)}>
            <StudioIcon name="fit" size={15} />
            {ui("适应画布", "Fit", "適應畫布", "화면에 맞추기", "全体を表示")}
          </button>
          <button
            type="button"
            onClick={() => stepZoom(-0.1)}
            aria-label={ui("缩小", "Zoom out", "縮小", "축소", "縮小")}
            disabled={scale <= 0.25}
          >
            <StudioIcon name="minus" size={16} />
          </button>
          <button type="button" onClick={() => setZoom(1)} title={ui("恢复 100%", "Reset to 100%", "復原 100%", "100%로 복원", "100% に戻す")}>
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            onClick={() => stepZoom(0.1)}
            aria-label={ui("放大", "Zoom in", "放大", "확대", "拡大")}
            disabled={scale >= 1.5}
          >
            <StudioIcon name="plus" size={16} />
          </button>
        </div>
      </div>
      {selectionLocked && (
        <p role="status" className="mb-3 text-sm text-amber-300">
          {ui("修正节点设置中的 JSON 后即可切换节点。", "Fix the JSON in Node settings to switch nodes.", "修正節點設定中的 JSON 後即可切換節點。", "노드 설정에서 JSON을 수정한 후 노드를 전환하세요.", "設定の JSON を修正してから別のノードに切り替えてください。")}
        </p>
      )}
      <div
        ref={viewportRef}
        className="relative overflow-auto rounded-lg border border-white/10 bg-slate-950"
        style={{ maxHeight: maxHeight || "65vh" }}
        data-workflow-canvas
        data-panning={panning}
        data-can-pan={width * scale > viewportWidth || height * scale > maxHeight}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          ignoreClick.current = false;
          const viewport = event.currentTarget;
          const target = (event.target as Element).closest<HTMLElement>("[data-node-id]");
          const id = target?.dataset.nodeId;
          if (id && (!editable || pending || selectionLocked)) return;
          if (
            !target &&
            (event.pointerType === "touch" ||
              (viewport.scrollWidth <= viewport.clientWidth &&
                viewport.scrollHeight <= viewport.clientHeight))
          )
            return;
          const start = id ? positions.get(id) : { x: viewport.scrollLeft, y: viewport.scrollTop };
          if (!start) return;
          drag.current = { id, start, x: event.clientX, y: event.clientY, moved: false };
          (target || viewport).setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const gesture = drag.current;
          if (!event.isPrimary || !gesture) return;
          const dx = event.clientX - gesture.x,
            dy = event.clientY - gesture.y;
          if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
          gesture.moved = true;
          const { start, id } = gesture;
          if (id) {
            const point = {
              x: Math.max(12, Math.min(width - NODE_WIDTH - 12, Math.round(start.x + dx / scale))),
              y: Math.max(12, Math.min(height - NODE_HEIGHT - 12, Math.round(start.y + dy / scale))),
            };
            setMoving({ id, point });
          } else {
            setPanning(true);
            event.currentTarget.scrollTo(start.x - dx, start.y - dy);
          }
        }}
        onPointerUp={(event) => {
          const gesture = drag.current;
          if (!event.isPrimary || !gesture) return;
          drag.current = null;
          setPanning(false);
          if (gesture.id && gesture.moved && moving) {
            ignoreClick.current = true;
            if (editable && !selectionLocked && !pending) {
              onMoveNode(gesture.id, moving.point);
              onSelectNode(gesture.id);
            }
          }
          setMoving(null);
        }}
        onLostPointerCapture={() => {
          drag.current = null;
          setPanning(false);
          setMoving(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && drag.current) {
            ignoreClick.current = true;
            drag.current = null;
            setPanning(false);
            setMoving(null);
          }
        }}
      >
        <div
          className="flow-plane relative overflow-hidden"
          style={{ width: width * scale, height: height * scale }}
        >
          <div
            className="relative"
            style={{ width, height, transform: "scale(" + scale + ")", transformOrigin: "top left" }}
          >
            <svg
              className="pointer-events-none absolute inset-0"
              width={width}
              height={height}
              aria-hidden="true"
            >
              {graph.edges.map((edge, index) => {
                const from = positions.get(edge.from);
                const to = positions.get(edge.to);
                if (!from || !to) return null;
                const { path, x1, y1, x2, y2, rotation, vertical } = connectNodes(from, to);
                const linked = edge.from === selectedNodeId || edge.to === selectedNodeId;
                const title = edge.condition ? workflowCondition(edge.condition, locale) : "";
                const space = Math.abs(x1 - x2);
                const showCondition = title && !vertical && space > Math.max(66, title.length * 12 + 16);
                return (
                  <g key={`${edge.from}-${edge.to}-${index}`} className="flow-edge" data-linked={linked}>
                    <path d={path} fill="none" stroke="currentColor" strokeWidth={linked ? 2 : 1.5} />
                    <circle
                      cx={x1}
                      cy={y1}
                      r="3"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      fill="var(--paper)"
                    />
                    <path
                      transform={`translate(${x2} ${y2}) rotate(${rotation})`}
                      d="M-5 -3.5 0 0 -5 3.5"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      fill="none"
                    />
                    {showCondition && (
                      <text
                        x={(x1 + x2) / 2}
                        y={(y1 + y2) / 2 - 9}
                        textAnchor="middle"
                        fill="var(--quiet)"
                        fontSize="11"
                      >
                        {title}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
            {graph.nodes.map((node, index) => {
              const position = positions.get(node.id) as WorkflowNodePosition;
              const selected = selectedNodeId === node.id;
              const current = currentNodeId === node.id;
              const completed = completedNodeIds.includes(node.id);
              const breakpoint = breakpointNodeIds.has(node.id);
              return (
                <button
                  key={node.id}
                  type="button"
                  title={workflowLabel(node.label, locale)}
                  data-node-kind={node.kind}
                  aria-disabled={selectionLocked && !selected}
                  onKeyDown={(event) => {
                    if (event.ctrlKey || event.metaKey || event.altKey || drag.current) return;
                    const key = event.key;
                    if (key.toLowerCase() === "f") {
                      event.preventDefault();
                      frameSelected();
                      return;
                    }
                    if (key === "0") {
                      event.preventDefault();
                      setZoom(0);
                      return;
                    }
                    if (key === "+" || key === "=" || key === "-") {
                      event.preventDefault();
                      stepZoom(key === "-" ? -0.1 : 0.1);
                      return;
                    }
                    if (selectionLocked) return;
                    const direction = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key);
                    if (!direction && key !== "Home" && key !== "End") return;
                    event.preventDefault();
                    if (event.shiftKey) {
                      if (!editable || pending || !direction) return;
                      const delta = key === "ArrowDown" || key === "ArrowRight" ? 8 : -8;
                      const point = { ...position };
                      point[key === "ArrowRight" || key === "ArrowLeft" ? "x" : "y"] += delta;
                      onMoveNode(node.id, point);
                      requestAnimationFrame(
                        () =>
                          event.target instanceof Element &&
                          event.target.scrollIntoView({ block: "nearest", inline: "nearest" }),
                      );
                      return;
                    }
                    const target =
                      key === "Home"
                        ? 0
                        : key === "End"
                          ? graph.nodes.length - 1
                          : adjacentNode([...positions.values()], index, key);
                    const next = graph.nodes[target];
                    if (!next) return;
                    event.preventDefault();
                    onSelectNode(next.id);
                    viewportRef.current
                      ?.querySelectorAll<HTMLButtonElement>("button[data-node-kind]")
                      [target]?.focus({ preventScroll: true });
                    focusNode(next.id);
                  }}
                  aria-pressed={selected}
                  data-node-id={node.id}
                  data-editable={editable && !selectionLocked && !pending}
                  data-moving={moving?.id === node.id}
                  onClick={(event) => {
                    if (ignoreClick.current && event.detail) {
                      ignoreClick.current = false;
                      return;
                    }
                    if (!selectionLocked) onSelectNode(node.id);
                  }}
                  className={`absolute flex h-24 w-[168px] flex-col justify-between rounded-lg border p-3 text-left transition ${selected ? "ring-2 ring-cyan-300/80" : "hover:border-white/40"} ${current ? "border-cyan-200 bg-cyan-300/15" : "border-white/15 bg-slate-950/95"}`}
                  style={{ left: position.x, top: position.y, height: NODE_HEIGHT, width: NODE_WIDTH }}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="node-kind">
                      <StudioIcon name={nodeIcons[node.kind]} size={16} />
                      {tr(node.kind)}
                    </span>
                    <i className="node-sequence">{String(index + 1).padStart(2, "0")}</i>
                    <span
                      data-state={
                        breakpoint ? "breakpoint" : completed ? "completed" : current ? "current" : "idle"
                      }
                      role="img"
                      aria-label={tr(
                        breakpoint ? "breakpoint" : completed ? "completed" : current ? "current" : "idle",
                      )}
                    />
                  </span>
                  <span className="node-label text-sm font-semibold text-white">
                    {workflowLabel(node.label, locale)}
                  </span>
                  <span className="flow-policy">{tr(node.resumePolicy)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
      <details className="flow-tips">
        <summary>{ui("画布操作", "Canvas controls", "畫布操作", "캔버스 조작", "キャンバス操作")}</summary>
        <dl>
          <div>
            <dt>{ui("选择节点", "Select a node", "選擇節點", "노드 선택", "ノードを選択")}</dt>
            <dd>
              <kbd>← ↑ ↓ →</kbd>
            </dd>
          </div>
          <div>
            <dt>{ui("首个 / 末个节点", "First / last node", "首個 / 末個節點", "처음 / 마지막 노드", "先頭 / 末尾")}</dt>
            <dd>
              <kbd>Home</kbd> <kbd>End</kbd>
            </dd>
          </div>
          <div>
            <dt>{ui("缩放 / 全图", "Zoom / fit", "縮放 / 全圖", "확대·축소 / 전체 보기", "拡大縮小 / 全体表示")}</dt>
            <dd>
              <kbd>−</kbd> <kbd>+</kbd> <kbd>0</kbd>
            </dd>
          </div>
          <div>
            <dt>{ui("聚焦选中节点", "Focus selection", "聚焦選中節點", "선택 노드에 맞추기", "選択ノードに合わせる")}</dt>
            <dd>
              <kbd>F</kbd>
            </dd>
          </div>
          {editable && (
            <div>
              <dt>{ui("移动节点", "Move node", "移動節點", "노드 이동", "ノードを移動")}</dt>
              <dd>
                <kbd>Shift</kbd> + <kbd>← ↑ ↓ →</kbd>
              </dd>
            </div>
          )}
        </dl>
        <p>
          {ui("聚焦节点后可用快捷键。放大后拖动画布空白处可平移。", "Use shortcuts on a focused node. Drag empty space to pan a larger graph.", "聚焦節點後可用快捷鍵。放大後拖動畫布空白處可平移。", "노드에 초점을 맞추면 단축키를 쓸 수 있습니다. 확대 후 빈 공간을 드래그해 이동하세요.", "ノードにフォーカスするとキー操作が使えます。拡大後は余白をドラッグして移動できます。")}
        </p>
      </details>
      {nodeIndex >= 0 && (
        <div className="flow-inspector">
          <div role="status">
            <strong>{workflowLabel(graph.nodes[nodeIndex].label, locale)}</strong>
            <code>{selectedNodeId}</code>
            {graph.edges
              .filter((e) => e.from === selectedNodeId && e.condition)
              .map((e) => (
                <span key={e.to + e.condition} className="flow-condition">
                  {ui("条件", "When", "條件", "조건", "条件")} · {workflowCondition(e.condition!, locale)}
                </span>
              ))}
          </div>
          <div className="flow-pager">
            <button
              type="button"
              aria-label={ui("上一个节点", "Previous node", "上一個節點", "이전 노드", "前のノード")}
              disabled={selectionLocked || nodeIndex === 0}
              onClick={() => onSelectNode(graph.nodes[nodeIndex - 1].id)}
            >
              <StudioIcon name="left" size={16} />
            </button>
            {nodeIndex + 1} / {graph.nodes.length}
            <button
              type="button"
              aria-label={ui("下一个节点", "Next node", "下一個節點", "다음 노드", "次のノード")}
              disabled={selectionLocked || nodeIndex === graph.nodes.length - 1}
              onClick={() => onSelectNode(graph.nodes[nodeIndex + 1].id)}
            >
              <StudioIcon name="right" size={16} />
            </button>
          </div>
        </div>
      )}
      {editable && graph.edges.length ? (
        <details className="mt-3 text-sm">
          <summary>
            {ui("编辑连线", "Edit connections", "編輯連線", "연결 편집", "接続を編集")} · {graph.edges.length}
          </summary>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {graph.edges.map((edge) => (
              <button
                key={`${edge.from}-${edge.to}-${edge.condition || "default"}`}
                type="button"
                onClick={() => onRemoveEdge(edge)}
                className="inline-flex items-center gap-1 pointer-events-auto border border-white/10 bg-slate-950/90 px-2 py-1 text-[10px] text-slate-400 hover:border-rose-300/40 hover:text-rose-100"
                title={ui("删除连线", "Remove connection", "刪除連線", "연결 삭제", "接続を削除")}
                aria-label={`${ui("删除连线", "Remove connection", "刪除連線", "연결 삭제", "接続を削除")} ${edge.from} → ${edge.to} ${edge.condition || ""}`}
              >
                {edge.from} <StudioIcon name="arrow" size={15} /> {edge.to}
                {edge.condition ? ` · ${workflowCondition(edge.condition, locale)}` : ""}{" "}
                <StudioIcon name="close" size={14} />
              </button>
            ))}
          </div>
        </details>
      ) : null}
    </>
  );
}
