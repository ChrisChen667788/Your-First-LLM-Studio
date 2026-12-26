"use client";

import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";
import Link from "next/link";

type AdminFeatureHandoffPanelProps = {
  locale: string;
  route: "/models" | "/fine-tune" | "/retrieval";
  feature: "models" | "fine-tune" | "retrieval";
};

export function AdminFeatureHandoffPanel({ locale, route, feature }: AdminFeatureHandoffPanelProps) {
  const ui = interfaceText(preferredLocale(locale, []));
  const content = {
    models: ui("搜索与安装模型", "Find and install models", "搜尋與安裝模型", "모델 검색 및 설치", "モデルの検索とインストール"),
    "fine-tune": ui("管理微调任务", "Manage fine-tuning jobs", "管理微調工作", "미세 조정 관리", "微調整の管理"),
    retrieval: ui("管理知识库", "Manage knowledge base", "管理知識庫", "지식 베이스 관리", "ナレッジベースの管理"),
  };
  return (
    <Link
      href={route}
      className="inline-flex min-h-10 items-center rounded-lg border border-white/10 px-3 py-2 text-sm text-cyan-100 transition hover:bg-white/10"
    >
      {content[feature]}
    </Link>
  );
}
