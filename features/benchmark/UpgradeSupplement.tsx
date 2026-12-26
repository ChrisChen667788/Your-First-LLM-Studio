"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { regressionRequest } from "./UpgradeRegressionControl";

export function UpgradeSupplement({ id, parent, isEnglish = false }: {
  id: string; parent?: string; isEnglish?: boolean;
}) {
  const t = (zh: string, english: string) => isEnglish ? english : zh;
  const router = useRouter();
  const [preview, setPreview] = useState<{
    available: number;
    calls: number;
    strata: string[];
    children?: Array<{ id: string; label: string }>;
  }>();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [open, setOpen] = useState(false),
    [revision, reload] = useState(0);
  const key = useRef("");
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    fetch("/api/benchmarks/regressions?supplementOf=" + encodeURIComponent(id), { signal: ctrl.signal, cache: "no-store" })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error);
        return data;
      })
      .then((data) => {
        if (!ctrl.signal.aborted) {
          setPreview(data);
          setError("");
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setError("load");
      });
    return () => ctrl.abort();
  }, [id, open, revision]);
  return (
    <div className="space-y-2">
      {parent && (
        <Link className="text-cyan-200 underline" href={"/benchmarks/upgrade?id=" + encodeURIComponent(parent)}>
          {t("查看补测前的原答与判定", "View the original answers and decision")}
        </Link>
      )}
      <details id="upgrade-supplement" onToggle={(e) => {
        setOpen(e.currentTarget.open);
        if (!e.currentTarget.open) { setPreview(undefined); setError(""); }
      }}>
        <summary className="cursor-pointer text-cyan-200">{t("只追加缺失分层的新材料", "Add independent tasks to fill gaps")}</summary>
        {preview?.children?.map((r) => (
          <Link className="block text-cyan-200 underline" key={r.id} href={"/benchmarks/upgrade?id=" + encodeURIComponent(r.id)}>
            <bdi>{r.label}</bdi> · {r.id.slice(0, 8)}
          </Link>
        ))}
        {preview?.available ? (
          <>
            <p className="break-words">
              <bdi>{preview.strata.join(t("、", ", "))}</bdi> · {preview.available} {t("题", "tasks")} · {preview.calls}{" "}
              {t("次新推理。保存补测方案后再开始。原答卷保持不变。", "new calls. Save the plan, then start it separately. The original answers stay unchanged.")}
            </p>
            <button
              className="rounded border px-3 py-1"
              type="button"
              disabled={busy || !!error}
              onClick={async () => {
                key.current ||= crypto.randomUUID();
                setBusy(true);
                try {
                  const data = await regressionRequest({ action: "supplement", id: key.current, parent: id });
                  router.push("/benchmarks/upgrade?id=" + encodeURIComponent(data.id));
                } catch {
                  setError("save");
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t("保存补测方案", "Save supplemental plan")}
            </button>
          </>
        ) : !error && (
          <p>
            {preview
              ? t("题包内没有可追加的独立材料。可新建比较并导入缺失分层的材料。", "No independent sources remain in this pack. Add material to a new comparison.")
              : t("正在检查未运行的独立来源…", "Checking for unused sources…")}
          </p>
        )}
        {error && (
          <p role="alert">
            {error === "load" ? t("无法读取可补测材料。", "Could not read available tasks.") :
              t("未确认保存结果。请先重新读取已有方案。", "Save unconfirmed. Check existing plans first.")}{" "}
            <button type="button" onClick={() => { setPreview(undefined); setError(""); reload((n) => n + 1); }}>
              {t("重新读取", "Reload")}
            </button>
          </p>
        )}
      </details>
    </div>
  );
}
