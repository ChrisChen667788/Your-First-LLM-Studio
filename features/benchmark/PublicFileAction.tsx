"use client";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import { useEffect, useRef, useState } from "react";
import type { PackAction, PackPreview } from "./public-operation";
import type { PublicShard } from "./public-catalog";

const api = "/api/benchmarks/public-packs";
const receiptKey = "studio.last-pack-operation";
const btn =
  "rounded-lg border border-white/20 px-3 py-2 text-sm text-slate-100 disabled:opacity-40 hover:border-cyan-300";
const mb = (n: number) => (n / 1e6).toFixed(2) + " MB";
const hash = async (data: BufferSource) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
async function post(data: object, headers: Record<string, string> = {}, file?: File, id?: string) {
  const response = await fetch(file ? api + "?id=" + encodeURIComponent(id!) : api, {
    method: "POST",
    cache: "no-store",
    redirect: "error",
    headers: { "content-type": file ? "application/octet-stream" : "application/json", ...headers },
    body: file ?? JSON.stringify(data),
  });
  const value = await response.json();
  if (!response.ok) throw Error(value.code);
  return value;
}
function remember(id: string) {
  try {
    localStorage.setItem(receiptKey, id);
  } catch {
    /* Readback still uses the in-memory ID. */
  }
  window.dispatchEvent(new CustomEvent(receiptKey, { detail: id }));
}

export function PackOutcome({ english }: { english: boolean }) {
  const [id, setId] = useState("");
  const [outcome, setOutcome] = useState<{ id: string; state: string } | null>(null);
  const status = outcome?.id === id ? outcome.state : null;
  useEffect(() => {
    function update(event?: Event) {
      let saved = "";
      try {
        saved = localStorage.getItem(receiptKey) ?? "";
      } catch {}
      const key = (event as CustomEvent<string>)?.detail || saved;
      if (!/^[a-f0-9-]{36}$/i.test(key)) return;
      setId(key);
      setOutcome(null);
    }
    update();
    window.addEventListener(receiptKey, update);
    return () => window.removeEventListener(receiptKey, update);
  }, []);
  const t = (zh: string, en: string) => (english ? en : zh);
  async function check() {
    const result = await post({ action: "status", id }).catch(() => null);
    setOutcome({ id, state: result?.id === id ? result.state : "unknown" });
  }
  if (!id) return null;
  return (
    <details className="mt-2 text-xs text-slate-300">
      <summary className="cursor-pointer">{t("检查上次文件操作", "Check last file operation")}</summary>
      <p className="break-all">
        <bdi dir="ltr">{id}</bdi>
      </p>
      <button type="button" className="text-cyan-200 underline" onClick={() => void check()}>
        {t("只查结果", "Look up outcome")}
      </button>
      {status && (
        <span role="status">
          {" "}
          ·{" "}
          {status === "completed"
            ? t("已完成。可刷新本地文件。", "Completed. Refresh local files.")
            : status === "failed"
              ? t("未完成，请重新核对。", "Failed. Review the files again.")
              : t(
                  "结果未知，请检查本地文件。不会自动重试。",
                  "Unknown. Check local files. No automatic retry.",
                )}
        </span>
      )}
    </details>
  );
}

