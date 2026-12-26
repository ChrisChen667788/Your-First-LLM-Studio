"use client";

import Link from "next/link";
import { SurfaceSymbol } from "@/components/layout/SurfaceSymbol";
import { useLocale } from "@/components/layout/LocaleProvider";
import { interfaceText } from "@/components/layout/workspace-routes";

export default function NotFound() {
  const {locale} = useLocale();
  const t = interfaceText(locale);
  return (
    <main className="workbench mx-auto max-w-2xl px-5 py-16">
      <section className="panel-empty">
        <SurfaceSymbol name="search"/>
        <h1 className="text-2xl font-semibold">{t("找不到这个页面","Page not found","找不到此頁面","페이지를 찾을 수 없습니다","ページが見つかりません")}</h1>
        <p>{t("检查链接，或通过顶部的快速跳转查找页面。","Check the link or use Quick switch to find a page.","檢查連結或使用快速跳轉。","링크를 확인하거나 빠른 이동을 사용하세요.","リンクを確認するか、クイック移動をお使いください。")}</p>
        <Link href="/" className="studio-primary">{t("返回工作台","Back to workspace","返回工作台","작업 공간으로","ワークスペースに戻る")}</Link>
      </section>
    </main>
  );
}
