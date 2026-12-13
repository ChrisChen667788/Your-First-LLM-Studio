"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { regressionRequest } from "./UpgradeRegressionControl";

export function UpgradeSupplement({ id, parent }: { id: string; parent?: string }) {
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
    fetch("/api/benchmarks/regressions?supplementOf=" + id, { signal: ctrl.signal, cache: "no-store" })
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
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [id, open, revision]);
  return (
    <div className="space-y-2">
      {parent && (
        <Link className="text-cyan-200 underline" href={"/benchmarks/upgrade?id=" + parent}>
          查看补测前的原答与判定
        </Link>
      )}
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer text-cyan-200">只追加缺失分层的新材料</summary>
        {preview?.children?.map((r) => (
          <Link className="block text-cyan-200 underline" key={r.id} href={"/benchmarks/upgrade?id=" + r.id}>
            {r.label} · {r.id.slice(0, 8)}
          </Link>
        ))}
        {preview?.available ? (
          <>
            <p>
              {preview.strata.join("、")} · {preview.available} 题 · {preview.calls}{" "}
              次新推理。先冻结补测清单，原答仍保存在本次比较。
            </p>
            <button
              className="rounded border px-3 py-1"
              disabled={busy}
              onClick={async () => {
                key.current ||= crypto.randomUUID();
                setBusy(true);
                try {
                  const data = await regressionRequest({ action: "supplement", id: key.current, parent: id });
                  router.push("/benchmarks/upgrade?id=" + data.id);
                } catch (e) {
                  setError(String(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              冻结补测清单
            </button>
          </>
        ) : (
          <p>
            {preview
              ? "题包内没有可追加的独立材料。可新建比较并导入缺失分层的材料。"
              : "正在检查未运行的独立来源…"}
          </p>
        )}
        {error && (
          <p role="alert">
            {error} <button onClick={() => reload((n) => n + 1)}>重试</button>
          </p>
        )}
      </details>
    </div>
  );
}
