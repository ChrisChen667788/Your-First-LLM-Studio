"use client";

import { PublicCachePanel } from "./PublicCachePanel";
import { PackOutcome, PublicFileAction } from "./PublicFileAction";
import { ImportPublicSelection } from "./PublicSelection";
import { useEffect, useRef, useState } from "react";
import {
  publicShards,
  publicSubjects,
  searchPublicCatalog,
  sourceUrl,
  type PublicShard,
} from "./public-catalog";
import { parseUpgradePack, type UpgradePack } from "./upgrade-planner";

type Local = {
  migrated?: string[];
  fallback?: string[];
  canMigrate?: boolean;
  installed: string[];
  partial: Record<string, number>;
  damaged: string[];
  busy: string[];
};
type Sampling = { available: number; incomplete: number; conflicts: number; missing: number };
const endpoint = "/api/benchmarks/public-packs";
const field = "w-full min-w-0 rounded-lg border border-white/20 bg-slate-900 p-2 text-sm text-white";
const btn =
  "rounded-lg border border-white/20 px-3 py-2 text-sm text-slate-100 disabled:opacity-50 hover:border-cyan-300";
const issues: Record<string, [string, string]> = {
  switched: ["请先切回原题库，再修改此分片。", "Switch back to the original before modifying this file."],
  review: [
    "确认已过期或目标发生变化。请重新核对。",
    "Approval expired or the destination changed. Review it again.",
  ],
  unknown: [
    "结果未知，请检查上次操作和本地文件。系统不会自动重试。",
    "Unknown outcome. Check the operation and local files. No automatic retry.",
  ],
  unauthorized: ["需要本机操作权限。请从本机打开工作台。", "Open the studio locally with operator access."],
  not_installed: ["本地文件已移除，请重新下载。", "The file was removed. Download it again."],
  busy: ["文件正在使用，请稍后刷新。", "File in use. Refresh in a moment."],
  no_space: ["空间不足。请先释放磁盘空间再重试。", "Free some disk space and retry."],
  storage_unavailable: [
    "检查题库目录的读写权限和外置盘连接。",
    "Check the drive and read/write permissions.",
  ],
  damaged: [
    "校验失败，请重新下载或导入原文件。",
    "Verification failed. Download again or import the original.",
  ],
  denied: [
    "来源拒绝访问。请检查许可或导入已获授权的文件。",
    "Access denied. Check the source terms or import an authorized copy.",
  ],
  rate_limited: ["来源暂时限流，请稍后重试。", "Rate limited. Retry later."],
  timeout: ["请求超时。请重试或从本机导入。", "Request timed out. Retry or import a local copy."],
  upstream: ["无法连接来源。你可以继续使用已安装题库。", "Source unavailable. Installed packs still work."],
  metadata_mismatch: ["来源信息与目录不符，请核实修订。", "Source metadata differs. Check the revision."],
  integrity: ["文件与所选版本不匹配。请从来源下载对应原件。", "File mismatch. Use the exact revision shown."],
  resume_mismatch: [
    "上游未返回正确分段，请重新下载。",
    "The server returned a different range. Retry the download.",
  ],
  bad_sample: [
    "可用题数不足、题包过大或格式不符。请减少题数、清除学科筛选或检查文件。",
    "Too few eligible tasks, invalid file or oversized sample. Reduce the count, clear the subject or verify the file.",
  ],
};

