"use client";

import Link from "next/link";

type AdminFeatureHandoffPanelProps = {
  locale: string;
  route: "/models" | "/fine-tune" | "/retrieval";
  feature: "models" | "fine-tune" | "retrieval";
};

const content = {
  models: ["Find and install models", "搜索与安装模型"],
  "fine-tune": ["Manage fine-tuning jobs", "管理微调任务"],
  retrieval: ["Manage knowledge base", "管理知识库"],
} as const;

export function AdminFeatureHandoffPanel({ locale, route, feature }: AdminFeatureHandoffPanelProps) {
  return (
    <Link
      href={route}
      className="inline-flex min-h-10 items-center rounded-lg border border-white/10 px-3 py-2 text-sm text-cyan-100 transition hover:bg-white/10"
    >
      {content[feature][locale.startsWith("en") ? 0 : 1]}
    </Link>
  );
}
