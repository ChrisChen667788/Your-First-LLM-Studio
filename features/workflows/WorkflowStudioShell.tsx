"use client";

import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { WorkspaceSplit } from "@/components/layout/WorkspaceSplit";
import { StudioSelect } from "@/components/layout/StudioSelect";
import { StudioIcon } from "@/components/layout/StudioIcon";

import { workflowLabel, workflowTerm, workflowTitle } from "./workflow-copy";

import { useCallback, useEffect, useMemo, useState } from "react";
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
import { WorkflowNodeInspector } from "./WorkflowNodeInspector";
import { WorkflowGraphCanvas, nodeIcons } from "@/features/workflows/WorkflowGraphCanvas";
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
  const ui = useInterfaceText();
  const { locale } = useLocale();
  const en = locale.startsWith("en");
  const tr = (value: string) => workflowTerm(value, locale);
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
      setError(ui("无法复制，请检查浏览器的剪贴板权限。", "Allow clipboard access to copy this example.", "無法複製，請檢查瀏覽器的剪貼簿權限。", "복사하지 못했습니다. 브라우저 클립보드 권한을 확인하세요.", "コピーできません。ブラウザのクリップボード権限を確認してください。"));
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
          <h1 className="text-2xl font-semibold text-white">{ui("工作流", "Workflows", "工作流", "워크플로", "ワークフロー")}</h1>
          <a href="#workflow-run" className="studio-link py-2 text-sm text-cyan-300 hover:underline">
            {ui("运行与调试", "Run and debug", "執行與偵錯", "실행 및 디버그", "実行とデバッグ")} <StudioIcon name="arrowDown" size={15}/>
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
                {ui("重试", "Retry", "重試", "다시 시도", "再試行")}
              </button>
            )}
          </div>
        ) : null}
        <div className="flow-toolbar flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/70 px-4 py-3 backdrop-blur">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <StudioSelect
              aria-label={ui("工作流版本", "Workflow version", "工作流版本", "워크플로 버전", "ワークフローのバージョン")}
              disabled={pending || !payload}
              value={activeKey}
              onChange={(event) => {
                if (
                  dirty &&
                  !window.confirm(ui("切换版本会放弃未保存的修改。继续切换？", "Switch versions and discard unsaved edits?", "切換版本會放棄未儲存的修改。繼續切換？", "버전을 바꾸면 저장하지 않은 변경 사항이 사라집니다. 계속할까요?", "切り替えると未保存の変更が失われます。続けますか？"))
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
              className="rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-xs text-slate-200"
            >
              {payload?.graphRegistry.records.map((record) => (
                <option key={recordKey(record)} value={recordKey(record)}>
                  {workflowTitle(record.graph, locale)} · v{record.graph.version} · {tr(record.state)}
                </option>
              ))}
            </StudioSelect>
            {graph && (
              <span
                className={`flow-valid border px-2.5 py-1.5 text-xs font-semibold ${validation.valid ? "border-emerald-300/30 bg-emerald-400/10 text-emerald-100" : "border-rose-300/30 bg-rose-400/10 text-rose-100"}`}
              >
                <StudioIcon name={validation.valid?"check":"alert"} size={14}/>{validation.valid
                  ? ui("结构有效", "Valid graph", "結構有效", "유효한 구조", "構造は有効です")
                  : ui(`有 ${validation.errors.length} 处错误`, `${validation.errors.length} errors`, `有 ${validation.errors.length} 處錯誤`, `오류 ${validation.errors.length}개`, `エラー ${validation.errors.length} 件`)}
              </span>
            )}
            {dirty ? (
              <span className="border border-amber-300/30 bg-amber-400/10 px-2.5 py-1.5 text-xs font-semibold text-amber-100">
                {ui("未保存", "unsaved", "未儲存", "저장 안 됨", "未保存")}
              </span>
            ) : null}
            {activeRecord ? (
              <span className="font-mono text-xs text-slate-400" title={activeRecord.graphDigest}>
                {ui("修订", "Rev.", "修訂", "리비전", "リビジョン")} {activeRecord.revision}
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
                {ui("保存草稿", "Save draft", "儲存草稿", "초안 저장", "下書きを保存")}
              </button>
            ) : (
              <button
                type="button"
                disabled={pending || !activeRecord}
                onClick={() => void cloneVersion()}
                className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 disabled:opacity-40"
              >
                <StudioIcon name="plus" size={16}/>{ui("新建草稿", "Create draft", "新建草稿", "초안 만들기", "下書きを作成")}
              </button>
            )}
            {editable ? (
              <button
                type="button"
                disabled={pending || dirty || !validation.valid}
                onClick={() => void publishDraft()}
                className="rounded-lg border border-emerald-300/30 bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-100 disabled:opacity-40"
              >
                {ui("发布版本", "Publish version", "發布版本", "버전 게시", "バージョンを公開")}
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
            <label htmlFor="workflow-failures" className="text-amber-200">{ui("失败记录", "Failed runs", "失敗記錄", "실패 기록", "失敗履歴")}</label>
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
                ? ui("定位节点", "Locate node", "定位節點", "노드 찾기", "ノードを表示") : ui("查看原记录", "View original log", "檢視原記錄", "이전 기록 보기", "元の履歴を表示")}
            </button>
          </div>
        )}
        {graph && (
          <p className="flow-hint text-sm text-slate-400">
            <StudioIcon name={editable?"info":"lock"} size={15}/>{editable
              ? ui("选择节点编辑参数。发布后只能通过新建草稿修改。", "Select a node to edit. Published versions are read-only.", "選擇節點編輯參數。發布後只能通過新建草稿修改。", "노드를 선택해 설정하세요. 게시 후 변경하려면 새 초안이 필요합니다.", "ノードを選択して設定します。公開後に編集するには新しい下書きを作成してください。")
              : ui("当前版本只读。新建草稿后可编辑节点和连线。", "Read-only version. Create a draft to edit nodes and connections.", "當前版本只讀。新建草稿後可編輯節點和連線。", "읽기 전용 버전입니다. 노드와 연결을 편집하려면 초안을 만드세요.", "読み取り専用です。ノードと接続を編集するには下書きを作成してください。")}
          </p>
        )}
        {graph && !!validation.errors.length && (
          <ul role="alert" className="rounded-lg border border-rose-300/30 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">
            {validation.errors.map((message) => (
              <li key={message}>{tr(message)}</li>
            ))}
          </ul>
        )}
        <WorkspaceSplit layout={editable ? "draft" : "workflow"} lockOpen={!validConfig} className="grid grid-cols-1 items-start gap-4">
          {editable && (
            <aside className="flow-palette order-2 xl:order-1 rounded-xl border border-white/10 bg-slate-950/70 p-3 backdrop-blur">
              <p className="text-sm font-semibold text-slate-100">{ui("添加节点", "Add nodes", "添加節點", "노드 추가", "ノードを追加")}</p>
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
                    <span className="studio-link text-xs font-semibold text-white"><StudioIcon name={nodeIcons[item.kind]} size={16}/>{tr(item.label)}</span>
                    <span className="mt-1 block text-xs leading-4 text-slate-400">{tr(item.description)}</span>
                  </button>
                ))}
              </div>
            </aside>
          )}

          <section
            id="workflow-canvas"
            aria-label={ui("工作流画布", "Workflow canvas", "工作流畫布", "워크플로 캔버스", "ワークフローキャンバス")}
            className="order-1 xl:order-2 min-w-0 rounded-xl border border-white/10 bg-slate-950/70 p-3 backdrop-blur"
          >
            {graph ? (
              <WorkflowGraphCanvas
                key={activeKey}
                graph={graph}
                selectedNodeId={selected?.id || ""}
                currentNodeId={dirty ? undefined : execution?.currentNodeId}
                completedNodeIds={dirty ? [] : execution?.completedNodeIds || []}
                breakpointNodeIds={breakpoints}
                editable={editable}
                pending={pending}
                selectionLocked={!validConfig}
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
                  ? ui("加载失败", "Could not load", "載入失敗", "불러오기 실패", "読み込み失敗")
                  : payload
                    ? ui("暂无工作流", "No workflows", "暫無工作流", "워크플로 없음", "ワークフローなし")
                    : ui("正在加载工作流…", "Loading workflow…", "正在載入工作流…", "워크플로를 불러오는 중…", "ワークフローを読み込み中…")}
              </div>
            )}
            <div className="flow-stats mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span>
                {graph?.nodes.length || 0} {ui("个节点", graph?.nodes.length === 1 ? "node" : "nodes", "個節點", "개 노드", "ノード")}{" "}
                · {graph?.edges.length || 0} {ui("条连线", graph?.edges.length === 1 ? "connection" : "connections", "條連線", "개 연결", "接続")}{" "}
                · {graph?.artifactInputs?.length || 0} {ui("个固定输入", graph?.artifactInputs?.length === 1 ? "pinned input" : "pinned inputs", "個固定輸入", "개 고정 입력", "固定入力")}
              </span>
              {versionDiff ? (
                <span>
                  {ui("对比", "vs", "對比", "비교", "比較")} v{versionDiff.from.version} · +{versionDiff.nodes.added.length} / -
                  {versionDiff.nodes.removed.length} / {versionDiff.nodes.changed.length} {ui("处修改", "changed", "處修改", "개 변경", "件の変更")}
                </span>
              ) : (
                <span>{ui("初始版本", "Initial version", "初始版本", "초기 버전", "初期版")}</span>
              )}
            </div>
          </section>

          <aside className="flow-settings order-3 min-w-0 rounded-xl border border-white/10 bg-slate-950/70 p-4 backdrop-blur">
            <p className="studio-link text-sm font-semibold text-slate-100"><StudioIcon name="tune" size={16}/>{ui("节点设置", "Node settings", "節點設定", "노드 설정", "ノード設定")}</p>
            {selected ? (
              <div className="mt-3 space-y-3">
                {!editable && graph ? (
                  <WorkflowNodeInspector graph={graph} node={selected} onSelect={setSelectedNodeId} />
                ) : (
                <>
                <label className="block text-xs text-slate-400">
                  {ui("名称", "Label", "名稱", "이름", "名前")}
                  <input
                    value={selected.label}
                    title={workflowLabel(selected.label, locale)}
                    disabled={!editable || pending}
                    onChange={(event) => patchNode({ label: event.target.value })}
                    className="mt-1 min-w-0 w-full border border-white/10 bg-black/25 px-3 py-2 text-sm normal-case text-white disabled:opacity-60"
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs text-slate-400">
                    {ui("类型", "Kind", "類型", "유형", "種類")}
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
                    {ui("操作类型", "Side effect", "操作類型", "작업 유형", "操作の種類")}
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
                  {ui("恢复方式", "Resume policy", "復原方式", "복구 방식", "復旧方法")}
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
                  {ui("节点参数 (JSON)", "Config JSON", "節點參數 (JSON)", "노드 설정 (JSON)", "ノード設定 (JSON)")}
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
                    {ui("请填写 JSON 对象。参数值只能是文本、数字或布尔值。", "Use a JSON object with text, numeric or boolean values.", "請填寫 JSON 對象。參數值只能是文本、數字或布爾值。", "값이 문자열, 숫자 또는 불리언인 JSON 객체를 입력하세요.", "値が文字列、数値、真偽値の JSON オブジェクトを入力してください。")}{" "}
                    <button type="button" className="underline" onClick={() => setConfigEdit(null)}>
                      {ui("还原上次有效参数", "Restore last valid values", "還原上次有效參數", "마지막 유효 설정 복원", "直前の有効な設定に戻す")}
                    </button>
                  </p>
                )}
                </>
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
                  className={`flow-breakpoint w-full border px-3 py-2 text-xs font-semibold ${breakpoints.has(selected.id) ? "border-amber-300/35 bg-amber-400/10 text-amber-100" : "border-white/10 bg-white/5 text-slate-200"}`}
                >
                  <StudioIcon name="pause" size={14} />
                  {breakpoints.has(selected.id)
                    ? ui("移除断点", "Remove breakpoint", "移除斷點", "중단점 제거", "ブレークポイントを削除")
                    : ui("添加断点", "Add breakpoint", "添加斷點", "중단점 추가", "ブレークポイントを追加")}
                </button>
                {editable ? (
                  <>
                    <div className="border-t border-white/10 pt-3">
                      <p className="text-xs text-slate-400">{ui("连接节点", "Connection", "連線節點", "노드 연결", "ノードを接続")}</p>
                      <div className="mt-2 grid grid-cols-[1fr_1fr] gap-2">
                        <select
                          aria-label={ui("目标节点", "Target node", "目標節點", "대상 노드", "接続先")}
                          value={edgeTarget}
                          onChange={(event) => setEdgeTarget(event.target.value)}
                          className="min-w-0 w-full border border-white/10 bg-slate-950 px-2 py-2 text-xs text-slate-200"
                        >
                          <option value="">{ui("选择目标节点", "Target node", "選擇目標節點", "대상 노드 선택", "接続先を選択")}</option>
                          {graph?.nodes
                            .filter((node) => node.id !== selected.id)
                            .map((node) => (
                              <option key={node.id} value={node.id}>
                                {node.id}
                              </option>
                            ))}
                        </select>
                        <input
                          aria-label={ui("连线条件", "Connection condition", "連線條件", "연결 조건", "接続条件")}
                          value={edgeCondition}
                          onChange={(event) => setEdgeCondition(event.target.value)}
                          placeholder={ui("条件（可选）", "Condition (optional)", "條件（可選）", "조건(선택)", "条件（任意）")}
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
                        {ui("添加连线", "Add transition", "添加連線", "연결 추가", "接続を追加")}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          !graph ||
                          !window.confirm(ui("删除此节点和关联的连线？", "Delete this node and its connections?", "刪除此節點和關聯的連線？", "노드와 연결을 삭제할까요?", "このノードと関連する接続を削除しますか？"))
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
                      {ui("删除节点", "Delete node", "刪除節點", "노드 삭제", "ノードを削除")}
                    </button>
                  </>
                ) : null}
              </div>
            ) : (
              <p className="mt-4 text-sm text-slate-400">{ui("请选择节点。", "Select a node.", "請選擇節點。", "노드를 선택하세요.", "ノードを選択してください。")}</p>
            )}
            <details className="mt-5 border-t border-white/10 pt-4">
              <summary className="text-sm font-semibold text-slate-100">{ui("运行配置", "Runtime settings", "執行設定", "실행 설정", "実行設定")}</summary>
              {graph?.runtimeProfile ? (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="col-span-2 text-xs text-slate-400">
                    {ui("模型", "Model", "模型", "모델", "モデル")}
                    <input
                      value={graph.runtimeProfile.model}
                      disabled={!editable || pending}
                      onChange={(event) => patchRuntimeProfile({ model: event.target.value })}
                      className="mt-1 min-w-0 w-full border border-white/10 bg-black/25 px-2 py-2 text-xs normal-case text-slate-200 disabled:opacity-60"
                    />
                  </label>
                  <label className="text-xs text-slate-400">
                    {ui("采样温度", "Temperature", "採樣溫度", "샘플링 온도", "サンプリング温度")}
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
                    {ui("上下文长度", "Context", "上下文長度", "컨텍스트 길이", "コンテキスト長")}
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
                    {ui("工具调用", "Tool mode", "工具呼叫", "도구 호출", "ツール呼び出し")}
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
                  {ui("使用默认配置", "Pin default profile", "使用預設設定", "기본 설정 사용", "既定の設定を使用")}
                </button>
              ) : (
                <p className="mt-2 text-xs text-amber-200">{ui("未指定运行配置。", "No profile pinned.", "未指定執行設定。", "실행 설정 없음", "実行設定の指定なし")}</p>
              )}
              <p className="mt-4 text-xs text-slate-400">{ui("固定输入", "Immutable inputs", "固定輸入", "고정 입력", "固定入力")}</p>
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
                  <p className="text-xs text-amber-200">{ui("未指定输入文件。", "No artifact digest pinned.", "未指定輸入檔案。", "입력 파일 없음", "入力ファイルの指定なし")}</p>
                )}
              </div>
            </details>
          </aside>
        </WorkspaceSplit>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(360px,.85fr)]">
          <section
            id="workflow-run"
            className="min-w-0 scroll-mt-20 rounded-xl border border-white/10 bg-slate-950/70 p-4 backdrop-blur"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-100">{ui("运行与调试", "Run and debug", "執行與偵錯", "실행 및 디버그", "実行とデバッグ")}</p>
                <p className="mt-1 break-all text-sm text-slate-400">
                  {execution
                    ? `${execution.id} · ${execution.currentNodeId}`
                    : ui("此版本暂无运行记录", "No run for this graph version", "此版本暫無執行記錄", "이 버전의 실행 기록 없음", "この版の実行履歴はありません")}
                </p>
              </div>
              <span className={`flow-status border px-3 py-1.5 text-xs font-semibold ${statusTone(execution?.status || "idle")}`}>
                {tr(execution?.status || "idle")}
              </span>
            </div>
            {dirty && (
              <p className="mt-2 text-xs text-amber-200">
                {ui("请先保存草稿，再运行或调试。", "Save your draft before running or debugging.", "請先儲存草稿，再執行或偵錯。", "실행 또는 디버그하기 전에 초안을 저장하세요.", "実行やデバッグの前に下書きを保存してください。")}
              </p>
            )}
            {execution?.status === "idle" && execution.resumedFrom && (
              <p className="mt-2 text-xs text-cyan-200">{ui("已载入原输入和上游结果。选择“执行一步”从当前节点继续。", "Original input and upstream results loaded. Step to continue at this node.", "已載入原輸入和上游結果。選擇「執行一步」從當前節點繼續。", "기존 입력과 이전 결과를 불러왔습니다. 한 단계 실행으로 현재 노드부터 계속하세요.", "元の入力と前段の結果を読み込みました。「ステップ実行」で現在のノードから再開します。")}</p>
            )}
            <label className="mt-4 block text-xs text-slate-300">
              {ui("新任务输入", "Input for next run", "新任務輸入", "새 작업 입력", "新しいタスクの入力")}
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                className="mt-1 min-h-20 w-full resize-y border border-white/10 bg-black/25 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-300"
              />
            </label>
            {protectedStep && execution && (
              <label className="mt-3 block text-xs leading-5 text-amber-100">
                {ui("请在原系统核对写入结果，确认成功后填写回执号。这里只登记结果。", "Verify the write in the source system and enter its receipt ID. This only records the result.", "請在原系統核對寫入結果，確認成功後填寫回執號。這裡只登記結果。", "원래 시스템에서 쓰기 성공을 확인하고 영수증 번호를 입력하세요. 여기서는 결과만 기록합니다.", "元のシステムで書き込みの成功を確認し、受付番号を入力してください。ここでは結果のみを記録します。")}
                <input className="mt-1 w-full rounded border border-white/10 bg-black/25 px-3 py-2 text-slate-200"
                  value={receipt.run === execution.id + ":" + execution.currentNodeId ? receipt.ref : ""}
                  placeholder={ui("原操作回执号", "Original receipt ID", "原操作回執號", "기존 작업 영수증 번호", "元の操作の受付番号")}
                  onChange={(event) => setReceipt({ run: execution.id + ":" + execution.currentNodeId, ref: event.target.value })} />
              </label>
            )}
            {execution?.status === "failed" && (
              <p className="mt-2 text-xs text-amber-200">{ui("本次运行已停止。请在调试记录中核对恢复条件。", "Run stopped. Review recovery options in the debugger.", "本次執行已停止。請在偵錯記錄中核對復原條件。", "실행이 중지되었습니다. 디버그 기록에서 복구 조건을 확인하세요.", "実行を停止しました。デバッグ履歴で復旧条件を確認してください。")}</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={pending || dirty || !graph || (protectedStep && !receiptId)}
                onClick={() => {
                  if (execution?.status === "failed" && !window.confirm(ui("新运行将从头开始。请先核对已完成的操作，避免重复处理。", "Start from the beginning? Check earlier actions to avoid duplicates.", "新執行將從頭開始。請先核對已完成的操作，避免重復處理。", "처음부터 다시 실행합니다. 중복 처리를 피하려면 완료한 작업을 확인하세요.", "最初から実行します。重複を防ぐため、完了した操作を確認してください。"))) return;
                  void stepRun();
                }}
                className="bg-cyan-300 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-40"
              >
                {protectedStep ? ui("登记成功回执", "Record receipt", "登記成功回執", "성공 영수증 등록", "成功時の受付番号を登録") :
                  execution?.status === "failed" ? ui("新建独立运行", "Start a separate run", "新建獨立執行", "새로 독립 실행", "個別に新規実行") :
                  execution?.status === "waiting-approval"
                  ? ui("批准并继续", "Approve", "批准並繼續", "승인 후 계속", "承認して続行")
                  : execution?.status === "paused-breakpoint"
                    ? ui("继续", "Continue", "繼續", "계속", "続行")
                    : ui("执行一步", "Step", "執行一步", "한 단계 실행", "ステップ実行")}
              </button>
              <button
                type="button"
                disabled={pending || dirty || !graph || protectedStep || execution?.status === "failed" || execution?.status === "waiting-approval" || execution?.status === "paused-breakpoint"}
                onClick={() => void runToBoundary()}
                className="rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-200 disabled:opacity-40"
              >
                {ui("运行至暂停或结束", "Run until paused", "執行至暫停或結束", "일시 중지 또는 종료까지 실행", "一時停止または終了まで実行")}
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
                <p className="text-xs text-slate-400">{ui("暂无运行记录。", "No execution events.", "暫無執行記錄。", "실행 기록이 없습니다.", "実行履歴はありません。")}</p>
              )}
            </div>
            <WorkflowDebuggerClosurePanel
              key={activeKey + (debuggerExecutionId || "") + (execution?.updatedAt || "")}
              onSelect={(id) => {
                const run = runs.find((entry) => entry.id === id);
                if (run) locate(run, false);
                else setError(ui("该记录已不在本机历史中。", "This run is no longer in local history.", "該記錄已不在本機歷程中。", "로컬 기록에서 찾을 수 없습니다.", "ローカル履歴に見つかりません。"));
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
                <p className="text-sm font-semibold text-slate-100">{ui("发布检查", "Release checks", "發布檢查", "출시 점검", "リリースチェック")}</p>
                <p className="mt-1 text-sm text-slate-300">
                  {!promotion
                    ? ui("暂无检查结果", "No checks available", "暫無檢查結果", "점검 결과 없음", "確認結果なし")
                    : promotion.latestAcceptance
                      ? t(
                          `最近通过的记录 · ${acceptanceChecks.filter(Boolean).length}/${acceptanceChecks.length} 项`,
                          `Last passing run · ${acceptanceChecks.filter(Boolean).length}/${acceptanceChecks.length} checks`,
                        )
                      : ui("暂无通过的本机检查记录。", "No passing local check on file.", "暫無通過的本機檢查記錄。", "통과한 로컬 점검 기록이 없습니다.", "合格したローカル検証はありません。")}
                </p>
              </div>
              <div className="flex gap-2">
                <span
                  className={`flow-status border px-2 py-1 text-xs font-semibold ${statusTone(promotion?.localStatus || "evidence-needed")}`}
                >
                  {ui("本机", "Local", "本機", "이 기기", "このデバイス")} · {tr(promotion?.localStatus || "pending")}
                </span>
                <span
                  className={`flow-status border px-2 py-1 text-xs font-semibold ${statusTone(promotion?.productionStatus || "blocked")}`}
                >
                  {ui("生产", "Production", "生產", "운영", "本番")} · {tr(promotion?.productionStatus || "pending")}
                </span>
              </div>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <p className="text-xs text-slate-400">{ui("运行配置", "Runtime profile", "執行設定", "실행 설정", "実行設定")}</p>
                <p className="mt-1 text-xs text-slate-200">
                  {graph?.runtimeProfile
                    ? `${workflowLabel(graph.runtimeProfile.label, locale)} · ${graph.runtimeProfile.model === "active" ? tr("active") : graph.runtimeProfile.model} · ${graph.runtimeProfile.contextWindow / 1024}K`
                    : ui("未指定", "Not pinned", "未指定", "지정 안 됨", "未指定")}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">{ui("最近通过的检查记录", "Latest receipt", "最近通過的檢查記錄", "최근 통과한 점검", "直近で合格した検証")}</p>
                <p className="mt-1 truncate font-mono text-xs text-slate-200">
                  {promotion?.latestAcceptance?.reportDigest || ui("暂无记录", "No record", "暫無記錄", "기록 없음", "履歴なし")}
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
                {ui("运行本机检查", "Run local acceptance", "執行本機檢查", "로컬 점검 실행", "ローカル検証を実行")}
              </button>
              {endpoint ? (
                <button
                  type="button"
                  onClick={() => void copyExample()}
                  className="rounded-lg border border-white/10 bg-white/5 px-4 py-2 text-xs text-slate-200"
                >
                  {copiedEndpoint === endpoint ? ui("已复制", "Copied", "已複製", "복사됨", "コピー済み") : ui("复制调用示例", "Copy API example", "複製呼叫示例", "호출 예시 복사", "呼び出し例をコピー")}
                </button>
              ) : null}
            </div>
            {endpoint ? (
              <p className="mt-3 break-all border-t border-white/10 pt-3 font-mono text-xs text-cyan-200">
                POST {endpoint}
              </p>
            ) : (
              <p className="mt-3 border-t border-white/10 pt-3 text-xs text-slate-400">
                {ui("发布后可通过兼容 OpenAI 的接口调用此版本。", "Publish this version to generate an OpenAI-compatible endpoint.", "發布後可通過兼容 OpenAI 的接口呼叫此版本。", "게시 후 OpenAI 호환 API로 호출할 수 있습니다.", "公開後は OpenAI 互換の API で呼び出せます。")}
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
