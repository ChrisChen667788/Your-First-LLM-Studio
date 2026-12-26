"use client";
import { useState } from "react";
import type { readHubTransferSessions } from "./hub-transfer-session";
import type { readExternalStorageMigrationEvidence } from "./external-storage-migration";
import type { reviewExternalCopy } from "./external-copy-review";

type Hub = ReturnType<typeof readHubTransferSessions>;
type Copy = ReturnType<
  typeof readExternalStorageMigrationEvidence
>["receipts"][number];
type Review = Awaited<ReturnType<typeof reviewExternalCopy>>;
const button =
  "rounded-lg border border-white/15 px-3 py-2 text-sm disabled:opacity-50";
async function request<T>(
  endpoint: string,
  body?: Record<string, unknown>,
): Promise<T> {
  const res = await fetch(
    "/api/models/" + endpoint,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const json = await res.json();
  if (!res.ok || !json.ok) throw Error(json.error || "请求未完成，请重试。");
  return json;
}

export function ModelFileChecks({ english }: { english: boolean }) {
  const [history, setHistory] = useState<{ hub: Hub; copies: Copy[] }>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [review, setReview] = useState<{ id: string; data: Review }>();
  const t = (zh: string, en: string) => (english ? en : zh);
  async function run(fn: () => Promise<void>) {
    setError("");
    setBusy(true);
    setReview(undefined);
    try {
      await fn();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : t("无法检查文件。", "Could not check the files."),
      );
    } finally {
      setBusy(false);
    }
  }
  function refresh() {
    return run(async () => {
      const [hub, external] = await Promise.all([
        request<Hub>("hub-transfers"),
        request<{ receipts: Copy[] }>("external-storage"),
      ]);
      setHistory({
        hub,
        copies: external.receipts.filter(
          (c) =>
            c.mode === "physical-volume" &&
            c.status === "pass" &&
            !c.sourceRemoved,
        ),
      });
    });
  }
  function inspect(id: string, scan?: string) {
    return run(async () => {
      const { review: data } = await request<{ review: Review }>(
        "external-storage",
        {
          action: scan ? "repair-copy" : "inspect-copy",
          receiptId: id,
          operatorApproved: !!scan,
          scan,
        },
      );
      setReview({ id, data });
    });
  }
  return (
    <details
      id="model-file-checks"
      className="rounded-xl border border-white/10 bg-white/[.025] p-4 text-sm"
      onToggle={(e) => {
        if (e.currentTarget.open && !history && !busy) void refresh();
      }}
    >
      <summary className="cursor-pointer font-medium">
        {t("核对下载文件与外置盘副本", "Verify downloads and external copies")}
      </summary>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-slate-400">
          {t(
            "只列出本应用记录的下载和副本。检查会读取完整文件，不会切换模型。",
            "Checks read files recorded by this app. The active model stays unchanged.",
          )}
        </p>
        <button className={button} disabled={busy} onClick={refresh}>
          {t("刷新记录", "Refresh")}
        </button>
      </div>
      <p role="status" className="mt-2">
        {busy ? t("正在读取，请稍候…", "Reading files…") : error}
      </p>
      {history && !history.hub.sessions.length && !history.copies.length && (
        <p>
          {t(
            "暂无可核对的下载或外置盘副本。",
            "No recorded downloads or external copies.",
          )}
        </p>
      )}
      {history?.hub.sessions.map((session) => {
        const receipt = history.hub.receipts.find(
          (r) => r.sessionId === session.id,
        );
        const verified = receipt?.totals?.upstreamMatches;
        const legacy = session.files.some(
          ({ job }) =>
            job?.status === "completed" &&
            (!job.storageId || !job.canonicalPath),
        );
        return (
          <div
            key={session.id}
            className="mt-3 space-y-2 border-t border-white/10 pt-3"
          >
            <p className="break-all">
              {session.repository} · {session.revision.slice(0, 12)}
            </p>
            <p>
              {t("已下载", "Downloaded")}{" "}
              {
                session.files.filter((f) => f.job?.status === "completed")
                  .length
              }
              /{session.files.length}
            </p>
            <button
              className={button}
              disabled={
                busy ||
                legacy ||
                session.files.some((f) => f.job?.status !== "completed")
              }
              onClick={() =>
                run(async () => {
                  const { registry } = await request<{ registry: Hub }>(
                    "hub-transfers",
                    {
                      action: "finalize",
                      sessionId: session.id,
                      requireAuthentication:
                        session.authentication?.mode === "bearer",
                    },
                  );
                  setHistory({ ...history, hub: registry });
                })
              }
            >
              {t("重新校验文件", "Recheck files")}
            </button>
            {legacy && (
              <p>
                {t(
                  "旧下载缺少磁盘或路径记录。可保留现有文件试用，需要核验来源时请下载到新目录。",
                  "This download predates disk tracking. Keep it for local use or download into a new folder to verify the source.",
                )}
              </p>
            )}
            {!legacy &&
              receipt &&
              (verified === undefined || receipt.checks?.inventoryComplete === undefined ? (
                <p>
                  {t(
                    "旧记录未核对完整分片清单，请重新校验。",
                    "Recheck this download to verify the shard inventory.",
                  )}
                </p>
              ) : (
                <>
                  <p>
                    {t("本地回读", "Reread")} {receipt.totals.verifiedChecksums}
                    /{receipt.totals.files} ·{" "}
                    {t("上游摘要匹配", "Upstream matches")} {verified}/
                    {receipt.totals.files} ·{" "}
                    {receipt.status === "pass"
                      ? t("已核对", "Verified")
                      : verified === 1 && receipt.totals.files === 1
                        ? t(
                            "单文件匹配，未做多文件核验",
                            "File matches. No multi-file verification.",
                          )
                        : t("未完全核对", "Incomplete")}
                  </p>
                  {receipt.inventoryError && (
                    <p role="alert" className="break-all text-amber-300">
                      {t(receipt.inventoryError, "Check the shard list and weight index, then retry.")}
                    </p>
                  )}
                  <details>
                    <summary className="cursor-pointer">
                      {t("分片与配置文件", "Shards and configuration")}
                    </summary>
                    {receipt.files.map((f) => (
                      <p key={f.path} className="break-all py-1">
                        {f.path} ·{" "}
                        {f.integrity === "matched"
                          ? t("匹配", "Matched")
                          : f.integrity === "local"
                            ? t("缺少上游摘要", "Local digest only")
                            : f.integrity === "changed"
                              ? t("内容不符", "Mismatch")
                              : t(
                                  "检查磁盘、修订与文件大小",
                                  "Check disk, revision and file size",
                                )}
                      </p>
                    ))}
                  </details>
                </>
              ))}
          </div>
        );
      })}
      {history?.copies.map((c) => {
        const data = review?.id === c.id ? review.data : undefined;
        return (
          <div
            key={c.id}
            className="mt-3 space-y-2 border-t border-white/10 pt-3"
          >
            <p className="break-all">
              {c.destinationPath} · {c.files} {t("个文件", "files")}
            </p>
            <button
              className={button}
              disabled={busy}
              onClick={() => inspect(c.id)}
            >
              {t("检查外置盘副本", "Check external copy")}
            </button>
            {data &&
              (data.damaged.length ? (
                <>
                  <p>
                    {t(
                      "以下文件缺失或内容不符。修复前请停用该副本。仅替换列出的文件，保留原始模型。",
                      "Stop using this copy before repair. Only the files listed below will be replaced. The original stays intact.",
                    )}
                  </p>
                  <ul>
                    {data.damaged.map((f) => (
                      <li key={f} className="break-all">
                        {f}
                      </li>
                    ))}
                  </ul>
                  <button
                    className={button}
                    disabled={busy}
                    onClick={() => inspect(c.id, data.scan)}
                  >
                    {t("确认修复", "Confirm repair")} {data.damaged.length}{" "}
                    {t("个文件", "files")}
                  </button>
                </>
              ) : (
                <p role="status">
                  {data.repaired
                    ? t(
                        "已修复 " + data.repaired + " 个文件。",
                        "Repaired " + data.repaired + " files. ",
                      )
                    : ""}
                  {t(
                    "清单内文件与迁移时一致。",
                    "All listed files match the original copy.",
                  )}
                </p>
              ))}
          </div>
        );
      })}
    </details>
  );
}
