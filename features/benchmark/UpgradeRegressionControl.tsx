"use client";
import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import React, { useEffect, useState } from "react";
import type { RegressionObservation } from "./upgrade-regression-types";
import { compileRuleInput } from "./PersonalJsonRuleEditor";

type CollectSource =
  | {
      action: "history";
      logId: string;
      itemId: string;
      targetId: string;
      profile?: string;
      thinkingMode?: string;
      run: number;
    }
  | { action: "benchmark"; sessionId: string; pairId: string; side: "baseline" | "candidate" }
  | { action: "compare"; runId: string; targetId: string; prompt: string; output: string };
export async function regressionRequest(body?: object, signal?: AbortSignal) {
  const response = await fetch(
    "/api/benchmarks/regressions",
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal,
        }
      : { cache: "no-store", signal },
  );
  const value = await response.json();
  if (!response.ok) throw new Error(value.error ?? "无法读取错例库。");
  return value;
}
export function UpgradeRegressionControl({
  locale,
  source,
  initialReason = "",
  isEnglish = false,
}: {
  locale?: AppLocale;
  source: CollectSource;
  initialReason?: string;
  isEnglish?: boolean;
}) {
  const t = interfaceText(locale ?? (isEnglish ? "en" : "zh-CN"));
  const [reason, setReason] = useState(initialReason),
    [scene, setScene] = useState(t("给熟人回消息", "Personal messages", "給熟人回消息", "지인에게 답장", "知人への返信")),
    [group, setGroup] = useState(""),
    [stratum, setStratum] = useState(t("旧错例", "Past mistakes", "舊錯例", "이전 오답", "過去の誤答")),
    [answer, setAnswer] = useState("");
  const [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  async function save() {
    if (busy) return;
    setBusy(true);
    setStatus("");
    try {
      const data = await regressionRequest({
        ...source,
        reason,
        scenario: scene,
        source: group,
        stratum,
        ...(source.action === "compare" &&
          answer.trim() && { rule: compileRuleInput({ mode: "answer", text: answer }, isEnglish) }),
      });
      setStatus(
        (!data.scope ? t("已收录，请到新建比较的“待确认归属”中选择项目和题包。", "Saved. Assign the project and task pack in the next comparison.", "已收錄，請到新建比較的「待確認歸屬」中選擇項目和題包。", "저장했습니다. 새 비교의 소속 미확정 항목에서 프로젝트와 문제 묶음을 선택하세요.", "保存しました。新規比較の所属未確定の項目でプロジェクトと問題セットを選んでください。") :
          data.active ? t("已收录，同项目、同题包系列和场景换模时自动复测。", "Saved. Included next time for this project, task series and scenario.", "已收錄，同項目、同題包系列和場景換模時自動復測。", "저장했습니다. 동일 프로젝트, 문제 시리즈, 시나리오의 모델을 교체할 때 자동으로 다시 평가합니다.", "保存しました。同じプロジェクト、問題セットの系列、場面でモデルを切り替える際に自動で再テストします。") : t("错例已停用，可在新建比较时重新启用。", "This example is inactive. Enable it in a new comparison.", "錯例已停用，可在新建比較時重新啓用。", "오답을 비활성화했습니다. 새 비교에서 다시 활성화할 수 있습니다.", "誤答を無効にしました。新規比較で再度有効にできます。")) +
          (data.review ? (data.review.passed === true ? t(" 原答复判通过。", " Saved answer passed on replay.", " 原答復判通過。", " 원본 답변 재채점 통과.", " 元の回答の再採点で合格。") :
            data.review.passed === false ? t(" 原答复判未通过。", " Saved answer failed on replay.", " 原答復判未通過。", " 원본 답변 재채점 미통과.", " 元の回答の再採点で不合格。") :
              t(" 原答复判待核实。", " Replay unverified.", " 原答復判待覈實。", " 원본 답변 재채점 확인 대기.", " 元の回答の再採点は未確認。")) : "") +
          t(" 新推理 0 次。", " No new model calls.", " 新推理 0 次。", " 새 추론 0회.", " 新規推論0回。"),
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : t("收录失败。", "Unable to save.", "收錄失敗。", "저장하지 못했습니다.", "保存できませんでした。"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="my-2 rounded-md border border-white/15 p-2 text-sm">
      <summary className="cursor-pointer text-cyan-200">{t("收录这份原答为回归错例", "Save this answer for retesting", "收錄這份原答為回歸錯例", "원본 답변을 회귀 테스트 오답으로 저장", "元の回答を回帰テストの誤答として保存")}</summary>
      {source.action === "compare" && (
        <div className="mt-2 grid gap-2">
          <p>{t("保存本次 Compare 的输入与原答。下次按单轮文本任务重测，工具与历史对话仅属于原运行。", "Save this prompt and answer. Retests use one text turn without tools or chat history.", "儲存本次 Compare 的輸入與原答。下次按單輪文本任務重測，工具與歷程對話僅屬於原執行。", "이번 비교의 입력과 원본 답변을 저장합니다. 다음에는 단일 텍스트 대화로 재평가하며 도구와 대화 이력은 원래 실행에만 해당합니다.", "今回の比較の入力と元の回答を保存します。次回は単発のテキスト課題として再評価し、ツールと会話履歴は元の実行のみに使います。")}</p>
          <label>
            {t("回归场景", "Scenario", "回歸場景", "회귀 테스트 시나리오", "回帰テストの場面")}{" "}
            <input className="bg-slate-900 p-1" value={scene} onChange={(e) => setScene(e.target.value)} />
          </label>
          <label>
            {t("材料来源（同一材料共用名称）", "Source name (use the same name for related items)", "材料來源（同一材料共用名稱）", "자료 출처(같은 자료는 같은 이름)", "資料の出典（同じ資料は同じ名前）")}{" "}
            <input className="bg-slate-900 p-1" value={group} onChange={(e) => setGroup(e.target.value)} />
          </label>
          <label>
            {t("分层", "Stratum", "分層", "그룹", "層")}{" "}
            <input
              className="bg-slate-900 p-1"
              value={stratum}
              onChange={(e) => setStratum(e.target.value)}
            />
          </label>
          <label>
            {t("参考 JSON 对象（可选）", "Expected JSON object (optional)", "參考 JSON 對象（可選）", "참조 JSON 객체(선택)", "参照用 JSON オブジェクト（任意）")}{" "}
            <textarea
              className="block bg-slate-900 p-1"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
            />
          </label>
        </div>
      )}
      <label className="mt-2 block">
        {t("错在哪里", "What went wrong", "錯在哪裡", "오류 내용", "誤りの内容")}{" "}
        <input
          dir="auto" className="block w-full rounded bg-slate-900 p-1"
          value={reason}
          maxLength={1000}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <button
        className="mt-2 rounded border px-2 py-1 disabled:opacity-50"
        type="button"
        disabled={
          busy ||
          !reason.trim() ||
          (source.action === "compare" && (!group.trim() || !scene.trim() || !stratum.trim()))
        }
        onClick={() => void save()}
      >
        {t("保存原答并加入错例库", "Add to regression cases", "儲存原答並加入錯例庫", "답변 저장 및 오답 목록에 추가", "回答を保存して誤答一覧に追加")}
      </button>
      {status && <p role="status">{status}</p>}
    </details>
  );
}

export function RegressionOriginals({ locale, id, isEnglish=false }: { locale?: AppLocale; id: string; isEnglish?: boolean }) {
  return <OriginalAnswers locale={locale} key={id} id={id} isEnglish={isEnglish} />;
}

function OriginalAnswers({ locale, id, isEnglish }: { locale?: AppLocale; id: string; isEnglish: boolean }) {
  const t = interfaceText(locale ?? (isEnglish ? "en" : "zh-CN"));
  const [open, setOpen] = useState(false),
    [rows, setRows] = useState<RegressionObservation[] | null>(null),
    [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    fetch("/api/benchmarks/regressions?id=" + encodeURIComponent(id), { signal: ctrl.signal, cache: "no-store" })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error);
        if (!ctrl.signal.aborted) {
          setRows(data.observations);
          setError("");
        }
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [open, id, retry]);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="text-xs">
      <summary className="cursor-pointer text-cyan-200">{t("回看收录时的原答", "View the original failure", "回看收錄時的原答", "저장 당시의 답변 보기", "保存時の元の回答を見る")}</summary>
      {error && <div role="alert" className="my-2 flex flex-wrap items-center gap-3 text-amber-200">
        {t("无法读取原答。请检查本地服务。", "Could not load the original answers. Check the local service.", "無法讀取原答。請檢查本機服務。", "원본 답변을 불러오지 못했습니다. 로컬 서비스를 확인하세요.", "元の回答を読み込めません。ローカルサービスを確認してください。")}
        <button type="button" className="rounded-lg border border-current px-3 py-1.5" onClick={() => {
          setError("");
          setRetry(n => n + 1);
        }}>{t("重试", "Retry", "重試", "다시 시도", "再試行")}</button>
      </div>}
      {!error && !rows && open && <p role="status">{t("读取原答中…", "Loading original answers…", "讀取原答中…", "답변을 불러오는 중…", "元の回答を読み込み中…")}</p>}
      {!error && rows?.length === 0 && <p role="status">{t("没有收录的原答。", "No saved answers.", "沒有收錄的原答。", "저장된 답변이 없습니다.", "保存した回答はありません。")}</p>}
      {!error && rows?.map((r) => (
        <div
          className="mt-2 border-t border-white/10 py-2"
          key={JSON.stringify([r.runId, r.targetId, r.round, r.at])}
        >
          <p>
            {r.origin === "compare" ? t("并排对比", "Compare", "並排對比", "나란히 비교", "並べて比較") : t("模型评测", "Benchmarks", "模型評測", "벤치마크", "ベンチマーク")} · <bdi>{r.targetId}</bdi> · {t("轮次", "Round", "輪次", "회차", "回")} {r.round} · <bdi>{r.reason}</bdi>
          </p>
          <p dir="auto" className="whitespace-pre-wrap break-words">{r.output}</p>
        </div>
      ))}
    </details>
  );
}
