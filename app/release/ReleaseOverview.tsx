"use client";

import Link from "next/link";
import { useLocale } from "@/components/layout/LocaleProvider";
import { StudioSurface } from "@/components/layout/StudioPageShell";
import type { PublicReleaseEvidenceResponse } from "@/features/experiments/contracts";
import release from "../../release-state.json";

type Archive = Pick<PublicReleaseEvidenceResponse, "docsFiles" | "totals" | "blockers" | "releaseNoteDraft"> & {
  captured: number;
  flowCount: number;
  operations: number;
  example?: Pick<
    PublicReleaseEvidenceResponse["demoCapture"]["flows"][number],
    "label" | "route" | "purpose" | "ok" | "screenshotPath"
  >;
};

const status: Record<string, [string, string]> = {
  hold: ["暂停发布", "On hold"],
  blocked: ["未通过", "Blocked"],
  pass: ["已通过", "Passed"],
  ready: ["准备就绪", "Ready"],
  complete: ["已完成", "Complete"],
};

const reasons: Record<string, string> = {
  "Apple Developer ID notarization and staple evidence is missing.": "核验 Apple 开发者签名、公证和公证票据。",
  "An independently trusted clean-machine organization receipt is missing.": "由独立机构在全新环境验证安装。",
  "Authenticated non-loopback workflow invocation evidence is missing.": "验证其他设备通过身份认证调用工作流。",
  "Distributed workflow worker recovery evidence is missing.": "验证分布式工作流的故障恢复。",
  "Real OIDC/SCIM lifecycle and trusted identity-proxy rotation evidence is missing.":
    "验证 OIDC、SCIM 账号管理和身份代理轮换。",
  "Deployed-Postgres concurrent-user conflict, backup/restore, and externally retained audit evidence is missing.":
    "验证 PostgreSQL 并发冲突、备份恢复和异地审计。",
  "Configured pgvector, embedding, cross-encoder reranker, and ACL acceptance evidence is missing.":
    "验证向量检索、重排序和访问权限。",
  "No exported OpenTelemetry/Langfuse production trace receipt is available.": "验证生产环境的调用记录可导出。",
  "The real adapter release candidate still requires an independent worker rerun and organization sign-off.":
    "独立复测候选适配器并完成机构验收。",
  "An organization-controlled remote artifact registry read-back receipt is missing.": "验证组织能从远程仓库读回发布文件。",
  "Managed billing delivery and cross-region failover receipts are missing.": "验证托管计费和跨区域故障切换。",
  "AWS workload identity, KMS signing, and S3 Object Lock archive evidence is missing.":
    "验证 AWS 工作负载身份、KMS 签名和 S3 归档保护。",
};

const docs: Record<string, string> = {
  "Release train": "版本计划",
  "Open source backlog": "开源任务",
  "Launch kit": "发布资料",
  "v0.4.2 release note": "v0.4.2 更新说明",
};

