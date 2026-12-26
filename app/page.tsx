"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { StudioIcon, type StudioIconName } from "@/components/layout/StudioIcon";
import { interfaceText } from "@/components/layout/workspace-routes";
import { ModelLayers } from "@/components/layout/ModelLayers";
import examples from "@/features/benchmark/offline-pairs.json";

type Recent = { id: string; label: string; createdAt: string };
const names: Record<string, string> = {
  "local-qwen35-0.8b-4bit": "Qwen3.5 0.8B",
  "local-qwen35-4b-4bit": "Qwen3.5 4B",
};

function OfflineResult() {
  const { locale } = useLocale();
  const t = interfaceText(locale);
  const [index, setIndex] = useState(0);
  const current = examples.cases[index];
  const [a, b] = current.answers;
  const limit = Math.max(a.ms, b.ms);
  const delta = Math.abs(b.ms - a.ms);
  const controls = [
    t("群聊改期", "Rescheduling", "群聊改期", "일정 변경", "予定変更"),
    t("代码调试", "Debugging", "程式除錯", "코드 수정", "コード修正"),
  ];
  return (
    <article className="overview-panel sample">
      <header>
        <div className="row-label">
          <span className="sample-emblem">
            <StudioIcon name="compare" size={17} />
          </span>
          <h2>{t("离线示例", "Offline example", "離線範例", "오프라인 예시", "オフラインの例")}</h2>
        </div>
        <div className="sample-select">
          {controls.map((item, i) => (
            <button key={i} aria-pressed={index === i} onClick={() => setIndex(i)}>
              {item}
            </button>
          ))}
        </div>
      </header>
      <div className="sample-body" aria-live="polite">
        <h3>
          {index === 0
            ? t(
                "周会最终定在什么时候？",
                "When was the meeting rescheduled to?",
                "週會最後改到何時？",
                "주간 회의는 언제로 변경됐나요?",
                "定例会はいつに変更された？",
              )
            : t(
                "如何让空列表的平均值返回 0？",
                "How should mean([]) return 0?",
                "如何讓空清單的平均值回傳 0？",
                "빈 목록에서 0을 반환하려면?",
                "空のリストで 0 を返すには？",
              )}
        </h3>
        <p>
          {index === 0
            ? t(
                "周三下午三点的周会改到了周四，周五另有客户演示。",
                "The Wednesday meeting moved to Thursday. A client demo is on Friday.",
                "週三下午三點的週會改到週四，週五另有客戶簡報。",
                "수요일 회의가 목요일로 변경됐고 금요일은 고객 시연입니다.",
                "水曜の会議は木曜に変更。金曜には顧客デモがあります。",
              )
            : t(
                "修复 Python 函数 mean(xs)，保留非空列表的计算方式。",
                "Fix mean(xs) in Python while preserving the result for non-empty lists.",
                "修正 mean(xs)，保留非空清單的計算方式。",
                "Python의 mean(xs) 함수를 수정합니다.",
                "空でない場合の計算は変えずに mean(xs) を修正。",
              )}
        </p>
        <div className="sample-pair">
          {current.answers.map((answer, i) => (
            <div key={answer.model}>
              <div className="pair-name">
                <i aria-hidden="true">{i ? "B" : "A"}</i>
                {names[answer.model] ?? answer.model}
              </div>
              {index === 0 ? <strong lang="zh-CN">{answer.answer}</strong> : <pre>{answer.answer}</pre>}
              <div className="answer-state" data-ok={!!i}>
                <StudioIcon name={i ? "check" : "close"} size={14} />
                {i
                  ? t("回答正确", "Correct", "回答正確", "정답", "正解")
                  : index === 0
                    ? t("沿用旧时间", "Old time", "沿用舊時間", "이전 시간", "変更前の時刻")
                    : t("仍会除以零", "Division by zero", "仍會除以零", "0으로 나눔", "ゼロ除算")}
              </div>
              <div className="pair-speed">
                <div>
                  <div style={{ width: (answer.ms / limit) * 100 + "%" }} />
                </div>
                <span>{answer.ms.toLocaleString(locale)} ms</span>
              </div>
            </div>
          ))}
        </div>
        <div className="sample-outcome">
          <StudioIcon name="clock" size={16} />
          <span>
            {index === 0
              ? t(
                  `4B 识别了最新安排，用时多 ${delta} 毫秒。`,
                  `4B got the new time right and took ${delta} ms longer.`,
                  `4B 採用新時間，多等 ${delta} 毫秒。`,
                  `4B가 변경 시간을 맞혔고 ${delta}ms 더 걸렸습니다.`,
                  `4B は変更後の時刻を正答し、${delta} ms 長くかかりました。`,
                )
              : t(
                  `4B 处理了空列表，快 ${delta} 毫秒。`,
                  `4B handled the empty list and finished ${delta} ms sooner.`,
                  `4B 處理了空清單，快 ${delta} 毫秒。`,
                  `4B가 빈 목록을 처리하고 ${delta}ms 빨랐습니다.`,
                  `4B は空リストを処理し、${delta} ms 速く完了しました。`,
                )}
          </span>
        </div>
      </div>
      <footer>
        <span>
          <StudioIcon name="monitor" size={14} />
          {examples.device} · {examples.date}
        </span>
        <details key={index}>
          <summary>{t("查看原题", "Original prompt", "查看原題", "원문 보기", "元の質問")}</summary>
          <pre lang="zh-CN">{current.prompt}</pre>
          <p>
            {t(
              "两份配置的模板不同，每题各测一次。",
              "Different templates, one run per setup.",
              "兩份設定的範本不同，各跑一次。",
              "템플릿별로 한 번씩 실행했습니다.",
              "テンプレートは異なり、各 1 回の実行です。",
            )}
          </p>
        </details>
      </footer>
    </article>
  );
}