async function fetchPack(signal: AbortSignal, body?: Record<string, unknown>) {
  const url = endpoint;
  const response = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal,
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.code ?? "failed");
  return result;
}
const mb = (n: number) => (n / 1e6).toFixed(2) + " MB";
export function PublicPackPicker({
  english,
  apply,
  blocked,
  beginSelection,
  project,
  comparison,
}: {
  beginSelection: () => () => boolean;
  project: string;
  comparison: import("./public-environment").LocalComparison;
  english: boolean;
  apply: (pack: UpgradePack, lineage: string, seed: string) => void;
  blocked: boolean;
}) {
  const t = (cn: string, en: string) => (english ? en : cn);
  const [query, setQuery] = useState(""),
    [family, setFamily] = useState(""),
    [locale, setLocale] = useState("");
  const [offline, setOffline] = useState(false),
    [selected, setSelected] = useState(""),
    [second, setSecond] = useState("");
  const [count, setCount] = useState("5"),
    [seed, setSeed] = useState("local-lab-1"),
    [subject, setSubject] = useState("");
  const [local, setLocal] = useState<Local>({ installed: [], damaged: [], partial: {}, busy: [] });
  const [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");

  const request = useRef<AbortController | null>(null);
  const list = searchPublicCatalog({
    query,
    family,
    locale,
    installed: offline ? local.installed : undefined,
  });
  const item = list.find((s) => s.id === selected) ?? list[0];
  const parallel = publicShards.filter(
    (s) => s.family === item?.family && s.id !== item.id && (!offline || local.installed.includes(s.id)),
  );
  const other = parallel.find((s) => s.id === second);
  const target = item ? [item, ...(other ? [other] : [])] : [];
  const needs = target.filter((s) => !local.installed.includes(s.id));
  const valid = Number.isInteger(+count) && +count >= 1 && +count <= 100 && !!seed.trim();
  const moved = (s: PublicShard) => !!local.migrated?.includes(s.id);
  const installed = (s: PublicShard) => local.installed.includes(s.id);
  const clear = () => {
    setSubject("");
    setSecond("");

    setError("");
    setNotice("");
  };
  function reset() {
    clear();
    setFamily("");
    setLocale("");
    setQuery("");
    setOffline(false);
    setSelected("");
  }
  function cancel() {
    request.current?.abort();
    request.current = null;
    setBusy("");
  }
  useEffect(() => () => request.current?.abort(), []);
  async function run(action: "refresh" | "metadata" | "use" | "verify", keepError = false) {
    if (request.current) return;
    const current = action === "use" ? beginSelection() : () => true;
    const ctrl = new AbortController();
    request.current = ctrl;
    const send = (body?: Record<string, unknown>) => fetchPack(ctrl.signal, body);
    const refresh = async () => {
      const next: Local = await send();
      if (!ctrl.signal.aborted) setLocal(next);
    };
    setBusy(action);
    setNotice("");
    if (!keepError) setError("");

    try {
      if (action === "refresh") {
        await refresh();
        return;
      }
      if (!item) return;
      if (action === "use") {
        if (needs.length) return;
        setBusy("sample");
        const { pack } = await send({
          action: "sample",
          ids: target.map((s) => s.id),
          count: +count,
          seed: seed.trim(),
          subject: subject || undefined,
        });
        const info: Sampling = pack.sampling;
        if (ctrl.signal.aborted) return;
        if (!current()) {
          setNotice(
            t(
              "选题已更改。文件已保留，新选择未被覆盖。",
              "Your selection changed. Files are available and your new selection was kept.",
            ),
          );
          return;
        }
        const parsed = parseUpgradePack(pack);
        apply(
          parsed,
          "public-" +
            target
              .map((s) => s.id)
              .sort()
              .join("+") +
            (subject ? "-" + subject : ""),
          seed.trim(),
        );
        setNotice(
          t(
            "已选入 " +
              parsed.cases.length +
              " 题。可选 " +
              info.available +
              " 题，排除缺项 " +
              info.incomplete +
              "、标注分歧 " +
              info.conflicts +
              "、缺对照 " +
              info.missing +
              "。尚未调用模型。",
            parsed.cases.length +
              " tasks selected from " +
              info.available +
              " eligible items. Excluded " +
              info.incomplete +
              " incomplete, " +
              info.conflicts +
              " label conflicts and " +
              info.missing +
              " unmatched. No model calls.",
          ),
        );
      } else {
        await send({ action, id: item.id });
        await refresh();
        if (ctrl.signal.aborted) return;
        setNotice(
          action === "metadata"
            ? t("来源与固定版本一致。", "Source revision confirmed.")
            : t("文件已通过校验。", "File verified."),
        );
      }
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setError(e instanceof Error ? e.message : "failed");
        if (action !== "refresh") await refresh().catch(() => undefined);
      }
    } finally {
      if (request.current === ctrl) {
        request.current = null;
        setBusy("");
      }
    }
  }
  const transfer = {
    english,
    context: JSON.stringify([project, target.map((x) => x.id), subject, count, seed]),
    blocked: blocked || !!busy || !project,
    onChange: () => void run("refresh", true),
    onError: setError,
  };
  return (
    <details
      data-public-picker
      className="rounded-xl border border-cyan-400/25 bg-slate-950/30 p-4 text-sm text-slate-200"
      onToggle={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.currentTarget.open) void run("refresh");
        else cancel();
      }}
    >
      <summary className="cursor-pointer font-medium text-cyan-100">
        {t("查找公开题库", "Find public tests")} · Belebele / MMMLU
      </summary>
      <p className="my-3 text-slate-400">
        {t(
          "搜索只查本机目录。下载或核对来源时连接 Hugging Face。公开题只作参考，不计入新留出。",
          "Search stays on this device. Downloads and source checks use Hugging Face. Public questions count as previously seen.",
        )}
      </p>
      <fieldset disabled={!!busy} className="min-w-0 space-y-3">
        <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr]">
          <input
            aria-label={t("搜索公开题库", "Search public tests")}
            type="search"
            className={field}
            placeholder="日本語 · English · openai/MMMLU"
            value={query}
            onChange={(e) => {
              clear();
              setQuery(e.target.value);
            }}
          />
          <select
            aria-label={t("测试语言", "Task language")}
            className={field}
            value={locale}
            onChange={(e) => {
              clear();
              setLocale(e.target.value);
            }}
          >
            <option value="">{t("所有语言", "All languages")}</option>
            {[...new Map(publicShards.map((s) => [s.locale, s.name])).entries()].map(([l, n]) => (
              <option key={l} value={l}>
                {n} · {l}
              </option>
            ))}
          </select>
          <select
            className={field}
            aria-label={t("题型", "Test type")}
            value={family}
            onChange={(e) => {
              clear();
              setFamily(e.target.value);
            }}
          >
            <option value="">{t("所有任务", "All tasks")}</option>
            <option value="belebele">{t("阅读理解", "Reading")}</option>
            <option value="mmmlu">{t("学科知识", "Knowledge")}</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label>
            <input
              type="checkbox"
              checked={offline}
              onChange={(e) => {
                clear();
                setOffline(e.target.checked);
              }}
            />{" "}
            {t("仅已安装", "Installed only")}
          </label>
          <span className="text-slate-400">
            {list.length} / {publicShards.length}
          </span>
          <button type="button" className="text-cyan-200 underline" onClick={reset}>
            {t("清除筛选", "Clear filters")}
          </button>
          <button type="button" className="text-slate-300 underline" onClick={() => void run("refresh")}>
            {t("刷新本地状态", "Refresh local files")}
          </button>
        </div>
        {!item ? (
          <p>
            {t(
              "没有匹配项。换用语言名称、清除筛选，或在下方导入自己的任务。",
              "No matches. Try another language name, clear filters or import your own tasks below.",
            )}
          </p>
        ) : (
          <>
            <select
              className={field}
              aria-label={t("公开题库结果", "Public test results")}
              value={item.id}
              onChange={(e) => {
                clear();
                setSelected(e.target.value);
              }}
            >
              {list.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.family === "belebele" ? "Belebele" : "MMMLU"} · {s.name} ·{" "}
                  {installed(s) ? t("已安装", "Installed") : mb(s.bytes)}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-400">
              <span>
                {(item.rows - (item.invalid ?? 0)).toLocaleString(english ? "en" : "zh")}{" "}
                {t("道可用题", "eligible questions")}
              </span>
              <span>
                {item.family === "mmmlu" ? t("57 个学科", "57 subjects") : t("488 篇材料", "488 passages")}
              </span>
              <span>{t("自动判分 · 单选 A–D", "Auto-graded · one letter A–D")}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                {t("同题对照语言", "Same questions in")}
                <select
                  aria-label={t("同题对照语言", "Same questions in")}
                  className={field}
                  value={other?.id ?? ""}
                  onChange={(e) => {
                    setSecond(e.target.value);
                    setNotice("");
                  }}
                >
                  <option value="">{t("只测所选语言", "Selected language only")}</option>
                  {parallel.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {installed(s) ? t("已安装", "Installed") : mb(s.bytes)}
                    </option>
                  ))}
                </select>
              </label>
              {item.family === "mmmlu" && (
                <label>
                  {t("学科", "Subject")}
                  <select
                    className={field}
                    value={subject}
                    onChange={(e) => {
                      setSubject(e.target.value);
                      setNotice("");
                    }}
                  >
                    <option value="">{t("全部学科", "All subjects")}</option>
                    {publicSubjects.map((x) => (
                      <option key={x} value={x}>
                        {x.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                {t("每种语言的题数", "Questions per language")}
                <input
                  type="number"
                  min="1"
                  max="100"
                  className={field}
                  value={count}
                  onChange={(e) => {
                    setCount(e.target.value);
                    setNotice("");
                  }}
                />
              </label>
              <label>
                {t("抽样种子", "Sampling seed")}
                <input
                  className={field}
                  value={seed}
                  maxLength={80}
                  onChange={(e) => {
                    setSeed(e.target.value);
                    setNotice("");
                  }}
                />
              </label>
            </div>
            {target.map((s) => (
              <div key={s.id} className="break-words text-xs text-slate-300">
                <a className="underline" href={sourceUrl(s)} target="_blank" rel="noopener noreferrer">
                  {s.repo} · {s.name} ↗
                </a>{" "}
                · {s.license.toUpperCase()} · {s.revision.slice(0, 10)} · {mb(s.bytes)}
                {!!s.invalid && (
                  <span>
                    {" "}
                    · {s.invalid} {t("题缺项，已排除", "incomplete, excluded")}
                  </span>
                )}
                {local.fallback?.includes(s.id) && !installed(s) && (
                  <span className="text-amber-200"> · {t("请接回原盘", "Reconnect the original drive")}</span>
                )}
                {local.damaged.includes(s.id) && (
                  <span className="text-amber-200"> · {t("文件需修复", "Damaged file")}</span>
                )}
                {!!local.partial[s.id] && (
                  <span>
                    {" "}
                    · {mb(local.partial[s.id])} {t("已缓存，可继续", "cached, resume available")}
                  </span>
                )}
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-3">
              {needs.length ? (
                needs
                  .filter((s) => !moved(s))
                  .map((s) => (
                    <PublicFileAction
                      key={s.id}
                      {...transfer}
                      action="install"
                      shard={s}
                      label={t("下载", "Download") + " · " + s.name + " · " + mb(s.bytes)}
                    />
                  ))
              ) : (
                <button
                  type="button"
                  disabled={!valid || blocked || target.some((s) => local.busy.includes(s.id))}
                  onClick={() => void run("use")}
                  className="rounded-lg bg-cyan-200 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50"
                >
                  {t("选用本地题库", "Use installed tests")}
                </button>
              )}
              <span>
                {valid
                  ? t(
                      "两款模型一轮 " + +count * target.length * 2 + " 次，旧错和试跑另计。",
                      +count * target.length * 2 +
                        " calls for two models, one round. Retests and pilots extra.",
                    )
                  : t("输入 1–100 题及抽样种子。", "Enter 1–100 and a seed.")}
              </span>
            </div>
            <PublicCachePanel
              key={item.id + String(moved(item))}
              shard={item}
              transfer={transfer}
              installed={installed(item)}
              moved={moved(item)}
              fallback={!!local.fallback?.includes(item.id)}
              canMigrate={!!local.canMigrate}
            />
            <details className="space-y-2">
              <summary className="cursor-pointer text-slate-300">
                {t("来源、离线安装与修复", "Source, offline installation and repair")}
              </summary>
              <p className="break-all text-xs">
                {item.file} · SHA-256 {item.sha256}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={btn} onClick={() => void run("metadata")}>
                  {t("联网核对来源", "Check source online")} · <bdi dir="ltr">huggingface.co</bdi>
                </button>
                {!moved(item) && (
                  <PublicFileAction
                    {...transfer}
                    action="import"
                    shard={item}
                    label={t("导入此版本原文件", "Import original file")}
                  />
                )}
                {installed(item) && (
                  <button type="button" className={btn} onClick={() => void run("verify")}>
                    {t("校验本地文件", "Verify file")}
                  </button>
                )}
                {!moved(item) &&
                  (installed(item) || local.damaged.includes(item.id) || local.partial[item.id] > 0) && (
                    <PublicFileAction
                      {...transfer}
                      action="remove"
                      shard={item}
                      label={t("移除本地文件", "Remove local file")}
                    />
                  )}
              </div>
            </details>
          </>
        )}
      </fieldset>
      {!!busy && (
        <div role="status" className="mt-2 flex gap-3 text-cyan-200">
          {busy.startsWith("install")
            ? t("下载并校验", "Downloading and verifying") + busy.slice(7)
            : busy === "sample"
              ? t("正在对齐题目", "Matching items")
              : t("正在核对", "Checking")}
          <button type="button" className="underline" onClick={cancel}>
            {t("停止等待", "Stop waiting")}
          </button>
        </div>
      )}
      {!!notice && (
        <p role="status" className="mt-3 text-cyan-100">
          {notice}
        </p>
      )}
      {!!error && (
        <p role="alert" className="mt-3 text-amber-100">
          {issues[error]?.[english ? 1 : 0] ??
            t("操作未完成，请刷新重试。", "Could not complete. Refresh and retry.")}
        </p>
      )}
      <PackOutcome english={english} />
      <ImportPublicSelection
        transfer={transfer}
        comparison={comparison}
        offline={offline}
        damaged={local.damaged}
        partial={local.partial}
        beginSelection={beginSelection}
        english={english}
        installed={local.installed}
        blocked={blocked || !!busy}
        apply={(pack, lineage, seed) => {
          apply(pack, lineage, seed);
          setError("");
          setNotice(
            t(
              "已按原顺序复原公开题单。默认一轮，请核对模型和调用预算。",
              "Restored in original order. Check models and the one-round budget.",
            ),
          );
        }}
      />
    </details>
  );
}