export function ReleaseOverview({ archive }: { archive: Archive }) {
  const { locale } = useLocale();
  const en = locale === "en";
  const t = (zh: string, english: string) => (en ? english : zh);
  const state = (key: string) => status[key]?.[en ? 1 : 0] ?? key;
  const { totals, example } = archive;
  const versions = [
    [t("源码版本", "Source"), "v" + release.sourceVersion],
    [t("GitHub 公开版", "GitHub release"), release.latestPublicGitHubRelease],
    [t("桌面候选版", "Desktop candidate"), release.latestDesktopCandidate],
  ];
  const checks = [
    [t("本机验收", "Local checks"), release.localAcceptanceStatus],
    [t("对外发行", "Distribution"), release.distributionStatus],
    [t("生产环境验收", "Production checks"), release.productionStatus],
  ];
  const panel = "rounded-xl border border-white/10 bg-slate-950/70 p-5";
  return (
    <StudioSurface>
      <div className="mx-auto max-w-5xl space-y-5 py-4 text-sm">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-white">{t("发布状态", "Release status")}</h1>
          <div className="flex items-center gap-5 text-cyan-300">
            <Link className="hover:underline" href="/experiments">
              {t("实验记录", "Experiments")}
            </Link>
            <Link className="hover:underline" href="/fine-tune">
              {t("微调", "Fine-tune")}
            </Link>
          </div>
        </header>
        <section className={panel}>
          <dl className="grid gap-4 sm:grid-cols-3">
            {versions.map(([name, version]) => (
              <div key={name}>
                <dt className="text-slate-400">{name}</dt>
                <dd className="mt-1 text-xl font-medium tabular-nums text-white">{version}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs leading-5 text-slate-400">
            {t(
              "版本号来自当前构建的发布记录。公开版和候选版未联网更新。",
              "Versions reflect this build’s release record. Online releases are not checked.",
            )}
          </p>
        </section>
        <section className={panel}>
          <h2 className="font-semibold text-white">{t("发布检查", "Release checks")}</h2>
          <dl className="mt-2 divide-y divide-white/10">
            {checks.map(([label, value]) => (
              <div className="flex items-center justify-between py-3" key={label}>
                <dt className="text-slate-300">{label}</dt>
                <dd className={value === "pass" || value === "ready" ? "text-emerald-300" : "text-amber-200"}>
                  {state(value)}
                </dd>
              </div>
            ))}
          </dl>
          {!!release.blockers.length && (
            <details className="border-t border-white/10 pt-3">
              <summary className="cursor-pointer font-medium text-slate-200">
                {t("待验证项目", "Pending checks")} · {release.blockers.length}
              </summary>
              <ol className="mt-3 list-decimal space-y-1.5 pl-5 leading-6 text-slate-300">
                {release.blockers.map((line) => (
                  <li key={line}>{en ? line : reasons[line] || line}</li>
                ))}
              </ol>
            </details>
          )}
        </section>
        <details className={panel}>
          <summary className="cursor-pointer font-medium text-white">{t("历史发布资料", "Release archive")}</summary>
          <p className="mt-3 text-slate-400">
            {t(
              "以下结果仅统计文档、演示截图和蒸馏记录。",
              "These checks cover documentation, screenshots and distillation records only.",
            )}
          </p>
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 tabular-nums text-slate-200">
            <span>
              {t("资料检查", "Archive checks")} {totals.passingCheckCount}/{totals.checkCount} ({totals.completionPct}%)
            </span>
            <span>
              {t("演示截图", "Screenshots")} {archive.captured}/{archive.flowCount}
            </span>
            <span>
              {t("已完成蒸馏", "Completed distillations")} {archive.operations}
            </span>
          </div>
          <ul className="mt-3 divide-y divide-white/10">
            {archive.docsFiles.map((file) => (
              <li className="flex items-center justify-between gap-2 py-2" key={file.relativePath}>
                <span title={file.relativePath}>{en ? file.label : docs[file.label] || file.label}</span>
                <span className="text-slate-400">{file.ok ? state("pass") : t("待检查", "Check file")}</span>
              </li>
            ))}
          </ul>
          {example && (
            <p className="mt-3 break-all text-xs leading-5 text-slate-400">
              {t("示例截图", example.label)} · {example.route} · {example.ok ? state("pass") : t("待检查", "Check file")}
              <br />
              {example.screenshotPath}
            </p>
          )}
          <details className="mt-4 text-xs text-slate-400">
            <summary className="cursor-pointer">{t("查看原始资料说明", "Original archive notes")}</summary>
            {archive.releaseNoteDraft.map((line) => (
              <p className="mt-2" key={line}>
                {line}
              </p>
            ))}
            {archive.blockers.map((line) => (
              <p className="mt-2" key={line}>
                {line}
              </p>
            ))}
            {example && <p className="mt-2">{example.purpose}</p>}
          </details>
        </details>
      </div>
    </StudioSurface>
  );
}
