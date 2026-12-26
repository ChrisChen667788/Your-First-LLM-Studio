"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { DeferredSection } from "@/components/layout/DeferredSection";
import { useLocale } from "@/components/layout/LocaleProvider";
import {
  StudioIdentityBand,
  StudioSurface,
} from "@/components/layout/StudioPageShell";
import {
  deleteRetrievalDocument,
  importRetrievalPath,
  inspectRetrievalPath,
  loadRetrievalSnapshot,
  loadRetrievalQueryReplay,
  runRetrievalProbe,
  saveRetrievalDocument,
} from "@/features/retrieval/actions";
import type {
  RetrievalEditor,
  RetrievalPathInspection,
  RetrievalQueryReplayEntry,
  RetrievalQueryReplaySummary,
  RetrievalSnapshot,
} from "@/features/retrieval/contracts";
import type {
  AgentKnowledgeDocument,
  AgentRetrievalEvidenceMode,
  AgentRetrievalScope,
  AgentRetrievalSourcePreference,
  AgentRetrievalSummary,
} from "@/lib/agent/types";
import { RagGovernancePanel } from "@/features/retrieval/RagGovernancePanel";
import { DatasetIndexControls } from "./DatasetIndexControls";
import type { RetrievalAccess } from "./contracts";

function actionError(reason: unknown, message: string) {
  if (!(reason instanceof Error) || !reason.message || reason.message === "Failed to fetch") return message;
  return message + " " + reason.message;
}

const EMPTY_EDITOR: RetrievalEditor = {
  title: "",
  source: "",
  tagsText: "",
  content: "",
};

function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.035] px-4 py-3">
      <p className="text-[10px] uppercase tracking-[0.2em] text-slate-500">{label}</p>
      <p className="mt-2 text-xl font-semibold text-white">{value}</p>
    </div>
  );
}

export function RetrievalStudioShell() {
  const [connection, setConnection] = useState({ access: { datasetId: "default" } as RetrievalAccess, revision: 0 });
  return <RetrievalWorkspace key={connection.revision} access={connection.access} onConnect={(access) => setConnection((current) => ({ access, revision: current.revision + 1 }))} />;
}

