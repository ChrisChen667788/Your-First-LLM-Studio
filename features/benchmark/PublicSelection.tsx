"use client";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import { useState, useRef, useEffect } from "react";
import { PublicFileAction } from "./PublicFileAction";
import { PublicEnvironment } from "./PublicEnvironment";
import { parseEnvironment, type LocalComparison, type Environment } from "./public-environment";
import { readPublicRecipe, inspectPublicRecipe, type PublicRecipe } from "./public-recipe";
import { parseUpgradePack, type UpgradePack } from "./upgrade-planner";
import { publicShards } from "./public-catalog";
async function postSelection(payload: object) {
  const r = await fetch("/api/benchmarks/public-selection", {
    method: "POST",
    headers: { "content-type": "application/json" },
    cache: "no-store",
    redirect: "error",
    body: JSON.stringify(payload),
  });
  if (!r.ok) throw new Error("Invalid public selection");
  return r.json();
}

export function ExportPublicSelection({ id, english }: { id: string; english: boolean }) {
  const [pending, setPending] = useState(false),
    [failed, setFailed] = useState(false);
  const [exported, setExported] = useState<{ recipe: PublicRecipe; environment: Environment } | null>(null);
  function saveFile(value: PublicRecipe | Environment, prefix: string, fingerprint: string) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = prefix + "-" + fingerprint.slice(0, 12) + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function save(environment = false) {
    setPending(true);
    if (environment) setExported(null);
    setFailed(false);
    try {
      if (!environment) {
        const { recipe } = readPublicRecipe((await postSelection({ action: "export", id })).recipe);
        saveFile(recipe, "public-tasks", recipe.fingerprint);
      } else {
        const result = await postSelection({ action: "environment", id });
        const { recipe } = readPublicRecipe(result.recipe);
        setExported({ recipe, environment: parseEnvironment(result.environment, recipe.fingerprint) });
      }
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="space-y-1 text-sm">
      <button
        type="button"
        className="text-cyan-200 underline disabled:opacity-50"
        disabled={pending}
        onClick={() => void save()}
      >
        {english ? "Share public question IDs" : "导出公开题单编号"}
      </button>
      <p className="text-xs text-slate-400">
        {english
          ? "Same order and answer key checks. Excludes prompts, answers, private tasks, regressions and model settings."
          : "用于在另一台设备复原题序和核对答案规则。文件不含题文、答案、私题、旧错和模型设置。"}
      </p>
      <p className="text-xs text-slate-400">
        {english
          ? "Files go to browser downloads. Nothing is shared automatically."
          : "文件保存至浏览器下载目录，不会自动分享。"}
      </p>
      <details className="space-y-2">
        <summary className="cursor-pointer">
          {english ? "Optional environment file" : "可选的环境摘要"}
        </summary>
        <p>
          {english
            ? "Separate JSON with the question fingerprint, build and model fingerprints, engine, quantization, template, context and budgets. No addresses, names, paths, prompts or answers. Fingerprints can link matching files."
            : "独立 JSON，含题单、构建及模型指纹、后端、量化、模板、上下文与预算。无地址、名称、路径、题文和原答。相同指纹可关联同一文件。"}
        </p>
        <button
          type="button"
          disabled={pending}
          className="text-cyan-200 underline"
          onClick={() => void save(true)}
        >
          {english ? "Preview environment" : "预览环境摘要"}
        </button>
        {exported && (
          <>
            <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-all text-xs">
              {JSON.stringify(exported.environment, null, 2)}
            </pre>
            <button
              type="button"
              className="text-cyan-200 underline"
              onClick={() => saveFile(exported.environment, "environment", exported.recipe.fingerprint)}
            >
              {english ? "Download environment JSON" : "下载环境摘要"}
            </button>
            <PublicEnvironment english={english} local={exported.environment} recipe={exported.recipe} />
          </>
        )}
      </details>
      {failed && (
        <p role="alert">
          {english
            ? "Reinstall the exact public files to verify this selection."
            : "无法核对题单，请重新安装对应版本的题库。"}
        </p>
      )}
    </div>
  );
}

export function ImportPublicSelection({
  english,
  installed,
  blocked,
  apply,
  beginSelection,
  comparison,
  transfer,
  damaged,
  partial,
  offline,
}: {
  beginSelection: () => () => boolean;
  comparison: LocalComparison;
  transfer: Pick<
    React.ComponentProps<typeof PublicFileAction>,
    "context" | "english" | "blocked" | "onChange" | "onError"
  >;
  damaged: string[];
  partial: Record<string, number>;
  offline: boolean;
  english: boolean;
  installed: string[];
  blocked: boolean;
  apply: (pack: UpgradePack, lineage: string, seed: string) => void;
}) {
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [recipe, setRecipe] = useState<PublicRecipe | null>(null);
  const [pending, setPending] = useState(false),
    [failed, setFailed] = useState(false);
  async function load(file: File) {
    setRecipe(null);
    setFailed(false);
    setPending(true);
    try {
      if (file.size > 32768) throw new Error();
      setRecipe(inspectPublicRecipe(JSON.parse(await file.text())).recipe);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  async function restore() {
    if (!recipe) return;
    const current = beginSelection();
    setFailed(false);
    setPending(true);
    try {
      const { pack } = await postSelection({ action: "restore", recipe });
      if (!mounted.current || !current()) return;
      const series =
        "public-" +
        recipe.files
          .map((f) => f.id)
          .sort()
          .join("+") +
        (recipe.subject ? "-" + recipe.subject : "");
      apply(parseUpgradePack(pack), series, recipe.fingerprint.slice(0, 16));
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  const rows = (recipe?.files ?? []).map((f) => {
    const s = publicShards.find((item) => item.id === f.id)!;
    const status =
      s.sha256 !== f.sha256
        ? "different"
        : installed.includes(s.id)
          ? "match"
          : damaged.includes(s.id)
            ? "damaged"
            : "missing";
    return { s, status, requested: f.sha256 };
  });
  const different = rows.some((r) => r.status === "different");
  const missing = rows.filter((r) => r.status === "missing" || r.status === "damaged");
  const t = (zh: string, en: string) => (english ? en : zh);
  const identity = JSON.stringify([transfer.context, recipe]);
  return (
    <details className="mt-3 space-y-2 text-slate-300">
      <summary className="cursor-pointer">
        {english ? "Restore public question IDs" : "从其他设备复原公开题单"}
      </summary>
      <LocalFilePicker
        disabled={blocked || pending}
        label={english ? "Choose selection JSON" : "选择题单编号 JSON"}
        hint="≤ 32 KiB"
        accept=".json"
        onFiles={(files) => load(files[0])}
      />
      {recipe && (
        <>
          <p>
            {recipe.items.length} {english ? "public tasks" : "道公开题"} · {recipe.fingerprint.slice(0, 12)}
          </p>
          <div className="space-y-2 [overflow-wrap:anywhere]" data-public-recovery>
            {rows.map(({ s, status, requested }) => (
              <div key={s.id} className="space-y-1 rounded border border-white/15 p-3">
                <p className="font-semibold">
                  {s.repo} · <bdi>{s.name}</bdi> ·{" "}
                  {
                    {
                      match: t("已匹配", "Verified locally"),
                      missing: t("缺失", "Missing"),
                      different: t("修订不同", "Revision mismatch"),
                      damaged: t("已损坏", "Damaged"),
                    }[status]
                  }
                </p>
                <p className="text-xs">
                  {s.file} · {s.license} · {(s.bytes / 1e6).toFixed(2)} MB · {t("修订", "Revision")}{" "}
                  <bdi dir="ltr" title={s.revision}>
                    {s.revision.slice(0, 12)}
                  </bdi>
                </p>
                <details className="text-xs">
                  <summary className="cursor-pointer">
                    {t("核对完整修订和文件摘要", "Check full revision and file digest")}
                  </summary>
                  <bdi dir="ltr">
                    {s.revision} · SHA-256 {s.sha256}
                  </bdi>
                </details>
                {status === "different" && (
                  <p className="text-xs">
                    {t("题单要求", "Required")} SHA-256 {requested}
                    <br />
                    {t("当前目录", "Catalog")} SHA-256 {s.sha256}
                  </p>
                )}
                {!different && status !== "match" && (
                  <div className="flex flex-wrap items-center gap-3">
                    {!offline && (
                      <PublicFileAction
                        {...transfer}
                        context={identity}
                        action="install"
                        shard={s}
                        label={t("只下载此分片", "Download just this file")}
                      />
                    )}
                    <PublicFileAction
                      {...transfer}
                      context={identity}
                      action="import"
                      shard={s}
                      label={t("从本机补齐原件", "Use original from disk")}
                    />
                    {!!partial[s.id] && (
                      <p>
                        {t("可续传字节", "Resumable bytes")} {partial[s.id]}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))}
            {different ? (
              <p role="alert">
                {t(
                  "请使用题单指定修订。不会改用其他版本。",
                  "Use the exact revision. No substitutions are allowed.",
                )}
              </p>
            ) : (
              missing.length > 0 && (
                <p>
                  {t(
                    "请先补齐以上文件。不会自动联网。",
                    "Install these files above first. No downloads started.",
                  )}{" "}
                  {t("完整分片所需空间", "Space for full files")}{" "}
                  {(missing.reduce((n, r) => n + r.s.bytes, 0) / 1e6).toFixed(2)} MB
                </p>
              )
            )}
            {!different && (
              <PublicEnvironment
                key={identity}
                english={english}
                recipe={recipe}
                comparison={comparison}
                observe={
                  missing.length
                    ? undefined
                    : async (value) =>
                        parseEnvironment(
                          (await postSelection({ action: "local-environment", recipe, comparison: value }))
                            .environment,
                          recipe.fingerprint,
                        )
                }
              />
            )}
          </div>
          {!different && !missing.length && (
            <p className="text-xs">
              {t(
                "选用后默认一轮，预算按两侧各答一次设置。请在保存前再次核对。",
                "Selecting resets the budget to one round on both sides. Check again before saving.",
              )}
            </p>
          )}
          {!different && !missing.length && (
            <button
              type="button"
              className="text-cyan-200 underline"
              disabled={blocked || pending}
              onClick={() => void restore()}
            >
              {english ? "Verify and select locally" : "本机核验并选用"}
            </button>
          )}
        </>
      )}
      {failed && (
        <p role="alert">
          {english
            ? "Cannot verify this selection. Check revisions and file integrity."
            : "无法复原题单，请检查分片版本和完整性。"}
        </p>
      )}
    </details>
  );
}
