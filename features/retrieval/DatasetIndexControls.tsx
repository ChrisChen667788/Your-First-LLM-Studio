"use client";

import { useEffect, useState } from "react";
import { mutateRetrievalIndex, previewRetrievalIndex } from "./actions";
import type { RetrievalAccess, RetrievalIndexPreview, RetrievalIndexState } from "./contracts";

export function DatasetIndexControls({ en, access, state, onConnect, onChanged }: {
  en: boolean; access: RetrievalAccess; state?: RetrievalIndexState;
  onConnect: (access: RetrievalAccess) => void; onChanged: () => Promise<void>;
}) {
  const [datasetId, setDatasetId] = useState(access.datasetId);
  const [datasetKey, setDatasetKey] = useState("");
  const [preview, setPreview] = useState<RetrievalIndexPreview | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { setPreview(null); }, [state?.stateDigest]);
  async function run(action: "preview" | "apply" | "rollback") {
    setPending(true); setError("");
    try {
      if (action === "preview") setPreview(await previewRetrievalIndex(access));
      else {
        if (!state || (action === "apply" && !preview)) return;
        await mutateRetrievalIndex(access, action === "apply" ? preview! : state, action === "apply" ? preview! : undefined);
        setPreview(null); await onChanged();
      }
    } catch (reason) { setPreview(null); setError(reason instanceof Error ? reason.message : "Index operation failed."); }
    finally { setPending(false); }
  }
  const button = "rounded-md border border-white/20 px-3 py-2 text-sm text-slate-100 hover:bg-white/10 disabled:opacity-40";
  return <section data-testid="dataset-index-controls" className="min-w-0 border-y border-white/10 py-4">
    <form className="grid min-w-0 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]" onSubmit={(event) => { event.preventDefault(); onConnect({ datasetId: datasetId.trim(), datasetKey }); }}>
      <label className="grid min-w-0 gap-1 text-xs text-slate-300">{en ? "Dataset" : "数据集"}<input required pattern={"[a-zA-Z0-9][a-zA-Z0-9_\\-]*"} maxLength={64} value={datasetId} onChange={(event) => setDatasetId(event.target.value)} className="min-w-0 rounded-md border border-white/20 bg-black/20 px-3 py-2 text-sm" /></label>
      <label className="grid min-w-0 gap-1 text-xs text-slate-300">{en ? "Dataset key" : "数据集密钥"}<input type="password" autoComplete="off" value={datasetKey} onChange={(event) => setDatasetKey(event.target.value)} className="min-w-0 rounded-md border border-white/20 bg-black/20 px-3 py-2 text-sm" /></label>
      <button type="submit" disabled={pending} className={button}>{en ? "Connect" : "连接"}</button>
    </form>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <span className="break-all text-xs text-slate-400">{access.datasetId} / {en ? "Revision" : "修订"} {state?.revision ?? "--"}</span>
      <button type="button" className={button} disabled={pending || !state} onClick={() => void run("preview")}>{en ? "Preview re-index" : "预览重建"}</button>
      <button type="button" className={button} disabled={pending || !preview} onClick={() => void run("apply")}>{en ? "Apply re-index" : "应用重建"}</button>
      <button type="button" className={button} disabled={pending || !state?.rollbackId} onClick={() => { if (window.confirm(en ? "Restore the preceding index revision?" : "恢复上一次索引修订？")) void run("rollback"); }}>{en ? "Roll back index" : "回滚索引"}</button>
    </div>
    {preview ? <dl data-testid="reindex-preview" className="mt-3 grid grid-cols-2 gap-2 break-words text-xs text-slate-300 sm:grid-cols-4">
      <div><dt>{en ? "Documents" : "文档"}</dt><dd>{preview.documentCount}</dd></div>
      <div><dt>Chunks</dt><dd>{preview.chunkCount}</dd></div>
      <div><dt>{en ? "Parser" : "解析器"}</dt><dd>{preview.targetParserRevisions.join(", ") || "--"}</dd></div>
      <div><dt>{en ? "Index" : "索引"}</dt><dd>{preview.targetIndexRevision}</dd></div>
    </dl> : null}
    {error ? <p role="alert" className="mt-3 break-words text-sm text-rose-300">{error}</p> : null}
  </section>;
}