function RetrievalWorkspace({ access, onConnect }: { access: RetrievalAccess; onConnect: (access: RetrievalAccess) => void }) {
  const { locale } = useLocale();
  const en = locale.startsWith("en");
  const [snapshot, setSnapshot] = useState<RetrievalSnapshot | null>(null);
  const [editor, setEditor] = useState<RetrievalEditor>(EMPTY_EDITOR);
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [importPath, setImportPath] = useState("");
  const [importTags, setImportTags] = useState("");
  const [recursive, setRecursive] = useState(true);
  const [inspection, setInspection] = useState<RetrievalPathInspection | null>(null);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<AgentRetrievalScope>("all");
  const [sourcePreference, setSourcePreference] =
    useState<AgentRetrievalSourcePreference>("balanced");
  const [evidenceMode, setEvidenceMode] =
    useState<AgentRetrievalEvidenceMode>("compact");
  const [results, setResults] = useState<AgentRetrievalSummary | null>(null);
  const [queryReplay, setQueryReplay] =
    useState<RetrievalQueryReplaySummary | null>(null);
  const [activeReplay, setActiveReplay] =
    useState<RetrievalQueryReplayEntry | null>(null);
  const [pending, setPending] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const copy = useMemo(
    () => ({
      title: en ? "Knowledge base" : "知识库",
      description: en
        ? "Import documents, search their text and check the cited passages."
        : "导入文档后，输入问题查看匹配片段和出处。",
    }),
    [en],
  );

  const load = useCallback(async (documentId?: string) => {
    setPending("load");
    setError("");
    try {
      const next = await loadRetrievalSnapshot(documentId, access);
      setSnapshot(next);
      setSelectedDocumentId(documentId || "");
    } catch (loadError) {
      setError(actionError(loadError, en ? "Could not open the knowledge base. Check the dataset and key." : "无法读取知识库，请检查数据集名称和密钥。"));
    } finally {
      setPending("");
    }
  }, [access, en]);

  const loadReplay = useCallback(async () => {
    try {
      const replay = await loadRetrievalQueryReplay(12, access);
      setQueryReplay(replay);
      setActiveReplay((current) => current || replay.entries[0] || null);
    } catch (replayError) {
      setError(actionError(replayError, en ? "Could not load query history. Refresh to retry." : "无法读取检索记录，请刷新重试。"));
    }
  }, [access, en]);

  useEffect(() => {
    void load();
    void loadReplay();
  }, [load, loadReplay]);

  function editDocument(document: AgentKnowledgeDocument) {
    setEditor({
      id: document.id,
      title: document.title,
      source: document.source || "",
      tagsText: document.tags.join(", "),
      content: document.content,
    });
    void load(document.id);
  }

  async function saveDocument() {
    if (!editor.title.trim() || !editor.content.trim()) {
      setError(en ? "Title and content are required." : "标题与内容不能为空。");
      return;
    }
    setPending("save");
    setError("");
    try {
      const payload = await saveRetrievalDocument(editor, access);
      setMessage(en ? "Knowledge document saved." : "知识文档已保存。");
      editDocument(payload.document);
    } catch (saveError) {
      setError(actionError(saveError, en ? "Could not save the document. Check its contents and permissions." : "保存失败，请检查文档内容和写入权限。"));
    } finally {
      setPending("");
    }
  }

  async function removeDocument(document: AgentKnowledgeDocument) {
    if (!window.confirm(en ? `Delete ${document.title}?` : `从知识库删除“${document.title}”？删除后无法恢复。`)) return;
    setPending(`delete:${document.id}`);
    setError("");
    try {
      await deleteRetrievalDocument(document.id, access);
      if (editor.id === document.id) setEditor(EMPTY_EDITOR);
      setMessage(en ? "Knowledge document removed." : "知识文档已删除。");
      await load();
    } catch (deleteError) {
      setError(actionError(deleteError, en ? "Could not delete the document. Refresh the list to retry." : "删除失败，请刷新列表重试。"));
    } finally {
      setPending("");
    }
  }

  async function inspectPath() {
    if (!importPath.trim()) return;
    setPending("inspect");
    setError("");
    try {
      const payload = await inspectRetrievalPath({
        path: importPath.trim(),
        recursive,
        tags: importTags,
      }, access);
      setInspection({
        ...payload.inspection,
        supportedExtensions: payload.supportedExtensions,
      });
      setMessage(
        en
          ? `${payload.inspection.importableCount} importable files found.`
          : `发现 ${payload.inspection.importableCount} 个可导入文件。`,
      );
    } catch (inspectError) {
      setError(actionError(inspectError, en ? "Could not read the path. Check its location and permissions." : "无法读取路径，请检查文件位置和权限。"));
    } finally {
      setPending("");
    }
  }

  async function importPathNow() {
    if (!importPath.trim()) return;
    setPending("import");
    setError("");
    try {
      const payload = await importRetrievalPath({
        path: importPath.trim(),
        recursive,
        tags: importTags,
      }, access);
      setInspection({
        ...payload.inspection,
        supportedExtensions: payload.supportedExtensions,
      });
      setMessage(
        en
          ? `${payload.importedCount} documents imported.`
          : `已导入 ${payload.importedCount} 个文档。`,
      );
      await load();
    } catch (importError) {
      setError(actionError(importError, en ? "Could not import files. Check the file type and permissions." : "导入失败，请先检查文件格式和读取权限。"));
    } finally {
      setPending("");
    }
  }

  async function runQuery() {
    if (!query.trim()) return;
    setPending("query");
    setError("");
    setMessage("");
    setResults(null);
    setActiveReplay(null);
    try {
      const payload = await runRetrievalProbe({
        query: query.trim(),
        scope,
        sourcePreference,
        evidenceMode,
      }, access);
      setResults(payload.retrieval);
      setActiveReplay(payload.replay);
      await loadReplay();
    } catch (queryError) {
      setError(actionError(queryError, en ? "Search failed. Check your connection and retry." : "检索失败，请检查连接后重试。"));
    } finally {
      setPending("");
    }
  }

  function restoreReplay(entry: RetrievalQueryReplayEntry) {
    setActiveReplay(entry);
    setResults(entry.retrieval);
    setQuery(entry.query);
    setScope(entry.scope || "all");
    setSourcePreference(entry.sourcePreference || "balanced");
    setEvidenceMode(entry.evidenceMode || "compact");
  }

  const stats = snapshot?.stats;
  const selectedChunks = snapshot?.chunks || [];
  const activeDiagnostics = activeReplay?.diagnostics || [];

  return (
    <StudioSurface accent="cyan" className="flex flex-col gap-4">
      <StudioIdentityBand
        accent="cyan"
        className="mb-0"
        eyebrow=""
        title={copy.title}
        description={copy.description}
        side={
          <div className="flex flex-wrap gap-2">
            <Link href="/agent" className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-200 hover:bg-white/10">
              {en ? "Use in Agent" : "打开对话"}
            </Link>
            <Link href="/experiments" className="rounded-xl border border-cyan-300/20 bg-cyan-400/10 px-4 py-2 text-sm text-cyan-50 hover:bg-cyan-400/20">
              {en ? "Open evidence" : "实验记录"}
            </Link>
          </div>
        }
      />

      <DatasetIndexControls en={en} access={access} state={snapshot?.indexState} onConnect={onConnect} onChanged={() => load(selectedDocumentId || undefined)} />

      {(error || message) && (
        <div role={error ? "alert" : "status"} className={`break-words rounded-2xl border px-4 py-3 text-sm ${error ? "border-rose-400/20 bg-rose-400/10 text-rose-100" : "border-emerald-400/20 bg-emerald-400/10 text-emerald-100"}`}>
          {error || message}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(340px,0.75fr)]">
        <div className="space-y-4">
          <section className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">{en ? "Knowledge index" : "知识索引"}</p>
                <p className="mt-2 text-sm text-slate-400"><span className="break-all">{snapshot?.workspaceRoot || "—"}</span></p>
              </div>
              <button type="button" disabled={!!pending} onClick={() => void load(selectedDocumentId || undefined)} className="disabled:cursor-not-allowed disabled:opacity-50 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-200 hover:bg-white/10">
                {pending === "load" ? (en ? "Refreshing..." : "刷新中...") : en ? "Refresh" : "刷新"}
              </button>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Metric label={en ? "Documents" : "文档"} value={stats?.documentCount ?? "—"} />
              <Metric label={en ? "Chunks" : "文档片段"} value={stats?.chunkCount ?? "—"} />
              <Metric label={en ? "Avg chars" : "每段平均字符数"} value={stats?.avgChunkChars?.toFixed(1) ?? "—"} />
              <Metric label={en ? "Avg tokens" : "每段平均 token 数"} value={stats?.avgChunkTokens?.toFixed(1) ?? "—"} />
            </div>
          </section>

          <section className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">{en ? "Path import" : "从本机导入"}</p>
                <p className="mt-2 text-sm text-slate-400">{en ? "Probe before indexing a local file or directory." : "输入文件或文件夹的绝对路径。选择“检查路径”可预览文件。"}</p>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input type="checkbox" checked={recursive} onChange={(event) => { setRecursive(event.target.checked); setInspection(null); }} />
                {en ? "Recursive" : "包含子文件夹"}
              </label>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_220px]">
              <input aria-label={en ? "Absolute file or folder path" : "文件或文件夹绝对路径"} value={importPath} onChange={(event) => { setImportPath(event.target.value); setInspection(null); }} placeholder={en ? "/absolute/path/to/docs" : "本地绝对路径"} className="rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none" />
              <input aria-label={en ? "Import tags" : "导入标签"} value={importTags} onChange={(event) => setImportTags(event.target.value)} placeholder={en ? "tags, comma separated" : "标签，逗号分隔"} className="rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none" />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {(snapshot?.recommendedImportPaths || []).map((path) => (
                <button key={path} type="button" onClick={() => { setImportPath(path); setInspection(null); }} className="max-w-full truncate rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10" title={path}>
                  {path}
                </button>
              ))}
            </div>
            <div className="mt-4 flex gap-2">
              <button type="button" disabled={!!pending || !importPath.trim()} onClick={() => void inspectPath()} className="disabled:cursor-not-allowed disabled:opacity-50 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-slate-100 hover:bg-white/10">
                {pending === "inspect" ? (en ? "Inspecting..." : "检查中...") : en ? "Inspect" : "检查路径"}
              </button>
              <button type="button" disabled={!!pending || !importPath.trim()} onClick={() => void importPathNow()} className="disabled:cursor-not-allowed disabled:opacity-50 rounded-xl border border-cyan-300/20 bg-cyan-400/15 px-4 py-2 text-sm font-semibold text-cyan-50 hover:bg-cyan-400/25">
                {pending === "import" ? (en ? "Importing..." : "导入中...") : en ? "Import" : "导入"}
              </button>
            </div>
            {inspection && (
              <div className="mt-4 rounded-2xl border border-white/10 bg-black/20 p-3 text-xs text-slate-300">
                <p>{inspection.kind} · {inspection.importableCount}/{inspection.totalFiles} {en ? "importable" : "可导入"}</p>
                <div className="mt-2 space-y-1 text-slate-500">
                  {inspection.previewFiles.slice(0, 5).map((file) => <p key={file} className="truncate" title={file}>{file}</p>)}
                </div>
              </div>
            )}
          </section>

          <section className="grid gap-4 2xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]">
            <div className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">{en ? "Documents" : "文档"}</p>
                <span className="text-xs text-slate-500">{snapshot?.documents.length || 0}</span>
              </div>
              <div className="mt-3 max-h-[520px] space-y-2 overflow-auto pr-1">
                {snapshot?.documents.length ? snapshot.documents.map((document) => (
                  <div key={document.id} className={`rounded-2xl border p-3 ${editor.id === document.id ? "border-cyan-300/30 bg-cyan-400/10" : "border-white/10 bg-black/20"}`}>
                    <button type="button" onClick={() => editDocument(document)} className="w-full text-left">
                      <p className="truncate text-sm font-semibold text-white">{document.title}</p>
                      <p className="mt-1 text-xs text-slate-500">{document.chunkCount} {en ? "chunks" : "个片段"} · {document.tags.join(", ") || "--"}</p>
                    </button>
                    <button type="button" disabled={!!pending} onClick={() => void removeDocument(document)} className="disabled:cursor-not-allowed disabled:opacity-50 mt-2 text-xs text-rose-200 hover:text-rose-100">
                      {pending === `delete:${document.id}` ? (en ? "Deleting..." : "删除中...") : en ? "Delete" : "删除"}
                    </button>
                  </div>
                )) : <p className="text-sm text-slate-500">{en ? "No indexed documents." : "暂无文档。导入文件或新建文档后即可检索。"}</p>}
              </div>
            </div>

            <div className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">{editor.id ? (en ? "Edit document" : "编辑文档") : en ? "New document" : "新建文档"}</p>
                <button type="button" onClick={() => { setEditor(EMPTY_EDITOR); setSelectedDocumentId(""); }} className="text-xs text-slate-400 hover:text-white">{en ? "Reset" : "重置"}</button>
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <input aria-label={en ? "Document title" : "文档标题"} value={editor.title} onChange={(event) => setEditor((current) => ({ ...current, title: event.target.value }))} placeholder={en ? "Document title" : "文档标题"} className="rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none" />
                <input aria-label={en ? "Source" : "来源"} value={editor.source} onChange={(event) => setEditor((current) => ({ ...current, source: event.target.value }))} placeholder={en ? "Source path or URL" : "来源路径或 URL"} className="rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none" />
              </div>
              <input aria-label={en ? "Document tags" : "文档标签"} value={editor.tagsText} onChange={(event) => setEditor((current) => ({ ...current, tagsText: event.target.value }))} placeholder={en ? "Tags" : "标签"} className="mt-3 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none" />
              <textarea aria-label={en ? "Document text" : "文档正文"} value={editor.content} onChange={(event) => setEditor((current) => ({ ...current, content: event.target.value }))} rows={10} placeholder={en ? "Knowledge content" : "粘贴或输入正文"} className="mt-3 w-full rounded-2xl border border-white/10 bg-black/20 px-3 py-3 text-sm leading-6 text-white outline-none" />
              <button type="button" disabled={!!pending} onClick={() => void saveDocument()} className="disabled:cursor-not-allowed disabled:opacity-50 mt-3 rounded-xl border border-cyan-300/20 bg-cyan-400/15 px-4 py-2 text-sm font-semibold text-cyan-50 hover:bg-cyan-400/25">
                {pending === "save" ? (en ? "Saving..." : "保存中...") : en ? "Save document" : "保存文档"}
              </button>
              {selectedChunks.length > 0 && (
                <div className="mt-4 max-h-[280px] space-y-2 overflow-auto border-t border-white/10 pt-4">
                  {selectedChunks.map((chunk) => (
                    <div key={chunk.id} className="rounded-2xl border border-white/10 bg-black/20 p-3">
                      <p className="text-xs font-semibold text-white">#{chunk.order} · {chunk.charCount} chars · {chunk.tokenEstimate} tok</p>
                      <pre className="mt-2 whitespace-pre-wrap text-xs leading-5 text-slate-300">{chunk.content}</pre>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>

        <aside className="rounded-3xl border border-white/10 bg-slate-950/75 p-4 xl:sticky xl:top-[5.25rem] xl:max-h-[calc(100vh-6.5rem)] xl:overflow-auto">
          <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">{en ? "Test search" : "检索测试"}</p>
          <textarea aria-label={en ? "Question" : "检索问题"} value={query} onChange={(event) => setQuery(event.target.value)} rows={5} placeholder={en ? "Ask against indexed knowledge" : "输入要查找的问题或关键词"} className="mt-3 w-full rounded-2xl border border-white/10 bg-black/20 px-3 py-3 text-sm leading-6 text-white outline-none" />
          <div className="mt-3 grid gap-2 sm:grid-cols-3 xl:grid-cols-1 2xl:grid-cols-3">
            <select aria-label={en ? "Search scope" : "检索范围"} value={scope} onChange={(event) => setScope(event.target.value as AgentRetrievalScope)} className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white">
              <option value="all">{en ? "All sources" : "全部来源"}</option>
              <option value="knowledge-base">{en ? "Knowledge only" : "仅知识库"}</option>
              <option value="benchmark-builtins">{en ? "Benchmark refs" : "评测参考资料"}</option>
            </select>
            <select aria-label={en ? "Source priority" : "来源优先级"} value={sourcePreference} onChange={(event) => setSourcePreference(event.target.value as AgentRetrievalSourcePreference)} className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white">
              <option value="balanced">{en ? "Balanced" : "平衡"}</option>
              <option value="knowledge-first">{en ? "Knowledge first" : "知识优先"}</option>
              <option value="benchmark-first">{en ? "Benchmark first" : "评测资料优先"}</option>
            </select>
            <select aria-label={en ? "Excerpt length" : "片段长度"} value={evidenceMode} onChange={(event) => setEvidenceMode(event.target.value as AgentRetrievalEvidenceMode)} className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white">
              <option value="compact">{en ? "Compact" : "简短片段"}</option>
              <option value="expanded">{en ? "Expanded" : "完整片段"}</option>
            </select>
          </div>
          <button type="button" disabled={!!pending || !query.trim()} onClick={() => void runQuery()} className="disabled:cursor-not-allowed disabled:opacity-50 mt-3 w-full rounded-xl border border-cyan-300/20 bg-cyan-400/15 px-4 py-2.5 text-sm font-semibold text-cyan-50 hover:bg-cyan-400/25">
            {pending === "query" ? (en ? "Running..." : "检索中...") : en ? "Run retrieval" : "检索"}
          </button>

          <div className="mt-4 rounded-2xl border border-white/10 bg-black/20 p-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] uppercase tracking-[0.2em] text-cyan-300">
                  {en ? "Recent queries" : "最近检索"}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {queryReplay
                    ? en ? `${queryReplay.totals.entryCount} queries · ${queryReplay.totals.diagnosticLabelCount} diagnostics` : `${queryReplay.totals.entryCount} 条记录 · ${queryReplay.totals.diagnosticLabelCount} 项检查`
                    : en ? "No replay loaded." : "暂未载入历史记录。"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadReplay()}
                className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
              >
                {en ? "Reload" : "刷新"}
              </button>
            </div>
            <div className="mt-3 max-h-[220px] space-y-2 overflow-auto pr-1">
              {queryReplay?.entries.length ? queryReplay.entries.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => restoreReplay(entry)}
                  className={`w-full rounded-2xl border px-3 py-2 text-left transition ${
                    activeReplay?.id === entry.id
                      ? "border-cyan-300/30 bg-cyan-400/10"
                      : "border-white/10 bg-white/[0.035] hover:bg-white/[0.07]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="line-clamp-2 text-xs font-semibold text-white">{entry.query}</span>
                    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] uppercase tracking-[0.14em] ${
                      entry.lowConfidence
                        ? "border-amber-300/20 bg-amber-400/10 text-amber-100"
                        : "border-emerald-300/20 bg-emerald-400/10 text-emerald-100"
                    }`}>
                      {entry.lowConfidence ? (en ? "Low confidence" : "相关性较低") : (en ? "Matched" : "已匹配")}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {entry.hitCount} {en ? "matches" : "个匹配片段"} · {en ? "top" : "最高分"} {entry.topScore.toFixed(2)} · {new Date(entry.createdAt).toLocaleString()}
                  </p>
                </button>
              )) : (
                <p className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2 text-xs text-slate-500">
                  {en ? "Run a query to create the first replay." : "检索后可在此查看历史结果。"}
                </p>
              )}
            </div>
          </div>

          {activeDiagnostics.length ? (
            <div className="mt-4 rounded-2xl border border-white/10 bg-black/20 p-3">
              <p className="text-[10px] uppercase tracking-[0.2em] text-amber-200">
                {en ? "Citation diagnostics" : "引用检查"}
              </p>
              <div className="mt-3 space-y-2">
                {activeDiagnostics.slice(0, 8).map((item) => (
                  <div key={item.id} className={`rounded-2xl border px-3 py-2 ${
                    item.severity === "fail"
                      ? "border-rose-300/20 bg-rose-400/10"
                      : item.severity === "watch"
                        ? "border-amber-300/20 bg-amber-400/10"
                        : "border-emerald-300/20 bg-emerald-400/10"
                  }`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">
                        {item.citationLabel ? `${item.citationLabel} · ` : ""}{item.label}
                      </span>
                      <span className="text-[10px] uppercase tracking-[0.14em] text-slate-400">
                        {item.severity}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-5 text-slate-400">{item.detail}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {results && (
            <div className="mt-4 space-y-3">
              <div className="flex flex-wrap gap-2 text-[10px] uppercase tracking-[0.16em] text-slate-300">
                <span className="rounded-full border border-white/10 bg-white/5 px-2 py-1">{en ? "Matches" : "匹配片段"} {results.hitCount}</span>
                <span className="rounded-full border border-white/10 bg-white/5 px-2 py-1">{en ? "Top score" : "最高分"} {results.topScore.toFixed(2)}</span>
                <span className={`rounded-full border px-2 py-1 ${results.lowConfidence ? "border-amber-300/20 bg-amber-400/10 text-amber-100" : "border-emerald-300/20 bg-emerald-400/10 text-emerald-100"}`}>{results.lowConfidence ? (en ? "Low confidence" : "相关性较低") : (en ? "Matched" : "已匹配")}</span>
              </div>
              {!results.results.length && <p role="status" className="mt-2 text-sm text-slate-400">{en ? "No matches. Try another term or broaden the scope." : "未找到匹配片段。请更换关键词或扩大检索范围。"}</p>}
              {results.results.map((result) => (
                <article key={result.chunkId} className="rounded-2xl border border-white/10 bg-black/20 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-xs font-semibold text-white">{result.citationLabel} {result.title}</p>
                    <span className="text-xs text-cyan-200">{result.score.toFixed(1)}</span>
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500">{result.sectionPath.join(" > ") || "--"}</p>
                  <pre className="mt-2 whitespace-pre-wrap text-xs leading-6 text-slate-300">{result.evidencePreview || result.content}</pre>
                </article>
              ))}
            </div>
          )}
        </aside>
      </div>
      <DeferredSection title={en ? "Retrieval and citation checks" : "检索与引用检查"}>
        <RagGovernancePanel locale={locale} />
      </DeferredSection>
    </StudioSurface>
  );
}
