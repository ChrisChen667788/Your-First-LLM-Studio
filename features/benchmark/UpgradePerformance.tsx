import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import type { AgentBenchmarkResult } from "@/lib/agent/types";
import { estimateUpgradePerformance } from "./upgrade-performance";

export function UpgradePerformance({ locale, results, callsPerTarget, isEnglish = false, mode = "pilot" }: {
  locale?: AppLocale;
  results: AgentBenchmarkResult[]; callsPerTarget: number; isEnglish?: boolean; mode?: "pilot" | "evaluation";
}) {
  const t = interfaceText(locale ?? (isEnglish ? "en" : "zh-CN"));
  const fmt = (value: number | null | undefined, unit: string, scale = 1) =>
    value == null ? t("未测", "Unmeasured", "未測", "미측정", "未測定") : (value / scale).toLocaleString(locale ?? (isEnglish ? "en" : "zh-CN"), { maximumFractionDigits: 2 }) + " " + unit;
  return <div className="up-perf">
    {mode === "pilot" && <p className="text-sm text-slate-400">{t("每个模型串行执行一批。预算按相近长度题目的实测响应耗时乘 0.75 至 1.5，再加一次已测的准备耗时。长答案可能超出此范围。", "One serial batch per model. Estimated time uses 0.75× to 1.5× observed response durations for similarly sized questions, plus measured preparation once. Longer answers can exceed this range.", "每個模型串行執行一批。預算按相近長度題目的實測響應耗時乘 0.75 至 1.5，再加一次已測的準備耗時。長答案可能超出此範圍。", "모델별로 한 묶음씩 순차 실행합니다. 비슷한 길이의 문제에서 측정한 응답 시간의 0.75~1.5배에 준비 시간을 한 번 더합니다. 긴 답변은 범위를 초과할 수 있습니다.", "モデルごとに1バッチずつ順次実行します。同程度の長さの問題の実測応答時間を0.75～1.5倍し、準備時間を1回分加えます。長い回答では超えることがあります。")}</p>}
    {results.map(result => {
      const p = estimateUpgradePerformance(result, callsPerTarget);
      const partial = mode === "evaluation" && result.samples.length !== callsPerTarget;
      const labels = [
        [t("总参数 / 激活参数", "Total / active parameters", "總參數 / 啟用參數", "전체 / 활성 매개변수", "総パラメーター / 有効パラメーター"), [p.totalParameters, p.activeParameters].map(n => fmt(n, "B", 1e9)).join(" / ")],
        [t("权重文件大小 / MLX 分配器峰值", "Weight files / MLX allocator peak", "權重檔案大小 / MLX 分配器峰值", "가중치 파일 / MLX 할당 최대치", "重みファイル / MLX 割り当てピーク"), [p.weightFileBytes, p.peakMlxBytes].map(n => fmt(n, "MiB", 2 ** 20)).join(" / ")],
        [t("冷加载 / 准备总耗时", "Cold load / total preparation", "冷載入 / 準備總耗時", "콜드 로드 / 총 준비 시간", "コールドロード / 準備時間の合計"), (result.loadEvidence?.state === "resident" ? t("已驻留", "Already resident", "已駐留", "이미 로드됨", "読み込み済み") : fmt(result.loadEvidence?.coldLoadMs, "s", 1000)) + " / " + fmt(p.preparationMs, "s", 1000)],
        [t("本次成功均值 · 首个可见字 / 客户端整题耗时", "Latest run averages · first visible text / client response", "本次成功均值 · 首個可見字 / 客戶端整題耗時", "이번 성공 평균 · 첫 글자 / 전체 응답", "今回の成功平均 · 最初の文字 / 全体の応答"), [p.meanVisibleMs, p.meanResponseMs].map(n => fmt(n, "ms")).join(" / ")],
        [t("运行时原生解码速率", "Native decoding rate", "執行時原生解碼速率", "런타임 디코딩 속도", "ランタイムのデコード速度"), fmt(p.nativeDecodeTps, "tokens/s")],
      ];
      return <article key={result.targetId} className="space-y-2">
        <h4 className="font-medium">{result.targetLabel}</h4>
        <div className="text-xs text-slate-300">{t("累计成功 / 失败 / 未派发", "Cumulative successes / failures / not dispatched", "累計成功 / 失敗 / 未派發", "누적 성공 / 실패 / 미전송", "累計成功 / 失敗 / 未送信")} {p.succeeded} / {p.failed} / {p.skipped}{p.unknown > 0 && (t(" · 派发未核实 ", " · Dispatch unknown ", " · 派發未覈實 ", " · 전송 미확인 ", " · 送信未確認 ") + p.unknown)} · {t("共", "samples", "共", "표본", "サンプル")} {p.measured} {t("条", "", "條", "건", "件")}{p.oom > 0 && t(" · 内存不足", " · Out of memory", " · 記憶體不足", " · 메모리 부족", " · メモリ不足")}</div>
        <dl className="grid gap-1 text-sm sm:grid-cols-2">{labels.map(([label, value]) => <div key={label}><dt className="text-slate-400">{label}</dt><dd>{value}</dd></div>)}</dl>
        {mode === "pilot" ? <p className="text-sm">{t("计划", "Budget for", "計劃", "계획", "予定")} {callsPerTarget} {t("次调用", "calls", "次呼叫", "회 호출", "回呼び出し")} · {p.budgetMs ? p.budgetMs.map(n => fmt(n, "s", 1000)).join(" – ") : t("证据不足", "Insufficient evidence", "證據不足", "근거 부족", "根拠不足")}{p.budgetMs && p.preparationMs == null ? t("（仅请求耗时，加载状态未知）", " (request time only; load state unknown)", "（僅請求耗時，載入狀態未知）", "(요청 시간만, 로드 상태 미상)", "（リクエスト時間のみ、読み込み状態不明）") : ""}</p> :
          <p className="text-sm tabular-nums">
            {t("累计请求等待", "Cumulative request waits", "累計請求等待", "누적 요청 대기 시간", "リクエスト待ち時間の累計")} · {t("成功", "Success", "成功", "성공", "成功")} {p.succeeded ? fmt(p.successfulRequestMs, "ms") : "—"}
            {" · "}{t("失败", "Failure", "失敗", "실패", "失敗")} {p.failed || p.unknown || partial ? fmt(p.failedRequestMs, "ms") : "—"}
            {" · "}{t("合计", "Total", "合計", "합계", "合計")} {partial || p.unknown ? t("未知", "Unknown", "未知", "알 수 없음", "不明") : p.succeeded || p.failed ? fmt(p.attemptedRequestMs, "ms") : "—"}
          </p>}
      </article>;
    })}
  </div>;
}
