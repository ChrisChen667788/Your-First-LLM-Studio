"use client";

import { workflowText } from "./workflow-copy";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { StudioSurface } from "@/components/layout/StudioPageShell";
import {
  addWorkflowEdge,
  addWorkflowNode,
  moveWorkflowNode,
  removeWorkflowEdge,
  removeWorkflowNode,
  updateWorkflowNode,
  WORKFLOW_NODE_PALETTE,
} from "@/features/workflows/editor-state";
import { diffWorkflowGraphs } from "@/features/workflows/graph-diff";
import {
  validateWorkflowGraph,
  type WorkflowEdge,
  type WorkflowGraph,
  type WorkflowNode,
  type WorkflowNodeKind,
} from "@/features/workflows/graph-contract";
import { WorkflowGraphCanvas } from "@/features/workflows/WorkflowGraphCanvas";
import { WorkflowDeploymentControl } from "./WorkflowDeploymentControl";
import { WorkflowDebuggerClosurePanel } from "@/features/workflows/WorkflowDebuggerClosurePanel";

type Execution = {
  id: string;
  graphId: string;
  graphVersion: number;
  status: string;
  currentNodeId: string;
  completedNodeIds: string[];
  graphDigest?: string;
  updatedAt: string;
  deployment?: { slug: string; revision: number };
  resumedFrom?: string;
  events: Array<{ type: string; at: string; nodeId?: string }>;
};
type GraphRecord = {
  graph: WorkflowGraph;
  graphDigest: string;
  state: "draft" | "published" | "retired";
  revision: number;
  deploymentSlug?: string;
  priorDeploymentSlug?: string;
  updatedAt: string;
};
type Payload = {
  ok: true;
  executionStore: { executions: Execution[] };
  breakpointStore: { breakpoints: Array<{ graphId: string; graphVersion: number; nodeId: string; enabled: boolean }> };
  graphRegistry: { records: GraphRecord[]; totals: { drafts: number; published: number; deployments: number } };
};
type Promotion = {
  localStatus: "pass" | "evidence-needed";
  productionStatus: "blocked" | "pass";
  summary: string;
  localBlockers: string[];
  productionBlockers: string[];
  latestAcceptance?: { id: string; generatedAt: string; reportDigest: string; checks: Record<string, boolean> } | null;
};

function parseConfig(text: string): WorkflowNode["config"] | null {
  try {
    const value = JSON.parse(text);
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const valid = Object.values(value).every(
      (item) => typeof item === "string" || typeof item === "boolean" || Number.isFinite(item),
    );
    return valid ? value : null;
  } catch {
    return null;
  }
}

function statusTone(status: string) {
  if (status === "completed" || status === "pass") return "border-emerald-300/30 bg-emerald-400/10 text-emerald-100";
  if (status === "failed" || status === "rejected" || status === "blocked")
    return "border-rose-300/30 bg-rose-400/10 text-rose-100";
  if (status.includes("paused") || status.includes("waiting") || status.includes("evidence"))
    return "border-amber-300/30 bg-amber-400/10 text-amber-100";
  return "border-cyan-300/30 bg-cyan-400/10 text-cyan-100";
}

function recordKey(record: GraphRecord) {
  return `${record.graph.id}@${record.graph.version}`;
}

