"use client";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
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
  const ui = useInterfaceText();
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
          : ui("无法检查文件。", "Could not check the files.", "無法檢查檔案。", "파일을 확인할 수 없습니다.", "ファイルを確認できません。"),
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
        {ui("核对下载文件与外置盘副本", "Verify downloads and external copies", "核對下載檔案與外置盤副本", "다운로드 및 외장 드라이브 사본 확인", "ダウンロードと外付けドライブのコピーを確認")}
      </summary>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-slate-400">
          {ui("只列出本应用记录的下载和副本。检查会读取完整文件，不会切换模型。", "Checks read files recorded by this app. The active model stays unchanged.", "只列出本應用記錄的下載和副本。檢查會讀取完整檔案，不會切換模型。", "앱에 기록된 파일만 표시합니다. 전체 파일을 읽어 확인하며 모델은 바뀌지 않습니다.", "アプリに記録されたファイルのみを表示します。全体を読み取って確認し、モデルは切り替えません。")}
        </p>
        <button className={button} disabled={busy} onClick={refresh}>
          {ui("刷新记录", "Refresh", "重新整理記錄", "기록 새로고침", "履歴を更新")}
        </button>
      </div>
      <p role="status" className="mt-2">
        {busy ? ui("正在读取，请稍候…", "Reading files…", "正在讀取，請稍候…", "읽는 중…", "読み込み中…") : error}
      </p>
      {history && !history.hub.sessions.length && !history.copies.length && (
        <p>
          {ui("暂无可核对的下载或外置盘副本。", "No recorded downloads or external copies.", "暫無可核對的下載或外置盤副本。", "확인할 다운로드나 외장 드라이브 사본이 없습니다.", "確認できるダウンロードや外付けドライブのコピーはありません。")}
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
              {ui("已下载", "Downloaded", "已下載", "다운로드 완료", "ダウンロード済み")}{" "}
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
              {ui("重新校验文件", "Recheck files", "重新驗證檔案", "파일 다시 확인", "ファイルを再確認")}
            </button>
            {legacy && (
              <p>
                {ui("旧下载缺少磁盘或路径记录。可保留现有文件试用，需要核验来源时请下载到新目录。", "This download predates disk tracking. Keep it for local use or download into a new folder to verify the source.", "舊下載缺少磁碟或路徑記錄。可保留現有檔案試用，需要核驗來源時請下載到新目錄。", "기존 기록에 디스크 또는 경로가 없습니다. 현 파일을 유지하거나 출처 확인을 위해 새 폴더에 다운로드하세요.", "ディスクまたはパスの記録がありません。既存ファイルは使用できます。入手元の確認には新しいフォルダにダウンロードしてください。")}
              </p>
            )}
            {!legacy &&
              receipt &&
              (verified === undefined || receipt.checks?.inventoryComplete === undefined ? (
                <p>
                  {ui("旧记录未核对完整分片清单，请重新校验。", "Recheck this download to verify the shard inventory.", "舊記錄未核對完整分片清單，請重新驗證。", "이전 기록의 분할 파일을 다시 확인하세요.", "以前の記録では分割ファイルをすべて確認していません。再確認してください。")}
                </p>
              ) : (
                <>
                  <p>
                    {ui("本地回读", "Reread", "本地回讀", "로컬 재확인", "ローカル再読込")} {receipt.totals.verifiedChecksums}
                    /{receipt.totals.files} ·{" "}
                    {ui("上游摘要匹配", "Upstream matches", "上游摘要匹配", "원본 해시 일치", "配布元のハッシュと一致")} {verified}/
                    {receipt.totals.files} ·{" "}
                    {receipt.status === "pass"
                      ? ui("已核对", "Verified", "已核對", "확인됨", "確認済み")
                      : verified === 1 && receipt.totals.files === 1
                        ? ui("单文件匹配，未做多文件核验", "File matches. No multi-file verification.", "單檔案匹配，未做多檔案核驗", "단일 파일만 확인됨", "単一ファイルのみ一致")
                        : ui("未完全核对", "Incomplete", "未完全核對", "부분 확인", "一部未確認")}
                  </p>
                  {receipt.inventoryError && (
                    <p role="alert" className="break-all text-amber-300">
                      {t(receipt.inventoryError, "Check the shard list and weight index, then retry.")}
                    </p>
                  )}
                  <details>
                    <summary className="cursor-pointer">
                      {ui("分片与配置文件", "Shards and configuration", "分片與設定檔案", "분할 파일과 설정", "分割ファイルと設定")}
                    </summary>
                    {receipt.files.map((f) => (
                      <p key={f.path} className="break-all py-1">
                        {f.path} ·{" "}
                        {f.integrity === "matched"
                          ? ui("匹配", "Matched", "匹配", "일치", "一致")
                          : f.integrity === "local"
                            ? ui("缺少上游摘要", "Local digest only", "缺少上游摘要", "원본 해시 없음", "配布元のハッシュなし")
                            : f.integrity === "changed"
                              ? ui("内容不符", "Mismatch", "內容不符", "내용 불일치", "内容が不一致")
                              : ui("检查磁盘、修订与文件大小", "Check disk, revision and file size", "檢查磁碟、修訂與檔案大小", "디스크, 버전과 파일 크기 확인", "ディスク、版、ファイルサイズを確認")}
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
              {c.destinationPath} · {c.files} {ui("个文件", "files", "個檔案", "개 파일", "ファイル")}
            </p>
            <button
              className={button}
              disabled={busy}
              onClick={() => inspect(c.id)}
            >
              {ui("检查外置盘副本", "Check external copy", "檢查外置盤副本", "외장 드라이브 사본 확인", "外付けドライブのコピーを確認")}
            </button>
            {data &&
              (data.damaged.length ? (
                <>
                  <p>
                    {ui("以下文件缺失或内容不符。修复前请停用该副本。仅替换列出的文件，保留原始模型。", "Stop using this copy before repair. Only the files listed below will be replaced. The original stays intact.", "以下檔案缺失或內容不符。修復前請停用該副本。僅替換列出的檔案，保留原始模型。", "아래 파일이 없거나 다릅니다. 복구 전까지 사본 사용을 중지하세요. 원본은 유지하고 표시된 파일만 바꿉니다.", "次のファイルが不足または不一致です。修復までコピーの使用を中止してください。元のモデルを残し、表示中のファイルのみ置き換えます。")}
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
                    {ui("确认修复", "Confirm repair", "確認修復", "복구 확인", "修復を確定")} {data.damaged.length}{" "}
                    {ui("个文件", "files", "個檔案", "개 파일", "ファイル")}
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
                  {ui("清单内文件与迁移时一致。", "All listed files match the original copy.", "清單內檔案與遷移時一致。", "목록의 파일이 이전 시점과 일치합니다.", "一覧のファイルは移行時と一致します。")}
                </p>
              ))}
          </div>
        );
      })}
    </details>
  );
}