function useRecentEvaluations() {
  const [recent, setRecent] = useState<Recent[] | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/benchmarks/upgrade", { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const { sessions } = await res.json();
        if (
          !Array.isArray(sessions) ||
          !sessions.every(
            (item) =>
              item &&
              typeof item.id === "string" &&
              typeof item.label === "string" &&
              Number.isFinite(Date.parse(item.createdAt)),
          )
        )
          throw Error();
        if (!controller.signal.aborted) setRecent(sessions.slice(0, 5));
      })
      .catch(() => {
        if (!controller.signal.aborted) setRecent("failed");
      });
    return () => controller.abort();
  }, [attempt]);
  return {
    recent,
    retry: () => {
      setRecent(null);
      setAttempt((n) => n + 1);
    },
  };
}

function RecentList({ recent, retry }: ReturnType<typeof useRecentEvaluations>) {
  const { locale } = useLocale();
  const t = interfaceText(locale);
  return (
    <section className="overview-panel overview-recent">
      <header>
        <div className="row-label">
          <StudioIcon name="history" />
          <h2>{t("最近的换模评测", "Recent evaluations", "最近的換模評測", "최근 평가", "最近の評価")}</h2>
        </div>
        <Link href="/benchmarks/upgrade">
          {t("所有评测", "All evaluations", "所有評測", "모든 평가", "すべての評価")}
          <StudioIcon name="right" size={15} />
        </Link>
      </header>
      {recent === null ? (
        <p role="status">{t("正在读取记录…", "Loading…", "載入中…", "불러오는 중…", "読み込み中…")}</p>
      ) : recent === "failed" ? (
        <p role="alert">
          {t(
            "无法读取评测记录。",
            "Could not load evaluations.",
            "無法載入評測記錄。",
            "기록을 불러올 수 없습니다.",
            "記録を取得できません。",
          )}{" "}
          <button onClick={retry}>{t("重试", "Retry", "重試", "다시 시도", "再試行")}</button>
        </p>
      ) : recent.length ? (
        <ul>
          {recent.map((s) => (
            <li key={s.id}>
              <Link href={"/benchmarks/upgrade?id=" + encodeURIComponent(s.id)}>
                <StudioIcon name="test" />
                <span>{s.label}</span>
                <time dateTime={s.createdAt}>
                  {new Date(s.createdAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}
                </time>
                <StudioIcon name="right" size={15} />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {t(
            "还没有评测记录。保存方案后，可以从这里继续。",
            "No evaluations yet. Saved plans will appear here.",
            "尚無評測記錄。可從這裡繼續已儲存的方案。",
            "저장된 평가 계획이 여기에 표시됩니다.",
            "保存した評価プランがここに表示されます。",
          )}
          <Link className="inline-flex items-center gap-1" href="/benchmarks/upgrade?example=1">
            {t(
              "试用离线示例",
              "Try an offline example",
              "試用離線範例",
              "오프라인 예시 열기",
              "オフラインの例を試す",
            )}{" "}
            <StudioIcon name="arrow" size={15}/>
          </Link>
        </p>
      )}
    </section>
  );
}

export default function Home() {
  const { locale } = useLocale();
  const t = interfaceText(locale);
  const history = useRecentEvaluations();
  const returning = Array.isArray(history.recent) && history.recent.length > 0;
  const entries: [string, StudioIconName, string, string][] = [
    [
      "/compare",
      "compare",
      t("并排对比", "Compare answers", "並排比較", "나란히 비교", "並べて比較"),
      t(
        "同一个问题，查看多份回答",
        "One prompt, multiple answers",
        "同一個問題，多份回答",
        "한 질문에 대한 여러 답변",
        "同じ質問で複数の回答を確認",
      ),
    ],
    [
      "/benchmarks/device-check",
      "device",
      t("设备与并发测试", "Test local load", "裝置與並行測試", "부하 테스트", "負荷テスト"),
      t(
        "看首字等待和按时答对率",
        "Check latency and timely answers",
        "查看首字等待與準時答對率",
        "대기 시간과 정답률 확인",
        "待ち時間と時間内の正答率を確認",
      ),
    ],
    [
      "/models",
      "models",
      t("管理模型", "Manage models", "管理模型", "모델 관리", "モデル管理"),
      t(
        "查看本机权重，查找新模型",
        "Inspect weights or find a new model",
        "查看本機權重或尋找模型",
        "가중치 확인 및 모델 검색",
        "ローカルのモデルと新しい候補を確認",
      ),
    ],
    [
      "/agent",
      "chat",
      t("开始对话", "Start a chat", "開始對話", "채팅 시작", "チャットを開始"),
      t(
        "试用一个模型，调整参数",
        "Try a model and adjust settings",
        "試用模型並調整設定",
        "모델 테스트 및 설정 변경",
        "モデルを試して設定を調整",
      ),
    ],
  ];
  return (
    <main className="overview">
      <header className="overview-head">
        <div>
          <h1>
            {t(
              "模型选型工作台",
              "Model workspace",
              "模型選型工作台",
              "모델 평가 작업 공간",
              "モデル評価ワークスペース",
            )}
          </h1>
          <p>
            {t(
              "用自己的任务比较模型、量化版本和 LoRA，复测上次的错题。",
              "Compare models, quantization and LoRA on your tasks. Retest past failures.",
              "用自己的任務比較模型、量化與 LoRA，重測上次答錯的題目。",
              "내 작업으로 모델, 양자화, LoRA를 비교하고 이전 실패를 다시 확인합니다.",
              "自分のタスクでモデル、量子化、LoRA を比較し、過去の失敗を再確認できます。",
            )}
          </p>
          <div className="hero-actions">
            <Link className="studio-primary" href="/benchmarks/upgrade">
              <StudioIcon name="plus" />
              {t("新建换模评测", "New evaluation", "新增換模評測", "새 평가", "新しい評価")}
            </Link>
            <Link className="hero-restore" href="/benchmarks/upgrade/portable">
              <StudioIcon name="restore" size={16} />
              {t("恢复归档", "Restore archive", "還原封存", "기록 복원", "アーカイブを復元")}
            </Link>
          </div>
        </div>
        <ModelLayers />
      </header>
      <div className="overview-body">
        {returning ? <RecentList {...history} /> : <OfflineResult />}
        <section className="overview-panel overview-links">
          <header>
            <h2>{t("快速开始", "Quick start", "快速開始", "빠른 시작", "クイックスタート")}</h2>
          </header>
          {entries.map(([href, icon, title, note]) => (
            <Link href={href} key={href} prefetch={false}>
              <i data-quick={icon}>
                <StudioIcon name={icon} size={21} />
              </i>
              <div>
                <strong>{title}</strong>
                <p>{note}</p>
              </div>
              <StudioIcon name="right" size={16} />
            </Link>
          ))}
        </section>
      </div>
      {returning ? (
        <details className="overview-replay">
          <summary>
            {t(
              "查看离线示例",
              "View offline examples",
              "檢視離線範例",
              "오프라인 예시 보기",
              "オフラインの例を見る",
            )}
          </summary>
          <OfflineResult />
        </details>
      ) : (
        <RecentList {...history} />
      )}
    </main>
  );
}