export function PublicFileAction({
  english,
  action,
  shard,
  context,
  blocked,
  onChange,
  label,
  onError,
}: {
  english: boolean;
  action: PackAction;
  shard: PublicShard;
  context: string;
  blocked: boolean;
  onChange: () => void;
  label: string;
  onError: (code: string) => void;
}) {
  const t = (zh: string, en: string) => (english ? en : zh);
  const seq = useRef(0);
  const [review, setReview] = useState<{
    info: PackPreview;
    context: string;
    digest: string;
    file?: File;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const binding = JSON.stringify([context, action, shard.id, shard.revision, shard.sha256]);
  const current = review?.context === binding ? review : null;
  useEffect(() => {
    seq.current++;
    setReview(null);
  }, [binding]);
  async function preview(file?: File) {
    if (active.current || blocked) return;
    active.current = true;
    const version = seq.current;
    setBusy(true);
    onError("");
    setReview(null);
    try {
      if (file && (file.size !== shard.bytes || (await hash(await file.arrayBuffer())) !== shard.sha256))
        throw Error("integrity");
      const digest = await hash(new TextEncoder().encode(binding));
      const info: PackPreview = await post(
        { action: "review", id: shard.id, operation: action },
        { "x-studio-context": digest },
      );
      if (
        !info.dest ||
        ((action === "migrate" || action === "rollback") && !info.migration) ||
        info.shard !== shard.id ||
        info.action !== action ||
        info.sha256 !== shard.sha256 ||
        info.revision !== shard.revision
      )
        throw Error("review");
      if (version === seq.current) setReview({ info, context: binding, digest, file });
    } catch (e) {
      onError(e instanceof Error ? e.message : "review");
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  async function commit() {
    if (!current || active.current || blocked) return;
    active.current = true;
    setBusy(true);
    setReview(null);
    onError("");
    const id = current.info.id;
    remember(id);
    try {
      if (current.info.expires <= Date.now()) throw Error("review");
      const result = await post(
        { action, id: shard.id },
        { "x-studio-operation": id, "x-studio-context": current.digest },
        current.file,
        shard.id,
      );
      if (result.id !== id || result.state !== "completed") throw Error("unknown");
    } catch (e) {
      // A response lost after rename must never trigger a second transfer.
      const receipt = await post({ action: "status", id }).catch(() => null);
      const state = receipt?.id === id ? receipt.state : "unknown";
      if (state !== "completed") {
        const reason = e instanceof Error ? e.message : "review";
        onError(state === "failed" || reason === "review" ? reason : "unknown");
      }
    } finally {
      active.current = false;
      setBusy(false);
      onChange();
    }
  }
  const info = current?.info;
  return (
    <div className="min-w-0 max-w-full text-sm">
      {!current &&
        (action === "import" ? (
          <LocalFilePicker
            disabled={blocked || busy}
            label={label}
            accept=".jsonl,.csv"
            onFiles={(files) => preview(files[0])}
          />
        ) : (
          <button type="button" className={btn} disabled={blocked || busy} onClick={() => void preview()}>
            {label}
          </button>
        ))}
      {busy && <p role="status">{t("正在核对文件…", "Checking file…")}</p>}
      {info && (
        <section
          data-pack-review
          className="space-y-2 rounded-lg border border-amber-200/30 bg-slate-900 p-3 [overflow-wrap:anywhere]"
        >
          <p>
            {shard.repo} · <bdi>{shard.name}</bdi> · {shard.license} · {mb(shard.bytes)}
          </p>
          <p className="text-xs">
            {shard.file} · {info.revision}
            <br />
            SHA-256 {info.sha256}
          </p>
          {action === "install" && (
            <p>
              {t(
                "只向下列主机请求公开文件。不会发送评测题目和回答。",
                "Only public files are requested from these hosts. No tasks or replies are sent.",
              )}{" "}
              <bdi dir="ltr">{info.sources.join(" · ")}</bdi>
            </p>
          )}
          {action === "import" && (
            <p>
              {t(
                "仅传入已在浏览器核对过的公开原件。",
                "Only the public original verified by this browser will be copied.",
              )}
            </p>
          )}
          {info.migration && (
            <>
              <p>
                {action === "migrate"
                  ? t(
                      "复制并核验此分片，再切换读取位置。原件保留。",
                      "Copy and verify this file before switching. Keep the original.",
                    )
                  : t(
                      "重新校验原件并切回，保留副本。",
                      "Verify and switch back to the original. Keep the copy.",
                    )}
              </p>
              <p>
                {t("原题库", "Original cache")} · <bdi dir="ltr">{info.migration.original}</bdi>
              </p>
              {action === "migrate" && (
                <p>
                  {info.migration.sameDevice
                    ? t("同一文件系统", "Same filesystem")
                    : t("不同文件系统", "Different filesystems")}{" "}
                  ·
                  {info.migration.required
                    ? t(" 需复制 ", " Copy ") + mb(info.migration.required)
                    : t(" 回读现有副本", " Verify existing copy")}
                </p>
              )}
            </>
          )}
          {action === "remove" && (
            <p>
              {t("使用此文件的评测记录", "Comparisons using this file")} {info.references} ·{" "}
              {t(
                "记录保留。重新选题需再次安装。",
                "Records stay. Reinstall to select these questions again.",
              )}
            </p>
          )}
          <p>
            {t("工作台位置", "Studio host")} <bdi dir="ltr">{window.location.host}</bdi> ·{" "}
            {t("题库目录", "Pack folder")} <bdi dir="ltr">{info.dest}</bdi> · {t("可用", "Free")}{" "}
            {mb(info.freeBytes)}
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className={btn} disabled={blocked || busy} onClick={() => void commit()}>
              {action === "migrate"
                ? t("确认复制并切换", "Confirm copy and switch")
                : action === "rollback"
                  ? t("确认切回原件", "Confirm return to original")
                  : action === "remove"
                    ? t("确认移除此文件", "Confirm removal")
                    : action === "install"
                      ? t("确认下载此分片", "Confirm download")
                      : t("确认导入原件", "Confirm import")}
            </button>
            <button type="button" onClick={() => setReview(null)}>
              {t("取消", "Cancel")}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
