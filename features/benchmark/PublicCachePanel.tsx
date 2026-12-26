"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useState } from "react";
import type { PublicShard } from "./public-catalog";
import type { packProgress } from "./public-cache-progress";
import { PublicFileAction } from "./PublicFileAction";

type Steps = ReturnType<typeof packProgress>;
export function PublicCachePanel({
  shard,
  installed,
  moved,
  fallback,
  canMigrate,
  transfer,
}: {
  shard: PublicShard;
  installed: boolean;
  moved: boolean;
  fallback: boolean;
  canMigrate: boolean;
  transfer: Pick<
    React.ComponentProps<typeof PublicFileAction>,
    "english" | "blocked" | "context" | "onChange" | "onError"
  >;
}) {
  const ui = useInterfaceText();
  const [state, setState] = useState<Steps>();
  const [busy, setBusy] = useState(false);
  const t = (zh: string, en: string) => (transfer.english ? en : zh);
  async function inspect() {
    setBusy(true);
    transfer.onError("");
    try {
      const res = await fetch("/api/benchmarks/public-packs", {
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "progress", id: shard.id }),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.steps)) throw new Error(data.code || "storage_unavailable");
      setState(data);
    } catch (e) {
      setState(undefined);
      transfer.onError(e instanceof Error ? e.message : "storage_unavailable");
    } finally {
      setBusy(false);
    }
  }
  const names = {
    install: t("下载及校验", "Download and verify"),
    import: t("导入及校验", "Import and verify"),
    verify: t("校验原件", "Verify file"),
    sample: t("解析及选题", "Parse and sample"),
    migrate: t("复制及切换", "Copy and switch"),
    rollback: t("切回原件", "Restore original"),
  };
  return (
    <div className="space-y-2 text-xs [overflow-wrap:anywhere]">
      {moved && (
        <p className={fallback ? "text-amber-200" : "text-cyan-200"}>
          {fallback
            ? installed
              ? t("副本不可用，已回到核验过的原件。", "Copy unavailable. Using the verified original.")
              : t(
                  "原件与副本均不可用，请接回原盘。",
                  "Both copies unavailable. Reconnect the original drive.",
                )
            : t(
                "正在使用已校验的副本。修改前请先切回原件。",
                "Using verified copy. Switch back before modifying files.",
              )}
        </p>
      )}
      <details className="space-y-2">
        <summary className="cursor-pointer text-slate-300">
          {ui("题库位置、迁移与耗时", "Pack storage, migration and timings", "題庫位置、移轉與耗時", "저장 위치, 이동 및 소요 시간", "保存先、移行と所要時間")}
        </summary>
        <p>
          {t(
            "一次处理一个公开分片。复制校验后才切换，原件保留。不会迁移私题、历史或模型。",
            "One public file at a time. Switch only after verifying the copy. Originals, private tasks, history and models stay in place.",
          )}
        </p>
        {!canMigrate && !moved && (
          <p>
            {t(
              "迁移前，请在启动工作台时将 FIRST_LLM_PUBLIC_PACKS_TARGET 设为已创建的专用目录。",
              "To migrate, start the studio with FIRST_LLM_PUBLIC_PACKS_TARGET set to an existing dedicated folder.",
            )}
          </p>
        )}
        <button
          type="button"
          disabled={busy || transfer.blocked}
          className="text-cyan-200 underline"
          onClick={() => void inspect()}
        >
          {busy ? t("正在读取…", "Reading…") : t("查看位置与最近用时", "Show locations and latest timings")}
        </button>
        {state && (
          <>
            <dl className="space-y-1">
              {[
                [t("原题库", "Original cache"), state.original],
                [t("目标父目录", "Target parent"), state.target],
                [t("历史与私题", "History and private tasks"), state.history],
                [t("默认模型目录", "Default model directory"), state.models],
              ].map(([label, dir]) => (
                <div key={label}>
                  <dt className="inline">{label} · </dt>
                  <dd className="inline">
                    <bdi dir="ltr">{dir || t("未配置", "Not set")}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
            <p>
              {t(
                "此版本上次完成的操作。选题计时含共同处理的所有语言，不含推理。",
                "Last completed steps for this revision. Sampling includes all languages in the draw, without inference.",
              )}
            </p>
            {state.steps.length ? (
              state.steps.map((s) => (
                <p key={s.phase}>
                  {names[s.phase]} · {s.elapsed} ms
                  {s.count
                    ? ` · ${s.count} ${t("题", "tasks")} / ${s.files} ${t("分片", "files")}`
                    : ""} · {new Date(s.time).toLocaleString(transfer.english ? "en" : "zh-CN")}
                </p>
              ))
            ) : (
              <p>{t("暂无已保存的计时。", "No saved timings yet.")}</p>
            )}
          </>
        )}
        {(moved || (installed && canMigrate)) && (
          <PublicFileAction
            {...transfer}
            shard={shard}
            action={moved ? "rollback" : "migrate"}
            label={
              moved
                ? t("核对原件并切回", "Review original and switch back")
                : t("核对迁移位置", "Review copy destination")
            }
          />
        )}
      </details>
    </div>
  );
}
