"use client";

import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { WorkspaceSplit } from "@/components/layout/WorkspaceSplit";
import { PanelFocus } from "@/components/layout/PanelFocus";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { DeferredSection } from "@/components/layout/DeferredSection";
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
  const ui = useInterfaceText();
  const { locale } = useLocale();
  const en = locale.startsWith("en");
  const [snapshot, setSnapshot] = useState<RetrievalSnapshot | null>(null);
  const [editor, setEditor] = useState<RetrievalEditor>(EMPTY_EDITOR);
  const [savedEditor, setSavedEditor] = useState(EMPTY_EDITOR);
  const edited = (Object.keys(EMPTY_EDITOR) as Array<keyof RetrievalEditor>).some(key => editor[key] !== savedEditor[key]);
  function canDiscard() {
    return !edited || window.confirm(ui("这篇文档有未保存的修改。放弃这些修改吗？", "Discard unsaved changes to this document?", "這篇文件有未儲存的修改。放棄這些修改嗎？", "저장하지 않은 변경 사항을 버릴까요?", "未保存の変更を破棄しますか？"));
  }
  function resetDocument() {
    if (!canDiscard()) return;
    setEditor(EMPTY_EDITOR);
    setSavedEditor(EMPTY_EDITOR);
    setSelectedDocumentId("");
    setMessage("");
    setError("");
    window.document.getElementById("kb-document-title")?.focus();
  }
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [importPath, setImportPath] = useState("");
  const [importTags, setImportTags] = useState("");
  const [recursive, setRecursive] = useState(true);
  const [inspection, setInspection] = useState<RetrievalPathInspection | null>(null);
  const [documentFilter, setDocumentFilter] = useState("");
  const [entryMode, setEntryMode] = useState<"import" | "edit">("import");
  const filteredDocuments = useMemo(() => {
    const search = documentFilter.trim().toLowerCase();
    return snapshot?.documents.filter(doc =>
      !search || [doc.title, doc.source, ...doc.tags].join(" ").toLowerCase().includes(search)
    ) ?? [];
  }, [documentFilter, snapshot]);
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<AgentRetrievalScope>("all");
  const [sourcePreference, setSourcePreference] =
    useState<AgentRetrievalSourcePreference>("balanced");
  const [evidenceMode, setEvidenceMode] =
    useState<AgentRetrievalEvidenceMode>("compact");
  const [results, setResults] = useState<AgentRetrievalSummary | null>(null);
  const [displayedSearch, setDisplayedSearch] = useState({ query: "", scope, sourcePreference, evidenceMode });
  const criteriaChanged = displayedSearch.query !== query.trim() || displayedSearch.scope !== scope ||
    displayedSearch.sourcePreference !== sourcePreference || displayedSearch.evidenceMode !== evidenceMode;
  const [queryReplay, setQueryReplay] =
    useState<RetrievalQueryReplaySummary | null>(null);
  const [activeReplay, setActiveReplay] =
    useState<RetrievalQueryReplayEntry | null>(null);
  const [pending, setPending] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const copy = useMemo(
    () => ({
      title: ui("知识库", "Knowledge base", "知識庫", "지식 베이스", "ナレッジベース"),
      description: ui("导入文档后，输入问题查看匹配片段和出处。", "Import documents, search their text and check the cited passages.", "匯入文件後，輸入問題檢視匹配片段和出處。", "문서를 가져온 후 질문을 입력하면 관련 구절과 출처를 확인할 수 있습니다.", "文書を読み込んで質問を入力すると、一致する箇所と出典を確認できます。"),
    }),
    [ui],
  );

  const load = useCallback(async (documentId?: string) => {
    setPending("load");
    setError("");
    try {
      const next = await loadRetrievalSnapshot(documentId, access);
      setSnapshot(next);
      setSelectedDocumentId(documentId || "");
    } catch (loadError) {
      setError(actionError(loadError, ui("无法读取知识库，请检查数据集名称和密钥。", "Could not open the knowledge base. Check the dataset and key.", "無法讀取知識庫，請檢查資料集名稱和密鑰。", "데이터 세트 이름과 키를 확인하세요.", "データセット名とキーを確認してください。")));
    } finally {
      setPending("");
    }
  }, [access, ui]);

  const loadReplay = useCallback(async () => {
    try {
      const replay = await loadRetrievalQueryReplay(12, access);
      setQueryReplay(replay);
      setActiveReplay((current) => current || replay.entries[0] || null);
    } catch (replayError) {
      setError(actionError(replayError, ui("无法读取检索记录，请刷新重试。", "Could not load query history. Refresh to retry.", "無法讀取檢索記錄，請重新整理重試。", "검색 기록을 불러오지 못했습니다. 새로고침하세요.", "検索履歴を取得できません。更新してください。")));
    }
  }, [access, ui]);

  useEffect(() => {
    void load();
    void loadReplay();
  }, [load, loadReplay]);

  function editDocument(document: AgentKnowledgeDocument) {
    setEntryMode("edit");
    window.requestAnimationFrame(() => window.document.getElementById("kb-document-title")?.focus());
    const stored = {
      id: document.id,
      title: document.title,
      source: document.source || "",
      tagsText: document.tags.join(", "),
      content: document.content,
    };
    setEditor(stored);
    setSavedEditor(stored);
    void load(document.id);
  }

  async function saveDocument() {
    if (!editor.title.trim() || !editor.content.trim()) {
      setError(ui("标题与内容不能为空。", "Title and content are required.", "標題與內容不能為空。", "제목과 본문을 입력하세요.", "タイトルと本文を入力してください。"));
      return;
    }
    setPending("save");
    setError("");
    try {
      const payload = await saveRetrievalDocument(editor, access);
      setMessage(ui("知识文档已保存。", "Knowledge document saved.", "知識文件已儲存。", "문서가 저장되었습니다.", "文書を保存しました。"));
      editDocument(payload.document);
    } catch (saveError) {
      setError(actionError(saveError, ui("保存失败，请检查文档内容和写入权限。", "Could not save the document. Check its contents and permissions.", "儲存失敗，請檢查文件內容和寫入權限。", "저장하지 못했습니다. 내용과 쓰기 권한을 확인하세요.", "保存できません。内容と書き込み権限を確認してください。")));
    } finally {
      setPending("");
    }
  }

  async function removeDocument(document: AgentKnowledgeDocument) {
    if (editor.id === document.id && !canDiscard()) return;
    if (!window.confirm(ui(`从知识库删除“${document.title}”？删除后无法恢复。`, `Delete ${document.title}?`, `從知識庫刪除「${document.title}」？刪除後無法復原。`, `‘${document.title}’ 문서를 삭제할까요? 되돌릴 수 없습니다.`, `「${document.title}」を削除しますか？元に戻せません。`))) return;
    setPending(`delete:${document.id}`);
    setError("");
    try {
      await deleteRetrievalDocument(document.id, access);
      if (editor.id === document.id) { setEditor(EMPTY_EDITOR); setSavedEditor(EMPTY_EDITOR); }
      setMessage(ui("知识文档已删除。", "Knowledge document removed.", "知識文件已刪除。", "문서가 삭제되었습니다.", "文書を削除しました。"));
      await load();
    } catch (deleteError) {
      setError(actionError(deleteError, ui("删除失败，请刷新列表重试。", "Could not delete the document. Refresh the list to retry.", "刪除失敗，請重新整理列表重試。", "삭제하지 못했습니다. 목록을 새로고침하세요.", "削除できません。一覧を更新してください。")));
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
        ui(`发现 ${payload.inspection.importableCount} 个可导入文件。`, `${payload.inspection.importableCount} importable files found.`, `找到 ${payload.inspection.importableCount} 個可匯入檔案。`, `가져올 수 있는 파일 ${payload.inspection.importableCount}개를 찾았습니다.`, `読み込み可能なファイルが ${payload.inspection.importableCount} 件あります。`),
      );
    } catch (inspectError) {
      setError(actionError(inspectError, ui("无法读取路径，请检查文件位置和权限。", "Could not read the path. Check its location and permissions.", "無法讀取路徑，請檢查檔案位置和權限。", "경로를 읽지 못했습니다. 위치와 권한을 확인하세요.", "パスを読み取れません。場所と権限を確認してください。")));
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
        ui(`已导入 ${payload.importedCount} 个文档。`, `${payload.importedCount} documents imported.`, `已匯入 ${payload.importedCount} 份文件。`, `문서 ${payload.importedCount}개를 가져왔습니다.`, `文書を ${payload.importedCount} 件読み込みました。`),
      );
      await load();
    } catch (importError) {
      setError(actionError(importError, ui("导入失败，请先检查文件格式和读取权限。", "Could not import files. Check the file type and permissions.", "匯入失敗，請先檢查檔案格式和讀取權限。", "가져오지 못했습니다. 파일 형식과 읽기 권한을 확인하세요.", "読み込めません。形式と読み取り権限を確認してください。")));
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
      setDisplayedSearch({query: query.trim(), scope, sourcePreference, evidenceMode});
      setResults(payload.retrieval);
      setActiveReplay(payload.replay);
      await loadReplay();
    } catch (queryError) {
      setError(actionError(queryError, ui("检索失败，请检查连接后重试。", "Search failed. Check your connection and retry.", "檢索失敗，請檢查連線後重試。", "검색하지 못했습니다. 연결을 확인하고 다시 시도하세요.", "検索できません。接続を確認して再試行してください。")));
    } finally {
      setPending("");
    }
  }

  function restoreReplay(entry: RetrievalQueryReplayEntry) {
    setActiveReplay(entry);
    setDisplayedSearch({ query: entry.query.trim(), scope: entry.scope || "all",
      sourcePreference: entry.sourcePreference || "balanced", evidenceMode: entry.evidenceMode || "compact" });
    setResults(entry.retrieval);
    setQuery(entry.query);
    setScope(entry.scope || "all");
    setSourcePreference(entry.sourcePreference || "balanced");
    setEvidenceMode(entry.evidenceMode || "compact");
  }

  const stats = snapshot?.stats;
  const selectedChunks = editor.id && selectedDocumentId === editor.id ? snapshot?.chunks || [] : [];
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
            <a href="#kb-question" className="kb-jump studio-primary studio-link">{ui("跳到检索", "Test search", "跳到檢索", "검색으로 이동", "検索へ移動")} <StudioIcon name="arrowDown" size={15}/></a>
            <Link href="/agent" className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm text-slate-200 hover:bg-white/10">
              {ui("打开对话", "Open chat", "打開對話", "채팅 열기", "チャットを開く")}
            </Link>
            <Link href="/experiments" className="rounded-xl border border-cyan-300/20 bg-cyan-400/10 px-4 py-2 text-sm text-cyan-50 hover:bg-cyan-400/20">
              {ui("实验记录", "Experiments", "實驗記錄", "실험 기록", "実験履歴")}
            </Link>
          </div>
        }
      />

      <details className="kb-connection">
        <summary>{ui("数据集与索引设置", "Dataset & index settings", "資料集與索引設定", "데이터 세트 및 인덱스 설정", "データセットと索引の設定")} · {access.datasetId}</summary>
      <DatasetIndexControls en={en} access={access} state={snapshot?.indexState} onConnect={next => { if (canDiscard()) onConnect(next); }} onChanged={() => load(selectedDocumentId || undefined)} />

        {snapshot?.workspaceRoot && <p className="break-all py-2 text-xs text-slate-400">{snapshot.workspaceRoot}</p>}
      </details>
      {(error || message) && (
        <div role={error ? "alert" : "status"} className={`break-words rounded-2xl border px-4 py-3 text-sm ${error ? "border-rose-400/20 bg-rose-400/10 text-rose-100" : "border-emerald-400/20 bg-emerald-400/10 text-emerald-100"}`}>
          {error || message}
        </div>
      )}

      <WorkspaceSplit layout="retrieval" revealTarget="kb-question" className="kb-grid grid gap-4">
        <div className="space-y-4">
          <section className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.22em] text-cyan-300"><StudioIcon name="library"/>{ui("知识索引", "Knowledge index", "知識索引", "지식 인덱스", "ナレッジ索引")}</p>
                <p className="mt-1 text-sm text-slate-400">{ui("本地数据集", "Local dataset", "本地資料集", "로컬 데이터 세트", "ローカルデータセット")} · {access.datasetId}</p>
              </div>
              <button type="button" disabled={!!pending} onClick={() => void load(selectedDocumentId || undefined)} className="studio-link disabled:cursor-not-allowed disabled:opacity-50 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-200 hover:bg-white/10">
                <StudioIcon name="refresh" size={15}/>{pending === "load" ? (ui("刷新中...", "Refreshing...", "重新整理中…", "새로고침 중…", "更新中…")) : ui("刷新", "Refresh", "重新整理", "새로고침", "更新")}
              </button>
            </div>
            <div className="kb-counts mt-4 grid grid-cols-2 xl:grid-cols-4">
              <Metric label={ui("文档", "Documents", "文件", "문서", "文書")} value={stats?.documentCount ?? "—"} />
              <Metric label={ui("文档片段", "Chunks", "文件片段", "문서 구절", "文書の抜粋")} value={stats?.chunkCount ?? "—"} />
              <Metric label={ui("平均字符数", "Avg chars", "平均字元數", "평균 글자 수", "平均文字数")} value={stats?.avgChunkChars?.toFixed(1) ?? "—"} />
              <Metric label={ui("平均 token 数", "Avg tokens", "平均 token 數", "평균 토큰 수", "平均トークン数")} value={stats?.avgChunkTokens?.toFixed(1) ?? "—"} />
            </div>
          </section>

          <section className="kb-compose">
            <div className="panel-switch" role="group" aria-label={ui("添加文档", "Add documents", "添加文件", "문서 추가", "文書を追加")}>
              <button type="button" onClick={() => setEntryMode("import")} aria-pressed={entryMode === "import"}><StudioIcon name="restore" size={15}/>{ui("导入文件", "Import files", "匯入檔案", "파일 가져오기", "ファイルを読み込む")}</button>
              <button type="button" onClick={() => setEntryMode("edit")} aria-pressed={entryMode === "edit"}><StudioIcon name="file" size={15}/>
                {editor.id ? (ui("编辑文档", "Edit document", "編輯文件", "문서 편집", "文書を編集")) : (ui("粘贴文本", "Paste text", "貼上文本", "텍스트 붙여넣기", "テキストを貼り付け"))}
              </button>
            </div>
            <div hidden={entryMode !== "import"}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">{ui("从本机导入", "Path import", "從本機匯入", "로컬에서 가져오기", "このデバイスから読み込む")}</p>
                <p className="mt-2 text-sm text-slate-400">{ui("输入文件或文件夹的绝对路径。选择“检查路径”可预览文件。", "Probe before indexing a local file or directory.", "輸入檔案或資料夾的絕對路徑。選擇「檢查路徑」可預覽檔案。", "파일이나 폴더의 절대 경로를 입력하고 경로 확인을 눌러 파일을 미리 보세요.", "ファイルまたはフォルダの絶対パスを入力し、「パスを確認」でプレビューできます。")}</p>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input type="checkbox" checked={recursive} onChange={(event) => { setRecursive(event.target.checked); setInspection(null); }} />
                {ui("包含子文件夹", "Recursive", "包含子資料夾", "하위 폴더 포함", "サブフォルダを含める")}
              </label>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_220px]">
              <input aria-label={ui("文件或文件夹绝对路径", "Absolute file or folder path", "檔案或資料夾絕對路徑", "파일 또는 폴더의 절대 경로", "ファイルまたはフォルダの絶対パス")} value={importPath} onChange={(event) => { setImportPath(event.target.value); setInspection(null); }} placeholder={ui("本地绝对路径", "/absolute/path/to/docs", "本地絕對路徑", "로컬 절대 경로", "ローカルの絶対パス")} className="rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none" />
              <input aria-label={ui("导入标签", "Import tags", "匯入標籤", "가져올 태그", "読み込み用のタグ")} value={importTags} onChange={(event) => setImportTags(event.target.value)} placeholder={ui("标签，逗号分隔", "tags, comma separated", "標籤，逗號分隔", "태그를 쉼표로 구분", "タグをカンマで区切る")} className="rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none" />
            </div>
            {!!snapshot?.recommendedImportPaths?.length && <details className="mt-3 text-sm text-slate-400">
              <summary>{ui("常用目录", "Suggested locations", "常用目錄", "자주 쓰는 폴더", "よく使うフォルダ")}</summary>
              <div className="mt-2 flex flex-wrap gap-2">
              {snapshot.recommendedImportPaths.map((path) => (
                <button key={path} type="button" onClick={() => { setImportPath(path); setInspection(null); }} className="max-w-full truncate rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-300 hover:bg-white/10" title={path}>
                  {path}
                </button>
              ))}
              </div>
            </details>}
            <div className="mt-4 flex gap-2">
              <button type="button" disabled={!!pending || !importPath.trim()} onClick={() => void inspectPath()} className="disabled:cursor-not-allowed disabled:opacity-50 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-slate-100 hover:bg-white/10">
                {pending === "inspect" ? (ui("检查中...", "Inspecting...", "檢查中…", "확인 중…", "確認中…")) : ui("检查路径", "Inspect", "檢查路徑", "경로 확인", "パスを確認")}
              </button>
              <button type="button" disabled={!!pending || !importPath.trim()} onClick={() => void importPathNow()} className="studio-primary disabled:cursor-not-allowed disabled:opacity-50 rounded-xl border border-cyan-300/20 bg-cyan-400/15 px-4 py-2 text-sm font-semibold text-cyan-50 hover:bg-cyan-400/25">
                {pending === "import" ? (ui("导入中...", "Importing...", "匯入中…", "가져오는 중…", "読み込み中…")) : ui("导入", "Import", "匯入", "가져오기", "読み込む")}
              </button>
            </div>
            {inspection && (
              <div className="mt-4 rounded-2xl border border-white/10 bg-black/20 p-3 text-xs text-slate-300">
                <p>{inspection.kind} · {inspection.importableCount}/{inspection.totalFiles} {ui("可导入", "importable", "可匯入", "가져올 수 있음", "読み込み可能")}</p>
                <div className="mt-2 space-y-1 text-slate-500">
                  {inspection.previewFiles.slice(0, 5).map((file) => <p key={file} className="truncate" title={file}>{file}</p>)}
                </div>
              </div>
            )}
            </div>

            <div hidden={entryMode !== "edit"}>
            <div className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">{editor.id ? (ui("编辑文档", "Edit document", "編輯文件", "문서 편집", "文書を編集")) : ui("新建文档", "New document", "新建文件", "새 문서", "新しい文書")}</p>
                <button type="button" disabled={!!pending} onClick={resetDocument} className="text-xs text-slate-400 hover:text-white">{ui("重置", "Reset", "重設", "초기화", "リセット")}</button>
              </div>
              <div className="kb-form-status" data-edited={edited}><span>{edited ? (ui("尚未保存", "Unsaved changes", "尚未儲存", "저장 안 됨", "未保存")) : (ui("标题与正文必填", "Title and text required", "標題與正文必填", "제목과 본문 필수", "タイトルと本文は必須です"))}</span><span>{editor.content.length.toLocaleString(locale)} {ui("字", "characters", "字", "자", "文字")}</span></div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <input id="kb-document-title" aria-label={ui("文档标题", "Document title", "文件標題", "문서 제목", "文書のタイトル")} disabled={pending==="save"} value={editor.title} onChange={(event) => setEditor((current) => ({ ...current, title: event.target.value }))} placeholder={ui("文档标题", "Document title", "文件標題", "문서 제목", "文書のタイトル")} className="rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none" />
                <input aria-label={ui("来源", "Source", "來源", "출처", "入手元")} disabled={pending==="save"} value={editor.source} onChange={(event) => setEditor((current) => ({ ...current, source: event.target.value }))} placeholder={ui("来源路径或 URL", "Source path or URL", "來源路徑或 URL", "원본 경로 또는 URL", "参照元のパスまたは URL")} className="rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none" />
              </div>
              <input aria-label={ui("文档标签", "Document tags", "文件標籤", "문서 태그", "文書のタグ")} disabled={pending==="save"} value={editor.tagsText} onChange={(event) => setEditor((current) => ({ ...current, tagsText: event.target.value }))} placeholder={ui("标签", "Tags", "標籤", "태그", "タグ")} className="mt-3 w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none" />
              <textarea aria-label={ui("文档正文", "Document text", "文件正文", "문서 본문", "文書の本文")} disabled={pending==="save"} value={editor.content} onChange={(event) => setEditor((current) => ({ ...current, content: event.target.value }))} rows={7} placeholder={ui("粘贴或输入正文", "Knowledge content", "貼上或輸入正文", "본문을 붙여 넣거나 입력하세요", "本文を貼り付けるか入力してください")} className="mt-3 w-full rounded-2xl border border-white/10 bg-black/20 px-3 py-3 text-sm leading-6 text-white outline-none" />
              <button type="button" disabled={!!pending} onClick={() => void saveDocument()} className="studio-primary disabled:cursor-not-allowed disabled:opacity-50 mt-3 rounded-xl border border-cyan-300/20 bg-cyan-400/15 px-4 py-2 text-sm font-semibold text-cyan-50 hover:bg-cyan-400/25">
                {pending === "save" ? (ui("保存中...", "Saving...", "儲存中…", "저장 중…", "保存中…")) : ui("保存文档", "Save document", "儲存文件", "문서 저장", "文書を保存")}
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
            </div>
          </section>
          <section className="kb-documents">
            <div className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">{ui("文档", "Documents", "文件", "문서", "文書")}</p>
                <span className="text-xs text-slate-500">{snapshot?.documents.length || 0}</span>
              </div>
              {!!snapshot?.documents.length && <input type="search" className="mt-3 w-full px-3 py-2 text-sm"
                aria-label={ui("筛选文档", "Filter documents", "篩選文件", "문서 필터", "文書を絞り込む")} value={documentFilter}
                placeholder={ui("搜索标题、来源或标签", "Search by title, source or tag", "搜尋標題、來源或標籤", "제목, 출처 또는 태그 검색", "タイトル、出典、タグで検索")}
                onChange={event => setDocumentFilter(event.target.value)} />}
              <div className="mt-3 max-h-[520px] space-y-2 overflow-auto pr-1">
                {filteredDocuments.length ? filteredDocuments.map((document) => (
                  <div key={document.id} className={`kb-doc-row rounded-2xl border p-3 ${editor.id === document.id ? "border-cyan-300/30 bg-cyan-400/10" : "border-white/10 bg-black/20"}`}>
                    <button type="button" aria-pressed={editor.id === document.id} disabled={!!pending} onClick={() => { if(canDiscard()) editDocument(document); }} className="kb-select w-full text-left" title={document.title}>
                      <StudioIcon name="file" size={19}/>
                      <p className="truncate text-sm font-semibold text-white">{document.title}</p>
                      <p className="mt-1 text-xs text-slate-500">{document.chunkCount} {ui("个片段", "chunks", "個片段", "개 구절", "箇所")} · {document.tags.join(", ") || "--"}</p>
                    </button>
                    <button type="button" disabled={!!pending} aria-label={(ui("删除文档 ", "Delete ", "刪除文件 ", "문서 삭제 · ", "文書を削除 · ")) + document.title} onClick={() => void removeDocument(document)} className="kb-delete disabled:cursor-not-allowed disabled:opacity-50 mt-2 text-xs text-rose-200 hover:text-rose-100">
                      <StudioIcon name="trash" size={15}/>{pending === `delete:${document.id}` ? (ui("删除中...", "Deleting...", "刪除中…", "삭제 중…", "削除中…")) : ui("删除", "Delete", "刪除", "삭제", "削除")}
                    </button>
                  </div>
                )) : snapshot?.documents.length ? <button type="button" onClick={() => setDocumentFilter("")} className="text-sm text-cyan-300">
                  {ui("未找到文档，清除筛选", "No matches. Clear filter", "未找到文件，清除篩選", "문서가 없습니다. 필터 지우기", "文書が見つかりません。絞り込みを解除")}
                </button> : <p className="text-sm text-slate-500">{ui("暂无文档。导入文件或新建文档后即可检索。", "No indexed documents.", "暫無文件。匯入檔案或新建文件後即可檢索。", "문서를 가져오거나 새로 작성하면 검색할 수 있습니다.", "文書を読み込むか新規作成すると検索できます。")}</p>}
              </div>
            </div>

          </section>
        </div>

        <aside className="rounded-3xl border border-white/10 bg-slate-950/75 p-4 xl:sticky xl:top-[5.25rem] xl:max-h-[calc(100vh-6.5rem)] xl:overflow-auto">
          <div className="kb-search-head"><p className="text-xs uppercase tracking-[0.22em] text-cyan-300"><StudioIcon name="search"/>{ui("检索测试", "Test search", "檢索測試", "검색 테스트", "検索テスト")}</p>
          <PanelFocus panel=".kb-grid aside" title={ui("检索测试", "Test search", "檢索測試", "검색 테스트", "検索テスト")} /></div>
          <textarea dir="auto" id="kb-question" aria-keyshortcuts="Meta+Enter Control+Enter" aria-label={ui("检索问题", "Question", "檢索問題", "검색 질문", "検索クエリ")} value={query} onKeyDown={event => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing && query.trim() && !pending) {
              event.preventDefault();
              void runQuery();
            }
          }} onChange={(event) => setQuery(event.target.value)} rows={5} placeholder={ui("输入要查找的问题或关键词", "Ask against indexed knowledge", "輸入要查找的問題或關鍵詞", "질문이나 키워드를 입력하세요", "質問またはキーワードを入力")} className="mt-3 w-full rounded-2xl border border-white/10 bg-black/20 px-3 py-3 text-sm leading-6 text-white outline-none" />
          <div className="kb-keys" aria-hidden="true">⌘ / Ctrl + Enter</div>
          <details className="kb-options">
            <summary>{ui("检索选项", "Search options", "檢索選項", "검색 옵션", "検索設定")}{scope !== "all" || sourcePreference !== "balanced" || evidenceMode !== "compact" ? (ui(" · 已调整", " · Custom", " · 已調整", " · 변경됨", " · 変更済み")) : ""}</summary>
          <div className="mt-3 grid gap-2">
            <select aria-label={ui("检索范围", "Search scope", "檢索範圍", "검색 범위", "検索範囲")} value={scope} onChange={(event) => setScope(event.target.value as AgentRetrievalScope)} className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white">
              <option value="all">{ui("全部来源", "All sources", "全部來源", "모든 출처", "すべての出典")}</option>
              <option value="knowledge-base">{ui("仅知识库", "Knowledge only", "僅知識庫", "지식 베이스만", "ナレッジベースのみ")}</option>
              <option value="benchmark-builtins">{ui("评测参考资料", "Benchmark refs", "評測參考資料", "평가 자료", "評価用の資料")}</option>
            </select>
            <select aria-label={ui("来源优先级", "Source priority", "來源優先級", "출처 우선순위", "出典の優先順位")} value={sourcePreference} onChange={(event) => setSourcePreference(event.target.value as AgentRetrievalSourcePreference)} className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white">
              <option value="balanced">{ui("平衡", "Balanced", "平衡", "균형", "バランス")}</option>
              <option value="knowledge-first">{ui("知识优先", "Knowledge first", "知識優先", "지식 우선", "ナレッジを優先")}</option>
              <option value="benchmark-first">{ui("评测资料优先", "Benchmark first", "評測資料優先", "평가 자료 우선", "評価資料を優先")}</option>
            </select>
            <select aria-label={ui("片段长度", "Excerpt length", "片段長度", "구절 길이", "抜粋の長さ")} value={evidenceMode} onChange={(event) => setEvidenceMode(event.target.value as AgentRetrievalEvidenceMode)} className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white">
              <option value="compact">{ui("简短片段", "Compact", "簡短片段", "짧은 구절", "短い抜粋")}</option>
              <option value="expanded">{ui("完整片段", "Expanded", "完整片段", "전체 구절", "抜粋全体")}</option>
            </select>
          </div>
          </details>
          <button type="button" aria-keyshortcuts="Meta+Enter Control+Enter" disabled={!!pending || !query.trim()} onClick={() => void runQuery()} className="studio-primary disabled:cursor-not-allowed disabled:opacity-50 mt-3 w-full rounded-xl border border-cyan-300/20 bg-cyan-400/15 px-4 py-2.5 text-sm font-semibold text-cyan-50 hover:bg-cyan-400/25">
            <StudioIcon name="search" size={16}/>{pending === "query" ? (ui("检索中...", "Running...", "檢索中…", "검색 중…", "検索中…")) : ui("检索", "Run retrieval", "檢索", "검색", "検索")}
          </button>

          {results && (
            <div className="kb-result-set mt-4 space-y-3">
              {criteriaChanged && <p role="status" className="kb-outdated">
                <StudioIcon name="clock" size={15}/>
                <span>{ui("检索条件已变更，以下仍为上次结果。", "Search changed. Results still show the previous search.", "檢索條件已變更，以下仍為上次結果。", "조건이 변경되었습니다. 아래는 이전 결과입니다.", "条件が変わりました。以下は前回の結果です。")} <bdi>{displayedSearch.query}</bdi></span>
              </p>}
              <div role="status" className="flex flex-wrap gap-2 text-[10px] uppercase tracking-[0.16em] text-slate-300">
                <span className="rounded-full border border-white/10 bg-white/5 px-2 py-1">{ui("匹配片段", "Matches", "匹配片段", "일치하는 구절", "一致箇所")} {results.hitCount}</span>
                <span className="rounded-full border border-white/10 bg-white/5 px-2 py-1">{ui("最高分", "Top score", "最高分", "최고 점수", "最高点")} {results.topScore.toFixed(2)}</span>
                <span className={`rounded-full border px-2 py-1 ${results.lowConfidence ? "border-amber-300/20 bg-amber-400/10 text-amber-100" : "border-emerald-300/20 bg-emerald-400/10 text-emerald-100"}`}>{results.lowConfidence ? (ui("相关性较低", "Low confidence", "相關性較低", "관련성 낮음", "関連性が低い")) : (ui("已匹配", "Matched", "已匹配", "일치", "一致"))}</span>
              </div>
              {!results.results.length && <p role="status" className="mt-2 text-sm text-slate-400">{ui("未找到匹配片段。请更换关键词或扩大检索范围。", "No matches. Try another term or broaden the scope.", "未找到匹配片段。請更換關鍵詞或擴大檢索範圍。", "일치하는 구절이 없습니다. 키워드나 검색 범위를 바꿔 보세요.", "一致箇所がありません。キーワードを変えるか範囲を広げてください。")}</p>}
              {results.results.map((result) => (
                <article key={result.chunkId} className="rounded-2xl border border-white/10 bg-black/20 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-xs font-semibold text-white"><span className="kb-reference">{result.citationLabel}</span> <bdi>{result.title}</bdi></p>
                    <span className="kb-score">{result.score.toFixed(2)}</span>
                  </div>
                  {result.sectionPath.length>0 && <p className="mt-2 text-[11px] text-slate-500">{result.sectionPath.join("  ›  ")}</p>}
                  <pre className="mt-2 whitespace-pre-wrap text-xs leading-6 text-slate-300">{result.evidencePreview || result.content}</pre>
                </article>
              ))}
            </div>
          )}
          <div className="kb-replays mt-4 rounded-2xl border border-white/10 bg-black/20 p-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] uppercase tracking-[0.2em] text-cyan-300">
                  {ui("最近检索", "Recent queries", "最近檢索", "최근 검색", "最近の検索")}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {queryReplay
                    ? ui(`${queryReplay.totals.entryCount} 条记录 · ${queryReplay.totals.diagnosticLabelCount} 项检查`, `${queryReplay.totals.entryCount} queries · ${queryReplay.totals.diagnosticLabelCount} diagnostics`, `${queryReplay.totals.entryCount} 筆記錄 · ${queryReplay.totals.diagnosticLabelCount} 項檢查`, `기록 ${queryReplay.totals.entryCount}건 · 점검 ${queryReplay.totals.diagnosticLabelCount}건`, `履歴 ${queryReplay.totals.entryCount} 件 · 検査 ${queryReplay.totals.diagnosticLabelCount} 件`)
                    : ui("暂未载入历史记录。", "No replay loaded.", "暫未載入歷程記錄。", "아직 기록을 불러오지 않았습니다.", "履歴は未取得です。")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadReplay()}
                className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
              >
                {ui("刷新", "Reload", "重新整理", "새로고침", "更新")}
              </button>
            </div>
            <div className="mt-3 max-h-[220px] space-y-2 overflow-auto pr-1">
              {queryReplay?.entries.length ? queryReplay.entries.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={activeReplay?.id===entry.id}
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
                      {entry.lowConfidence ? (ui("相关性较低", "Low confidence", "相關性較低", "관련성 낮음", "関連性が低い")) : (ui("已匹配", "Matched", "已匹配", "일치", "一致"))}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {entry.hitCount} {ui("个匹配片段", "matches", "個匹配片段", "개 구절 일치", "箇所が一致")} · {ui("最高分", "top", "最高分", "최고 점수", "最高点")} {entry.topScore.toFixed(2)} · {new Date(entry.createdAt).toLocaleString()}
                  </p>
                </button>
              )) : (
                <p className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2 text-xs text-slate-500">
                  {ui("检索后可在此查看历史结果。", "Run a query to create the first replay.", "檢索後可在此檢視歷程結果。", "검색한 결과가 여기에 표시됩니다.", "検索履歴がここに表示されます。")}
                </p>
              )}
            </div>
          </div>

          {activeDiagnostics.length ? (
            <div className="mt-4 rounded-2xl border border-white/10 bg-black/20 p-3">
              <p className="text-[10px] uppercase tracking-[0.2em] text-amber-200">
                {ui("引用检查", "Citation diagnostics", "引用檢查", "인용 확인", "引用の確認")}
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

        </aside>
      </WorkspaceSplit>
      <DeferredSection title={ui("检索与引用检查", "Retrieval and citation checks", "檢索與引用檢查", "검색 및 인용 확인", "検索と引用の確認")}>
        <RagGovernancePanel locale={locale} />
      </DeferredSection>
    </StudioSurface>
  );
}
