"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useEffect, useState } from "react";
import { mutateRetrievalIndex, previewRetrievalIndex } from "./actions";
import type { RetrievalAccess, RetrievalIndexPreview, RetrievalIndexState } from "./contracts";

export function DatasetIndexControls({ en, access, state, onConnect, onChanged }: {
  en: boolean; access: RetrievalAccess; state?: RetrievalIndexState;
  onConnect: (access: RetrievalAccess) => void; onChanged: () => Promise<void>;
}) {
  const ui = useInterfaceText();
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
      <label className="grid min-w-0 gap-1 text-xs text-slate-300">{ui("数据集", "Dataset", "資料集", "데이터 세트", "データセット")}<input required pattern={"[a-zA-Z0-9][a-zA-Z0-9_\\-]*"} maxLength={64} value={datasetId} onChange={(event) => setDatasetId(event.target.value)} className="min-w-0 rounded-md border border-white/20 bg-black/20 px-3 py-2 text-sm" /></label>
      <label className="grid min-w-0 gap-1 text-xs text-slate-300">{ui("数据集密钥", "Dataset key", "資料集密鑰", "데이터 세트 키", "データセットキー")}<input type="password" autoComplete="off" value={datasetKey} onChange={(event) => setDatasetKey(event.target.value)} className="min-w-0 rounded-md border border-white/20 bg-black/20 px-3 py-2 text-sm" /></label>
      <button type="submit" disabled={pending} className={button}>{ui("连接", "Connect", "連線", "연결", "接続")}</button>
    </form>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <span className="break-all text-xs text-slate-400">{access.datasetId} / {ui("修订", "Revision", "修訂", "리비전", "リビジョン")} {state?.revision ?? "--"}</span>
      <button type="button" className={button} disabled={pending || !state} onClick={() => void run("preview")}>{ui("预览重建", "Preview re-index", "預覽重建", "재구축 미리보기", "再構築をプレビュー")}</button>
      <button type="button" className={button} disabled={pending || !preview} onClick={() => void run("apply")}>{ui("应用重建", "Apply re-index", "應用重建", "재구축 적용", "再構築を適用")}</button>
      <button type="button" className={button} disabled={pending || !state?.rollbackId} onClick={() => { if (window.confirm(ui("恢复上一次索引修订？", "Restore the preceding index revision?", "復原上一次索引修訂？", "이전 인덱스를 복원할까요?", "直前のインデックスに戻しますか？"))) void run("rollback"); }}>{ui("回滚索引", "Roll back index", "回復索引", "인덱스 복원", "インデックスを復元")}</button>
    </div>
    {preview ? <dl data-testid="reindex-preview" className="mt-3 grid grid-cols-2 gap-2 break-words text-xs text-slate-300 sm:grid-cols-4">
      <div><dt>{ui("文档", "Documents", "文件", "문서", "文書")}</dt><dd>{preview.documentCount}</dd></div>
      <div><dt>Chunks</dt><dd>{preview.chunkCount}</dd></div>
      <div><dt>{ui("解析器", "Parser", "解析器", "파서", "パーサー")}</dt><dd>{preview.targetParserRevisions.join(", ") || "--"}</dd></div>
      <div><dt>{ui("索引", "Index", "索引", "인덱스", "インデックス")}</dt><dd>{preview.targetIndexRevision}</dd></div>
    </dl> : null}
    {error ? <p role="alert" className="mt-3 break-words text-sm text-rose-300">{error}</p> : null}
  </section>;
}
