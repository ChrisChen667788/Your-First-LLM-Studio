"use client";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import { useState } from "react";
import {
  environmentRows,
  parseEnvironment,
  type Environment,
  type LocalComparison,
} from "./public-environment";
import type { PublicRecipe } from "./public-recipe";

function display(value: string | number | null, english: boolean) {
  if (value === null) return english ? "Unknown" : "未知";
  if (typeof value !== "string") return value;
  if (value.length === 64) return <code title={value}>{value.slice(0, 12)}…</code>;
  const terms: Record<string, string> = {
    calls: "调用次数",
    minutes: "分钟",
    loopback: "本机回环",
    network: "网络地址",
    none: "未配置",
    standard: "标准",
    thinking: "思考",
  };
  return english ? value : (terms[value] ?? value);
}
export function EnvironmentTable({
  source,
  local,
  english,
}: {
  source: Environment;
  local: Environment | null;
  english: boolean;
}) {
  const rows = environmentRows(source, local, english);
  const t = (zh: string, en: string) => (english ? en : zh);
  const changed = rows.filter((r) => r.state === "different");
  const missing = rows.filter((r) => r.state === "unknown");
  return (
    <div className="space-y-2 text-sm" data-environment>
      {local && (
        <p role="status">
          {t("配置差异", "Differences")} {changed.length} · {t("待核实", "Unknown")} {missing.length} ·{" "}
          {t("一致", "Match")} {rows.length - changed.length - missing.length}
        </p>
      )}
      {local && !!changed.length && (
        <p className="text-amber-100">{changed.map((r) => r.name).join(" / ")}</p>
      )}
      <p>
        {local
          ? t(
              "题单一致。缺失或变动的运行参数会影响结果，无法单独判断设备性能。",
              "Tasks match. Unknown or changed runtime settings limit the comparison to whole configurations.",
            )
          : t(
              "摘要由对方提供，尚未核验本机题文和顺序。",
              "The sender supplied this summary. Tasks and order have not been checked locally.",
            )}
      </p>
      {[source, local].map(
        (env, i) =>
          env &&
          env.sides.some((s) => s.evidence !== "observed") && (
            <p key={i} className="text-xs text-slate-400">
              {i ? t("此处", "Here") : t("原环境", "Original")} ·{" "}
              {env.sides.map((x, j) => (
                <span key={j}>
                  {j ? t(" / 候选 ", " / Candidate ") : t("当前 ", "Baseline ")}
                  {
                    {
                      planned: t("尚未运行", "Not yet run"),
                      "no-answers": t("无可核实答卷", "No verified answers"),
                      incomplete: t("仅部分答卷", "Partial answers"),
                      observed: t("已收到答卷", "Observed"),
                    }[x.evidence]
                  }
                </span>
              ))}
            </p>
          ),
      )}
      <details key={String(!!local)} open={!local}>
        <summary className="cursor-pointer text-cyan-200">
          {t("查看设置与缺项", "Inspect settings and gaps")}
        </summary>
        <table className="w-full table-fixed text-left text-xs [overflow-wrap:anywhere]">
          <thead>
            <tr>
              <th>{t("核对项", "Setting")}</th>
              <th>{t("原环境", "Original")}</th>
              {local && <th>{t("此处", "Here")}</th>}
            </tr>
          </thead>
          <tbody>
            {[...changed, ...rows.filter((r) => r.state !== "different")].map((r) => (
              <tr
                key={r.key}
                className={"border-t border-white/10 " + (r.state === "different" ? "text-amber-100" : "")}
              >
                <th className="py-1 font-normal">{r.name}</th>
                <td>{display(r.from, english)}</td>
                {local && (
                  <td>
                    {display(r.to, english)} {r.state === "different" ? "≠" : r.state === "same" ? "✓" : "—"}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-slate-400">
          {t(
            "未知表示没有记录、后端未提供或各次回答不一致。缓存和实际采样参数暂未采集。指纹按完整值比对。",
            "Unknown means missing or inconsistent evidence. Cache and actual sampling are not recorded. Full fingerprints are compared.",
          )}
        </p>
      </details>
    </div>
  );
}

export function PublicEnvironment({
  english,
  recipe,
  comparison,
  observe,
  local,
}: {
  english: boolean;
  recipe: PublicRecipe;
  comparison?: LocalComparison;
  observe?: (comparison: LocalComparison) => Promise<Environment>;
  local?: Environment;
}) {
  const t = (zh: string, en: string) => (english ? en : zh);
  const [source, setSource] = useState<Environment | null>(null);
  const [snapshot, setSnapshot] = useState<{ key: string; value: Environment } | null>(null);
  const key = JSON.stringify(comparison);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load(file: File) {
    setSource(null);
    setSnapshot(null);
    setError("");
    setBusy(true);
    try {
      if (file.size > 16384) throw Error();
      setSource(parseEnvironment(JSON.parse(await file.text()), recipe.fingerprint));
    } catch {
      setError(t("摘要内容无效或属于另一份题单。", "Invalid summary or different question selection."));
    } finally {
      setBusy(false);
    }
  }
  async function check() {
    if (!observe || !comparison) return;
    setBusy(true);
    setError("");
    setSnapshot(null);
    try {
      setSnapshot({ key, value: await observe(comparison) });
    } catch {
      setError(
        t(
          "无法核对本机文件。请检查两侧模型、外置盘及预算。",
          "Check the selected models, drives and budget.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <LocalFilePicker
        disabled={busy}
        label={t("可选 · 对照环境摘要", "Optional · Compare environment file")}
        hint="≤ 16 KiB"
        onFiles={(files) => load(files[0])}
      />
      {error && <p role="alert">{error}</p>}
      {source && (
        <>
          {observe && (
            <div>
              <button
                type="button"
                className="text-cyan-200 underline disabled:opacity-50"
                disabled={busy || !comparison?.targets.every(Boolean)}
                onClick={() => void check()}
              >
                {t("核对所选模型和预算", "Check selected models and budget")}
              </button>
              <p className="text-xs">
                {t(
                  "先选两款模型。核对只读本机模型文件，不下载、不推理。",
                  "Select both models first. Checks read local files without downloads or inference.",
                )}
              </p>
            </div>
          )}
          <EnvironmentTable
            source={source}
            local={local ?? (snapshot?.key === key ? snapshot.value : null)}
            english={english}
          />
        </>
      )}
    </div>
  );
}
