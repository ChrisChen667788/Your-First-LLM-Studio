"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { destinations, interfaceText } from "@/components/layout/workspace-routes";

export default function WorkspaceError({ error, reset }: { error: Error; reset: () => void }) {
  const { locale } = useLocale();
  const t = interfaceText(locale);
  const router = useRouter();
  const pathname = usePathname();
  const atHistory = pathname === "/experiments";
  const page = destinations.find((item) => item.path === pathname);
  const name = page ? t(...page.labels) : t("页面", "this page", "頁面", "페이지", "ページ");
  const [retrying, startRetry] = useTransition();
  const recovery = useRef<HTMLElement>(null);
  useEffect(() => {
    recovery.current?.focus();
  }, [error]);
  const waiting = t("正在重新加载…", "Reloading…", "正在重新載入…", "다시 불러오는 중…", "再読み込み中…");
  const again = t(
    "重新加载页面",
    "Reload page",
    "重新載入頁面",
    "페이지 다시 불러오기",
    "ページを再読み込み",
  );
  return (
    <main className="workbench">
      <section
        className="workspace-recovery"
        ref={recovery}
        tabIndex={-1}
        aria-labelledby="recovery-title"
        aria-describedby="recovery-guidance"
      >
        <h1 id="recovery-title">
          <StudioIcon name="alert" size={23} />
          {t(
            `${name}加载失败`,
            `Couldn’t load ${name}`,
            `無法載入${name}`,
            `${name} 로드 실패`,
            `${name}を読み込めません`,
          )}
        </h1>
        <p id="recovery-guidance">
          {atHistory
            ? t(
                "请重新加载实验记录。确认任务状态前，请勿重复提交。",
                "Reload Experiments. Check the status of your last task before submitting again.",
                "請重新載入實驗記錄。確認工作狀態前，請勿重複提交。",
                "실험 기록을 다시 불러오세요. 작업 상태를 확인하기 전에는 다시 제출하지 마세요.",
                "実験履歴を再読み込みし、タスクの状態を確認してから再送信してください。",
              )
            : t(
                "若刚才启动了任务，请先到实验记录核对状态，以免重复提交。",
                "If you just started a task, check its status in Experiments before submitting again.",
                "若剛才啟動了工作，請先在實驗記錄核對狀態，避免重複提交。",
                "작업을 시작했다면 다시 제출하기 전에 실험 기록을 확인하세요.",
                "タスクを開始した場合は再送信する前に実験履歴を確認してください。",
              )}
        </p>
        <div>
          <button
            type="button"
            className="studio-primary"
            aria-disabled={retrying}
            aria-busy={retrying}
            onClick={() => {
              if (retrying) return;
              // Resetting the client boundary alone would reuse a failed server response.
              startRetry(() => {
                router.refresh();
                reset();
              });
            }}
          >
            <StudioIcon name="refresh" size={16} />
            {retrying ? waiting : again}
          </button>
          <Link href={atHistory ? "/" : "/experiments"} prefetch={false}>
            <StudioIcon name={atHistory ? "home" : "history"} size={16} />
            {atHistory
              ? t("返回工作台", "Back to overview", "返回工作台", "개요로 돌아가기", "概要に戻る")
              : t("实验记录", "Experiments", "實驗記錄", "실험 기록", "実験履歴")}
          </Link>
        </div>
        <span role="status" className="sr-only">
          {retrying ? waiting : ""}
        </span>
      </section>
    </main>
  );
}