export function WorkflowStudioShell() {
  const { locale } = useLocale();
  const en = locale.startsWith("en");
  const tr = (value: string) => workflowText(value, en);
  const t = (zh: string, english: string) => (en ? english : zh);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [promotion, setPromotion] = useState<Promotion | null>(null);
  const [activeKey, setActiveKey] = useState("");
  const [graph, setGraph] = useState<WorkflowGraph | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState("");
  const [input, setInput] = useState("");
  const [runId, setRunId] = useState("");
  const [failureId, setFailureId] = useState("");
  const [receipt, setReceipt] = useState({ run: "", ref: "" });
  const [edgeTarget, setEdgeTarget] = useState("");
  const [edgeCondition, setEdgeCondition] = useState("");
  const [configEdit, setConfigEdit] = useState<string | null>(null);
  const [copiedEndpoint, setCopiedEndpoint] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (preferredKey?: string, run?: string) => {
      const [workflowResponse, promotionResponse] = await Promise.all([
        fetch("/api/workflows", { cache: "no-store" }),
        fetch("/api/workflows/promotion", { cache: "no-store" }),
      ]);
      const workflow = (await workflowResponse.json()) as Payload & { error?: string };
      const nextPromotion = (await promotionResponse.json()) as Promotion & { error?: string };
      if (!workflowResponse.ok || !workflow.ok) throw new Error(workflow.error || "Workflow registry could not be loaded.");
      if (!promotionResponse.ok) throw new Error(nextPromotion.error || "Workflow promotion evidence could not be loaded.");
      setPayload(workflow);
      setPromotion(nextPromotion);
      const target = workflow.executionStore.executions.find((entry) => entry.id === run);
      if (target) setRunId(target.id);
      const requested = preferredKey || activeKey;
      const selectedRecord =
        workflow.graphRegistry.records.find((record) => target && target.graphDigest === record.graphDigest) ||
        workflow.graphRegistry.records.find((record) => recordKey(record) === requested) ||
        workflow.graphRegistry.records.find((record) => record.state === "draft") ||
        workflow.graphRegistry.records.find((record) => record.state === "published") ||
        workflow.graphRegistry.records[0];
      if (selectedRecord) {
        setActiveKey(recordKey(selectedRecord));
        setGraph(selectedRecord.graph);
        setSelectedNodeId((current) =>
          target && target.graphDigest === selectedRecord.graphDigest ? target.currentNodeId :
          selectedRecord.graph.nodes.some((node) => node.id === current)
            ? current
            : selectedRecord.graph.nodes[0]?.id || "",
        );
      }
    },
    [activeKey],
  );

  useEffect(() => {
    void load().catch((caught) => setError(caught instanceof Error ? caught.message : "Load failed."));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const activeRecord = useMemo(
    () => payload?.graphRegistry.records.find((record) => recordKey(record) === activeKey) || null,
    [activeKey, payload],
  );
  const editable = activeRecord?.state === "draft";
  const runs = payload?.executionStore.executions || [];
  const failures = runs.filter((entry) => entry.status === "failed");
  const failure = failures.find((entry) => entry.id === failureId) || failures[0];
  const matchesActive = (entry: Execution) => activeRecord && entry.graphId === activeRecord.graph.id &&
    entry.graphVersion === activeRecord.graph.version && entry.graphDigest === activeRecord.graphDigest;
  const requestedRun = runs.find((entry) => entry.id === runId);
  const execution = requestedRun && matchesActive(requestedRun) ? requestedRun : runs.find(matchesActive);
  const debuggerExecutionId = requestedRun?.id || execution?.id;
  const currentNode = graph?.nodes.find((entry) => entry.id === execution?.currentNodeId);
  const protectedStep = execution?.status === "running" && (currentNode?.sideEffect === "write" || currentNode?.sideEffect === "external");
  const receiptId = receipt.run === execution?.id + ":" + execution?.currentNodeId ? receipt.ref.trim() : "";
  const locate = (run: Execution, scroll: boolean) => {
    const record = payload?.graphRegistry.records.find((entry) =>
      entry.graph.id === run.graphId && entry.graph.version === run.graphVersion && entry.graphDigest === run.graphDigest);
    setRunId(run.id);
    setConfigEdit(null);
    setEdgeTarget("");
    setEdgeCondition("");
    setCopiedEndpoint("");
    setError("");
    if (record) {
      setActiveKey(recordKey(record));
      setGraph(record.graph);
      setSelectedNodeId(run.currentNodeId);
    }
    if (scroll) requestAnimationFrame(() => {
      const node = record && document.querySelector<HTMLElement>('#workflow-canvas [aria-pressed="true"]');
      (node || document.getElementById("workflow-debugger"))?.scrollIntoView({ block: "center", inline: "center" });
    });
  };
  const selected = graph?.nodes.find((node) => node.id === selectedNodeId) || graph?.nodes[0];
  const breakpoints = useMemo(
    () =>
      new Set(
        payload?.breakpointStore.breakpoints
          .filter((entry) => entry.enabled && entry.graphId === graph?.id && entry.graphVersion === graph.version)
          .map((entry) => entry.nodeId),
      ),
    [graph, payload],
  );
  const validation = useMemo(
    () => (graph ? validateWorkflowGraph(graph) : { valid: false, errors: ["No graph selected."], warnings: [] }),
    [graph],
  );
  const configText = configEdit ?? JSON.stringify(selected?.config || {}, null, 2);
  const validConfig = configEdit === null || parseConfig(configEdit) !== null;
  const dirty =
    !validConfig || Boolean(graph && activeRecord && JSON.stringify(graph) !== JSON.stringify(activeRecord.graph));
  const previousVersion = useMemo(
    () =>
      payload?.graphRegistry.records
        .filter((record) => record.graph.id === graph?.id && record.graph.version < (graph?.version || 0))
        .sort((left, right) => right.graph.version - left.graph.version)[0]?.graph,
    [graph, payload],
  );
  const versionDiff = useMemo(
    () => (graph && previousVersion ? diffWorkflowGraphs(previousVersion, graph) : null),
    [graph, previousVersion],
  );

  const request = useCallback(async (path: string, body: Record<string, unknown>) => {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = (await response.json()) as {
      ok?: boolean;
      error?: string;
      record?: GraphRecord;
      execution?: Execution;
      replay?: Execution;
    };
    if (path === "/api/workflows/worker" && result.execution?.status === "failed") return result;
    if (!response.ok || result.ok === false) throw new Error(result.error || "Workflow action failed.");
    return result;
  }, []);

  const perform = useCallback(
    async (action: () => Promise<string | void>) => {
      setPending(true);
      setError("");
      try {
        const preferred = await action();
        if (typeof preferred === "string" && preferred !== activeKey) setRunId("");
        await load(typeof preferred === "string" ? preferred : undefined);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Workflow action failed.");
      } finally {
        setPending(false);
      }
    },
    [load, activeKey],
  );

  const patchNode = (patch: Partial<WorkflowNode>) => {
    if (!graph || !selected || !editable) return;
    setGraph(updateWorkflowNode(graph, selected.id, patch));
  };

  const patchRuntimeProfile = (patch: Partial<NonNullable<WorkflowGraph["runtimeProfile"]>>) => {
    if (!graph || !editable) return;
    const current = graph.runtimeProfile || {
      id: "workflow-default",
      label: "Workflow default",
      target: "local-first",
      model: "active",
      temperature: 0.2,
      maxTokens: 2048,
      contextWindow: 32768,
      toolMode: "auto" as const,
    };
    setGraph({ ...graph, runtimeProfile: { ...current, ...patch } });
  };

  const createRun = async () => {
    if (!graph) throw new Error("Select a workflow graph first.");
    const result = await request("/api/workflows", { action: "create", input, graphId: graph.id, graphVersion: graph.version,
      expectedDigest: activeRecord?.graphDigest });
    setRunId(result.execution?.id || "");
    return result;
  };

  const stepRun = () =>
    perform(async () => {
      if (!graph) return;
      let current = execution;
      if (!current || ["completed", "failed", "rejected"].includes(current.status)) current = (await createRun()).execution;
      if (!current) return;
      if (current.status === "running" && !protectedStep) {
        await request("/api/workflows/worker", { executionId: current.id, workerId: "workflow-studio-ui", maxSteps: 1 });
        return;
      }
      const event =
        current.status === "idle" ? { type: "start" }
          : current.status === "paused-breakpoint" ? { type: "continue" }
          : current.status === "waiting-approval" ? { type: "approval-granted", condition: "approved" }
          : { type: "node-succeeded", nodeId: current.currentNodeId, idempotencyKey: receiptId };
      await request("/api/workflows", { action: "dispatch", executionId: current.id, event });
      setReceipt({ run: "", ref: "" });
    });

  const runToBoundary = () =>
    perform(async () => {
      let current = execution;
      if (!current || ["completed", "failed", "rejected"].includes(current.status)) current = (await createRun()).execution;
      if (!current) return;
      await request("/api/workflows/worker", { executionId: current.id, workerId: "workflow-studio-ui", maxSteps: 24 });
    });

  const cloneVersion = () =>
    perform(async () => {
      if (!activeRecord) return;
      const result = await request("/api/workflows", {
        action: "clone-version",
        graphId: activeRecord.graph.id,
        graphVersion: activeRecord.graph.version,
      });
      return result.record ? recordKey(result.record) : undefined;
    });

  const saveDraft = () =>
    perform(async () => {
      if (!graph || !activeRecord) return;
      const result = await request("/api/workflows", {
        action: "save-draft",
        graph,
        expectedRevision: activeRecord.revision,
      });
      return result.record ? recordKey(result.record) : undefined;
    });

  const publishDraft = () =>
    perform(async () => {
      if (!graph || !activeRecord || !validation.valid || !validConfig) return;
      const result = await request("/api/workflows", {
        action: "publish",
        graphId: graph.id,
        graphVersion: graph.version,
        expectedRevision: activeRecord.revision,
        deploymentSlug: `${graph.id}-v${graph.version}`,
      });
      return result.record ? recordKey(result.record) : undefined;
    });

  const runAcceptance = () =>
    perform(async () => {
      await request("/api/workflows/acceptance", {});
    });

  const endpoint = activeRecord?.deploymentSlug
    ? `/api/workflows/deploy/${activeRecord.deploymentSlug}/v1/chat/completions`
    : "";

  const acceptanceChecks = Object.values(promotion?.latestAcceptance?.checks || {});
  const copyExample = async () => {
    try {
      await navigator.clipboard.writeText(
        `curl ${window.location.origin}${endpoint} -H 'Content-Type: application/json' -d '{"model":"workflow:${activeRecord?.deploymentSlug}","messages":[{"role":"user","content":"Run this workflow"}]}'`,
      );
      setCopiedEndpoint(endpoint);
      setError("");
    } catch {
      setCopiedEndpoint("");
      setError(t("无法复制，请检查浏览器的剪贴板权限。", "Allow clipboard access to copy this example."));
    }
  };

  return (
    <StudioSurface accent="cyan">
      <div
        id="workflow-graph-studio"
        data-evidence-ready={payload && promotion ? "true" : "false"}
        className="flex flex-col gap-4 pt-2"
      >
        <header className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-semibold text-white">{t("工作流", "Workflows")}</h1>
          <a href="#workflow-run" className="py-2 text-sm text-cyan-300 hover:underline">
            {t("运行与调试", "Run and debug")} ↓
          </a>
        </header>
        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300/30 bg-rose-400/10 px-4 py-3 text-sm text-rose-100"
          >
            <p>{tr(error)}</p>
            {!payload && (
              <button
                type="button"
                disabled={pending || dirty}
                onClick={() => void perform(async () => {})}
                className="underline"
              >
                {t("重试", "Retry")}
              </button>
            )}
          </div>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/70 px-4 py-3 backdrop-blur">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <select
              aria-label={t("工作流版本", "Workflow version")}
              disabled={pending || !payload}
              value={activeKey}
              onChange={(event) => {
                if (
                  dirty &&
                  !window.confirm(t("切换版本会放弃未保存的修改。继续切换？", "Switch versions and discard unsaved edits?"))
                )
                  return;
                setError("");
                setConfigEdit(null);
                setEdgeTarget("");
                setEdgeCondition("");
                setCopiedEndpoint("");
                const record = payload?.graphRegistry.records.find((entry) => recordKey(entry) === event.target.value);
                setRunId("");
                setActiveKey(event.target.value);
                if (record) {
                  setGraph(record.graph);
                  setSelectedNodeId(record.graph.nodes[0]?.id || "");
                }
              }}
              className="w-full min-w-0 max-w-[320px] rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-xs text-slate-200"
            >
              {payload?.graphRegistry.records.map((record) => (
                <option key={recordKey(record)} value={recordKey(record)}>
                  {tr(record.graph.label)} · v{record.graph.version} · {tr(record.state)}
                </option>
              ))}
            </select>
            {graph && (
              <span
                className={`border px-2.5 py-1.5 text-xs font-semibold ${validation.valid ? "border-emerald-300/30 bg-emerald-400/10 text-emerald-100" : "border-rose-300/30 bg-rose-400/10 text-rose-100"}`}
              >
                {validation.valid
                  ? t("结构有效", "Valid graph")
                  : t(`有 ${validation.errors.length} 处错误`, `${validation.errors.length} errors`)}
              </span>
            )}
            {dirty ? (
              <span className="border border-amber-300/30 bg-amber-400/10 px-2.5 py-1.5 text-xs font-semibold text-amber-100">
                {t("未保存", "unsaved")}
              </span>
            ) : null}
            {activeRecord ? (
              <span className="font-mono text-xs text-slate-400" title={activeRecord.graphDigest}>
                {t("修订", "Rev.")} {activeRecord.revision}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {editable ? (
              <button
                type="button"
                disabled={pending || !validConfig || !dirty || !validation.valid}
                onClick={() => void saveDraft()}
                className="rounded-lg border border-cyan-300/30 bg-cyan-400/10 px-3 py-2 text-xs font-semibold text-cyan-100 disabled:opacity-40"
              >
                {en ? "Save draft" : "保存草稿"}
              </button>
            ) : (
              <button
                type="button"
                disabled={pending || !activeRecord}
                onClick={() => void cloneVersion()}
                className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 disabled:opacity-40"
              >
                {en ? "Create draft" : "新建草稿"}
              </button>
            )}
            {editable ? (
              <button
                type="button"
                disabled={pending || dirty || !validation.valid}
                onClick={() => void publishDraft()}
                className="rounded-lg border border-emerald-300/30 bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-100 disabled:opacity-40"
              >
                {en ? "Publish version" : "发布版本"}
              </button>
            ) : null}
          </div>
        </div>

        {activeRecord && !activeRecord.deploymentSlug && activeRecord.state !== "retired" && (
          <WorkflowDeploymentControl
            key={activeKey + activeRecord.revision}
            en={en} active={activeRecord} disabled={pending || dirty || !validation.valid}
            sources={(payload?.graphRegistry.records || []).filter((record) => record.graph.id === activeRecord.graph.id &&
              record.state === "published" && record.deploymentSlug &&
              (!activeRecord.priorDeploymentSlug || record.deploymentSlug === activeRecord.priorDeploymentSlug))}
            onSwitch={(body) => void perform(async () => { await request("/api/workflows", body); })}
          />
        )}
        {failure && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-white/10 px-4 py-3 text-xs">
            <label htmlFor="workflow-failures" className="text-amber-200">{t("失败记录", "Failed runs")}</label>
            <select id="workflow-failures" className="min-w-0 max-w-full flex-1 rounded border border-white/10 bg-slate-950 px-2 py-2 text-slate-200"
              value={failure.id} onChange={(event) => setFailureId(event.target.value)}>
              {failures.map((entry) => <option key={entry.id} value={entry.id}>
                {new Date(entry.updatedAt).toLocaleString()} · {entry.graphId} v{entry.graphVersion} · {entry.currentNodeId}
                {entry.deployment ? ` · ${entry.deployment.slug} / r${entry.deployment.revision}` : ""} · {entry.id.slice(-8)}
              </option>)}
            </select>
            <button type="button" className="rounded border border-white/10 px-3 py-2 text-cyan-200 disabled:opacity-40" disabled={pending || dirty}
              onClick={() => locate(failure, true)}>
              {payload?.graphRegistry.records.some((record) => record.graphDigest === failure.graphDigest)
                ? t("定位节点", "Locate node") : t("查看原记录", "View original log")}
            </button>
          </div>
        )}
        {graph && (
          <p className="text-sm text-slate-400">
            {editable
              ? t(
                  "选择节点编辑参数。发布后只能通过新建草稿修改。",
                  "Select a node to edit. Published versions are read-only.",
                )
              : t(
                  "当前版本只读。新建草稿后可编辑节点和连线。",
                  "Read-only version. Create a draft to edit nodes and connections.",
                )}
          </p>
        )}
        {graph && !!validation.errors.length && (
          <ul role="alert" className="rounded-lg border border-rose-300/30 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">
            {validation.errors.map((message) => (
              <li key={message}>{tr(message)}</li>
            ))}
          </ul>
        )}
        <div
          className={`grid gap-4 ${editable ? "xl:grid-cols-[168px_minmax(0,1fr)_300px]" : "xl:grid-cols-[minmax(0,1fr)_300px]"}`}
        >
          {editable && (
            <aside className="order-2 xl:order-1 rounded-xl border border-white/10 bg-slate-950/70 p-3 backdrop-blur">
              <p className="text-sm font-semibold text-slate-100">{t("添加节点", "Add nodes")}</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-1">
                {WORKFLOW_NODE_PALETTE.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    disabled={
                      !validConfig ||
                      !editable ||
                      pending ||
                      (item.kind === "input" && graph?.nodes.some((node) => node.kind === "input"))
                    }
                    onClick={() => {
                      if (!graph) return;
                      const next = addWorkflowNode(graph, item.kind);
                      setGraph(next.graph);
                      setSelectedNodeId(next.node.id);
                    }}
                    className="rounded-lg border border-white/10 bg-black/20 p-2.5 text-left transition hover:border-cyan-300/35 hover:bg-cyan-400/5 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <span className="text-xs font-semibold text-white">{tr(item.label)}</span>
                    <span className="mt-1 block text-xs leading-4 text-slate-400">{tr(item.description)}</span>
                  </button>
                ))}
              </div>
            </aside>
          )}

          <section
            id="workflow-canvas"
            aria-label={t("工作流画布", "Workflow canvas")}
            className="order-1 xl:order-2 min-w-0 rounded-xl border border-white/10 bg-slate-950/70 p-3 backdrop-blur"
          >
            {graph ? (
              <WorkflowGraphCanvas
                graph={graph}
                selectedNodeId={selected?.id || ""}
                currentNodeId={dirty ? undefined : execution?.currentNodeId}
                completedNodeIds={dirty ? [] : execution?.completedNodeIds || []}
                breakpointNodeIds={breakpoints}
                editable={editable}
                onSelectNode={(id) => {
                  if (validConfig) {
                    setSelectedNodeId(id);
                    setEdgeTarget("");
                    setEdgeCondition("");
                  }
                }}
                onMoveNode={(nodeId, position) =>
                  setGraph((current) => (current ? moveWorkflowNode(current, nodeId, position) : current))
                }
                onRemoveEdge={(edge) => setGraph((current) => (current ? removeWorkflowEdge(current, edge) : current))}
              />
            ) : (
              <div className="grid min-h-[430px] place-items-center text-sm text-slate-400">
                {error
                  ? t("加载失败", "Could not load")
                  : payload
                    ? t("暂无工作流", "No workflows")
                    : t("正在加载工作流…", "Loading workflow…")}
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span>
                {graph?.nodes.length || 0} {t("个节点", "nodes")} · {graph?.edges.length || 0} {t("条连线", "connections")}{" "}
                · {graph?.artifactInputs?.length || 0} {t("个固定输入", "pinned inputs")}
              </span>
              {versionDiff ? (
                <span>
                  {t("对比", "vs")} v{versionDiff.from.version} · +{versionDiff.nodes.added.length} / -
                  {versionDiff.nodes.removed.length} / {versionDiff.nodes.changed.length} {t("处修改", "changed")}
                </span>
              ) : (
                <span>{t("初始版本", "base version")}</span>
              )}
            </div>
          </section>

          <aside className="order-3 min-w-0 rounded-xl border border-white/10 bg-slate-950/70 p-4 backdrop-blur">
            <p className="text-sm font-semibold text-slate-100">{t("节点设置", "Node settings")}</p>
            {selected ? (
              <div className="mt-3 space-y-3">
                <label className="block text-xs text-slate-400">
                  {t("名称", "Label")}
                  <input
                    value={selected.label}
                    title={tr(selected.label)}
                    disabled={!editable || pending}
                    onChange={(event) => patchNode({ label: event.target.value })}
                    className="mt-1 min-w-0 w-full border border-white/10 bg-black/25 px-3 py-2 text-sm normal-case text-white disabled:opacity-60"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs text-slate-400">
                    {t("类型", "Kind")}
                    <select
                      value={selected.kind}
                      disabled={!editable || pending}
                      onChange={(event) => {
                        const item = WORKFLOW_NODE_PALETTE.find((entry) => entry.kind === event.target.value);
                        patchNode({
                          kind: event.target.value as WorkflowNodeKind,
                          sideEffect: item?.sideEffect || selected.sideEffect,
                          resumePolicy: item?.resumePolicy || selected.resumePolicy,
                        });
                      }}
                      className="mt-1 min-w-0 w-full border border-white/10 bg-slate-950 px-2 py-2 text-xs normal-case text-slate-200"
                    >
                      {WORKFLOW_NODE_PALETTE.map((item) => (
                        <option key={item.kind} value={item.kind}>
                          {tr(item.label)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs text-slate-400">
                    {t("操作类型", "Side effect")}
                    <select
                      value={selected.sideEffect}
                      disabled={!editable || pending}
                      onChange={(event) => patchNode({ sideEffect: event.target.value as WorkflowNode["sideEffect"] })}
                      className="mt-1 min-w-0 w-full border border-white/10 bg-slate-950 px-2 py-2 text-xs normal-case text-slate-200"
                    >
                      <option value="none">{tr("none")}</option>
                      <option value="read">{tr("read")}</option>
                      <option value="write">{tr("write")}</option>
                      <option value="external">{tr("external")}</option>
                    </select>
                  </label>
                </div>
                <label className="block text-xs text-slate-400">
                  {t("恢复方式", "Resume policy")}
                  <select
                    value={selected.resumePolicy}
                    disabled={!editable || pending}
                    onChange={(event) => patchNode({ resumePolicy: event.target.value as WorkflowNode["resumePolicy"] })}
                    className="mt-1 min-w-0 w-full border border-white/10 bg-slate-950 px-2 py-2 text-xs normal-case text-slate-200"
                  >
                    <option value="replay-safe">{tr("replay-safe")}</option>
                    <option value="idempotency-key">{tr("idempotency-key")}</option>
                    <option value="manual-review">{tr("manual-review")}</option>
                  </select>
                </label>
                <label className="block text-xs text-slate-400">
                  {t("节点参数 (JSON)", "Config JSON")}
                  <textarea
                    value={configText}
                    disabled={!editable || pending}
                    onChange={(event) => {
                      const text = event.target.value;
                      setConfigEdit(text);
                      const config = parseConfig(text);
                      if (config) patchNode({ config });
                    }}
                    aria-invalid={!validConfig}
                    onBlur={() => {
                      if (validConfig) setConfigEdit(null);
                    }}
                    className="mt-1 min-h-24 w-full resize-y border border-white/10 bg-black/25 px-3 py-2 font-mono text-xs normal-case text-slate-200 disabled:opacity-60"
                  />
                </label>
                {!validConfig && (
                  <p role="alert" className="text-xs text-rose-200">
                    {t(
                      "请填写 JSON 对象。参数值只能是文本、数字或布尔值。",
                      "Use a JSON object with text, numeric or boolean values.",
                    )}{" "}
                    <button type="button" className="underline" onClick={() => setConfigEdit(null)}>
                      {t("还原上次有效参数", "Restore last valid values")}
                    </button>
                  </p>
                )}
                <button
                  type="button"
                  disabled={pending || dirty}
                  onClick={() =>
                    void perform(async () => {
                      if (!graph) return;
                      await request("/api/workflows", {
                        action: "breakpoint",
                        graphId: graph.id,
                        graphVersion: graph.version,
                        nodeId: selected.id,
                        enabled: !breakpoints.has(selected.id),
                      });
                    })
                  }
                  className={`w-full border px-3 py-2 text-xs font-semibold ${breakpoints.has(selected.id) ? "border-amber-300/35 bg-amber-400/10 text-amber-100" : "border-white/10 bg-white/5 text-slate-200"}`}
                >
                  {breakpoints.has(selected.id)
                    ? en
                      ? "Remove breakpoint"
                      : "移除断点"
                    : en
                      ? "Add breakpoint"
                      : "添加断点"}
                </button>
                {editable ? (
                  <>
                    <div className="border-t border-white/10 pt-3">
                      <p className="text-xs text-slate-400">{t("连接节点", "Connection")}</p>
                      <div className="mt-2 grid grid-cols-[1fr_1fr] gap-2">
                        <select
                          aria-label={t("目标节点", "Target node")}
                          value={edgeTarget}
                          onChange={(event) => setEdgeTarget(event.target.value)}
                          className="min-w-0 w-full border border-white/10 bg-slate-950 px-2 py-2 text-xs text-slate-200"
                        >
                          <option value="">{t("选择目标节点", "Target node")}</option>
                          {graph?.nodes
                            .filter((node) => node.id !== selected.id)
                            .map((node) => (
                              <option key={node.id} value={node.id}>
                                {node.id}
                              </option>
                            ))}
                        </select>
                        <input
                          aria-label={t("连线条件", "Connection condition")}
                          value={edgeCondition}
                          onChange={(event) => setEdgeCondition(event.target.value)}
                          placeholder={t("条件（可选）", "Condition (optional)")}
                          className="min-w-0 border border-white/10 bg-black/25 px-2 py-2 text-xs text-slate-200"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={!edgeTarget}
                        onClick={() => {
                          if (!graph || !edgeTarget) return;
                          try {
                            setGraph(
                              addWorkflowEdge(graph, { from: selected.id, to: edgeTarget, condition: edgeCondition }),
                            );
                            setEdgeTarget("");
                            setEdgeCondition("");
                          } catch (caught) {
                            setError(caught instanceof Error ? caught.message : "Transition failed.");
                          }
                        }}
                        className="mt-2 w-full border border-cyan-300/30 bg-cyan-400/10 px-3 py-2 text-xs font-semibold text-cyan-100 disabled:opacity-40"
                      >
                        {en ? "Add transition" : "添加连线"}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          !graph ||
                          !window.confirm(t("删除此节点和关联的连线？", "Delete this node and its connections?"))
                        )
                          return;
                        setConfigEdit(null);
                        setEdgeTarget("");
                        setEdgeCondition("");
                        const next = removeWorkflowNode(graph, selected.id);
                        setGraph(next);
                        setSelectedNodeId(next.nodes[0]?.id || "");
                      }}
                      className="w-full border border-rose-300/25 bg-rose-400/5 px-3 py-2 text-xs text-rose-100"
                    >
                      {en ? "Delete node" : "删除节点"}
                    </button>
                  </>
                ) : null}
              </div>
            ) : (
              <p className="mt-4 text-sm text-slate-400">{t("请选择节点。", "Select a node.")}</p>
            )}
            <div className="mt-5 border-t border-white/10 pt-4">
              <p className="text-sm font-semibold text-slate-100">{t("运行配置", "Runtime settings")}</p>
              {graph?.runtimeProfile ? (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="col-span-2 text-xs text-slate-400">
                    {t("模型", "Model")}
                    <input
                      value={graph.runtimeProfile.model}
                      disabled={!editable || pending}
                      onChange={(event) => patchRuntimeProfile({ model: event.target.value })}
                      className="mt-1 min-w-0 w-full border border-white/10 bg-black/25 px-2 py-2 text-xs normal-case text-slate-200 disabled:opacity-60"
                    />
                  </label>
                  <label className="text-xs text-slate-400">
                    {t("采样温度", "Temperature")}
                    <input
                      type="number"
                      min="0"
                      max="2"
                      step="0.1"
                      value={graph.runtimeProfile.temperature}
                      disabled={!editable || pending}
                      onChange={(event) => patchRuntimeProfile({ temperature: Number(event.target.value) })}
                      className="mt-1 min-w-0 w-full border border-white/10 bg-black/25 px-2 py-2 text-xs normal-case text-slate-200 disabled:opacity-60"
                    />
                  </label>
                  <label className="text-xs text-slate-400">
                    {t("上下文长度", "Context")}
                    <input
                      type="number"
                      min="1024"
                      step="1024"
                      value={graph.runtimeProfile.contextWindow}
                      disabled={!editable || pending}
                      onChange={(event) => patchRuntimeProfile({ contextWindow: Number(event.target.value) })}
                      className="mt-1 min-w-0 w-full border border-white/10 bg-black/25 px-2 py-2 text-xs normal-case text-slate-200 disabled:opacity-60"
                    />
                  </label>
                  <label className="col-span-2 text-xs text-slate-400">
                    {t("工具调用", "Tool mode")}
                    <select
                      value={graph.runtimeProfile.toolMode}
                      disabled={!editable || pending}
                      onChange={(event) =>
                        patchRuntimeProfile({
                          toolMode: event.target.value as NonNullable<WorkflowGraph["runtimeProfile"]>["toolMode"],
                        })
                      }
                      className="mt-1 min-w-0 w-full border border-white/10 bg-slate-950 px-2 py-2 text-xs normal-case text-slate-200"
                    >
                      <option value="off">{tr("off")}</option>
                      <option value="auto">{tr("auto")}</option>
                      <option value="required">{tr("required")}</option>
                    </select>
                  </label>
                </div>
              ) : editable ? (
                <button
                  type="button"
                  onClick={() => patchRuntimeProfile({})}
                  className="mt-3 w-full border border-cyan-300/30 bg-cyan-400/10 px-3 py-2 text-xs text-cyan-100"
                >
                  {en ? "Pin default profile" : "使用默认配置"}
                </button>
              ) : (
                <p className="mt-2 text-xs text-amber-200">{t("未指定运行配置。", "No profile pinned.")}</p>
              )}
              <p className="mt-4 text-xs text-slate-400">{t("固定输入", "Immutable inputs")}</p>
              <div className="mt-2 space-y-1">
                {graph?.artifactInputs?.length ? (
                  graph.artifactInputs.map((artifact) => (
                    <p
                      key={`${artifact.kind}-${artifact.id}`}
                      className="truncate font-mono text-xs text-slate-400"
                      title={artifact.digest}
                    >
                      {tr(artifact.kind)} · {artifact.id} · {artifact.digest}
                    </p>
                  ))
                ) : (
                  <p className="text-xs text-amber-200">{t("未指定输入文件。", "No artifact digest pinned.")}</p>
                )}
              </div>
            </div>
          </aside>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(360px,.85fr)]">
          <section
            id="workflow-run"
            className="min-w-0 scroll-mt-20 rounded-xl border border-white/10 bg-slate-950/70 p-4 backdrop-blur"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-100">{t("运行与调试", "Run and debug")}</p>
                <p className="mt-1 break-all text-sm text-slate-400">
                  {execution
                    ? `${execution.id} · ${execution.currentNodeId}`
                    : en
                      ? "No run for this graph version"
                      : "此版本暂无运行记录"}
                </p>
              </div>
              <span className={`border px-3 py-1.5 text-xs font-semibold ${statusTone(execution?.status || "idle")}`}>
                {tr(execution?.status || "idle")}
              </span>
            </div>
            {dirty && (
              <p className="mt-2 text-xs text-amber-200">
                {t("请先保存草稿，再运行或调试。", "Save your draft before running or debugging.")}
              </p>
            )}
            {execution?.status === "idle" && execution.resumedFrom && (
              <p className="mt-2 text-xs text-cyan-200">{t("已载入原输入和上游结果。选择“执行一步”从当前节点继续。", "Original input and upstream results loaded. Step to continue at this node.")}</p>
            )}
            <label className="mt-4 block text-xs text-slate-300">
              {t("新任务输入", "Input for next run")}
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                className="mt-1 min-h-20 w-full resize-y border border-white/10 bg-black/25 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-300"
              />
            </label>
            {protectedStep && execution && (
              <label className="mt-3 block text-xs leading-5 text-amber-100">
                {t("请在原系统核对写入结果，确认成功后填写回执号。这里只登记结果。", "Verify the write in the source system and enter its receipt ID. This only records the result.")}
                <input className="mt-1 w-full rounded border border-white/10 bg-black/25 px-3 py-2 text-slate-200"
                  value={receipt.run === execution.id + ":" + execution.currentNodeId ? receipt.ref : ""}
                  placeholder={t("原操作回执号", "Original receipt ID")}
                  onChange={(event) => setReceipt({ run: execution.id + ":" + execution.currentNodeId, ref: event.target.value })} />
              </label>
            )}
            {execution?.status === "failed" && (
              <p className="mt-2 text-xs text-amber-200">{t("本次运行已停止。请在调试记录中核对恢复条件。", "Run stopped. Review recovery options in the debugger.")}</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pending || dirty || !graph || (protectedStep && !receiptId)}
                onClick={() => {
                  if (execution?.status === "failed" && !window.confirm(t("新运行将从头开始。请先核对已完成的操作，避免重复处理。", "Start from the beginning? Check earlier actions to avoid duplicates."))) return;
                  void stepRun();
                }}
                className="bg-cyan-300 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-40"
              >
                {protectedStep ? t("登记成功回执", "Record receipt") :
                  execution?.status === "failed" ? t("新建独立运行", "Start a separate run") :
                  execution?.status === "waiting-approval"
                  ? en
                    ? "Approve"
                    : "批准并继续"
                  : execution?.status === "paused-breakpoint"
                    ? en
                      ? "Continue"
                      : "继续"
                    : en
                      ? "Step"
                      : "执行一步"}
              </button>
              <button
                type="button"
                disabled={pending || dirty || !graph || protectedStep || execution?.status === "failed" || execution?.status === "waiting-approval" || execution?.status === "paused-breakpoint"}
                onClick={() => void runToBoundary()}
                className="rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-200 disabled:opacity-40"
              >
                {en ? "Run until paused" : "运行至暂停或结束"}
              </button>
            </div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {execution?.events.length ? (
                execution.events
                  .slice(-6)
                  .reverse()
                  .map((event, index) => (
                    <div key={`${event.at}-${index}`} className="border border-white/10 bg-black/20 px-3 py-2 text-xs">
                      <span className="text-slate-200">{tr(event.type)}</span>
                      <span className="mt-1 block text-xs text-slate-400">
                        {event.nodeId || tr("state")} · {new Date(event.at).toLocaleTimeString()}
                      </span>
                    </div>
                  ))
              ) : (
                <p className="text-xs text-slate-400">{t("暂无运行记录。", "No execution events.")}</p>
              )}
            </div>
            <WorkflowDebuggerClosurePanel
              key={activeKey + (debuggerExecutionId || "") + (execution?.updatedAt || "")}
              onSelect={(id) => {
                const run = runs.find((entry) => entry.id === id);
                if (run) locate(run, false);
                else setError(t("该记录已不在本机历史中。", "This run is no longer in local history."));
              }}
              disabled={pending || dirty}
              executionId={debuggerExecutionId}
              onChanged={(id) => {
                void load(undefined, id).catch((caught) => setError(caught instanceof Error ? caught.message : "Load failed."));
              }}
            />
          </section>

          <section className="rounded-xl border border-white/10 bg-slate-950/70 p-4 backdrop-blur">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-100">{t("发布检查", "Release checks")}</p>
                <p className="mt-1 text-sm text-slate-300">
                  {!promotion
                    ? t("暂无检查结果", "No checks available")
                    : promotion.latestAcceptance
                      ? t(
                          `最近通过的记录 · ${acceptanceChecks.filter(Boolean).length}/${acceptanceChecks.length} 项`,
                          `Last passing run · ${acceptanceChecks.filter(Boolean).length}/${acceptanceChecks.length} checks`,
                        )
                      : t("暂无通过的本机检查记录。", "No passing local check on file.")}
                </p>
              </div>
              <div className="flex gap-2">
                <span
                  className={`border px-2 py-1 text-xs font-semibold ${statusTone(promotion?.localStatus || "evidence-needed")}`}
                >
                  {t("本机", "Local")} · {tr(promotion?.localStatus || "pending")}
                </span>
                <span
                  className={`border px-2 py-1 text-xs font-semibold ${statusTone(promotion?.productionStatus || "blocked")}`}
                >
                  {t("生产", "Production")} · {tr(promotion?.productionStatus || "pending")}
                </span>
              </div>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <p className="text-xs text-slate-400">{t("运行配置", "Runtime profile")}</p>
                <p className="mt-1 text-xs text-slate-200">
                  {graph?.runtimeProfile
                    ? `${tr(graph.runtimeProfile.label)} · ${tr(graph.runtimeProfile.model)} · ${graph.runtimeProfile.contextWindow / 1024}K`
                    : t("未指定", "Not pinned")}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">{t("最近通过的检查记录", "Latest receipt")}</p>
                <p className="mt-1 truncate font-mono text-xs text-slate-200">
                  {promotion?.latestAcceptance?.reportDigest || t("暂无记录", "No record")}
                </p>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pending || dirty}
                onClick={() => void runAcceptance()}
                className="rounded-lg border border-emerald-300/30 bg-emerald-400/10 px-4 py-2 text-xs font-semibold text-emerald-100 disabled:opacity-40"
              >
                {en ? "Run local acceptance" : "运行本机检查"}
              </button>
              {endpoint ? (
                <button
                  type="button"
                  onClick={() => void copyExample()}
                  className="rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-xs text-slate-200"
                >
                  {copiedEndpoint === endpoint ? t("已复制", "Copied") : t("复制调用示例", "Copy API example")}
                </button>
              ) : null}
            </div>
            {endpoint ? (
              <p className="mt-3 break-all border-t border-white/10 pt-3 font-mono text-xs text-cyan-200">
                POST {endpoint}
              </p>
            ) : (
              <p className="mt-3 border-t border-white/10 pt-3 text-xs text-slate-400">
                {en
                  ? "Publish this version to generate an OpenAI-compatible endpoint."
                  : "发布后可通过兼容 OpenAI 的接口调用此版本。"}
              </p>
            )}
            {graph && validation.warnings.length > 0 && (
              <ul className="mt-3 space-y-1 border-t border-white/10 pt-3">
                {validation.warnings.map((message) => (
                  <li key={message} className="text-xs text-amber-200">
                    {tr(message)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </StudioSurface>
  );
}
