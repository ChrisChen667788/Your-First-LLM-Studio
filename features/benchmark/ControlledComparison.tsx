import { reportIndex } from "./report-labels";
import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import React, { useMemo, useState } from "react";
import { calibration, contrast } from "./controlled-comparison";
import { citationOutcome } from "./long-context";
import { buildUpgradePairs, type UpgradePair, type UpgradeReportInput } from "./upgrade-report";
import { reportInput, type UpgradeDetail, type UpgradeSession, type UpgradeSettings } from "./upgrade-session";
import { sameUpgradeScope } from "./upgrade-regression-types";
import { sides } from "./upgrade-accounting";

const button =
  "rounded-md border border-cyan-300/30 px-3 py-1.5 text-cyan-100 hover:bg-cyan-400/10 disabled:opacity-50";
export function ControlTemplates({
  locale,
  prior,
  settings,
  apply,
  en,
}: {
  locale?: AppLocale;
  prior?: UpgradeSession;
  settings: UpgradeSettings;
  apply: (s: UpgradeSettings) => void;
  en: boolean;
}) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const base = prior?.settings ?? settings;
  const window = base.contextWindow === 4096 ? 8192 : 4096;
  return (
    <div className="my-3 space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} onClick={() => apply({ ...base, changeKind: "quantization" })}>
          {t("同基座双量化", "Compare two precisions", "同基座雙量化", "동일한 기반 모델에서 양자화 2개 비교", "同じベースモデルで2つの量子化を比較")}
        </button>
        {prior && (
          <button
            type="button"
            className={button}
            onClick={() => apply({ ...base, changeKind: "model", contextWindow: window })}
          >
            {t("沿用上次参数，仅调整窗口", "Reuse previous settings and change context", "沿用上次參數，僅調整窗口", "이전 설정에서 문맥 길이만 변경", "前回の設定からウィンドウのみ変更")} · {base.contextWindow} →{" "}
            {window}
          </button>
        )}
      </div>
      <p>
        {settings.changeKind === "quantization"
          ? t("选用同一基座修订的两份量化权重。运行后核对分词器、输入、模板和实际精度。", "Choose two quantizations of one pinned base. We check the tokenizer, inputs, template and measured precision.", "選用同一基座修訂的兩份量化權重。執行後核對分詞器、輸入、模板和實際精度。", "동일 기반 모델과 리비전의 양자화 가중치 두 개를 선택하세요. 실행 후 토크나이저, 입력, 템플릿과 실제 정밀도를 확인하세요.", "同じベースモデルの同じ版から量子化した重みを2つ選択します。実行後にトークナイザー、入力、テンプレート、実際の精度を確認します。")
          : t("对照上下文时，从原报告续测并保留原题和模型。报告会逐模型核对两次运行。", "To compare context limits, reuse a report with the same tasks and models. Each model is checked across runs.", "對照上下文時，從原報告續測並保留原題和模型。報告會逐模型核對兩次執行。", "문맥 비교는 원래 보고서에서 문제와 모델을 유지한 채 계속 평가하세요. 모델별로 두 실행을 비교합니다.", "コンテキストを比較する際は元のレポートから同じ問題とモデルで再開します。モデルごとに2回の実行を照合します。")}
      </p>
      {prior && (
        <p>
          {t("与上次相比", "Changes since the last run", "與上次相比", "이전 실행과 비교", "前回との比較")} ·{" "}
          {(["contextWindow", "maxTokens", "thinkingMode"] as const).map((k, i) => (
            <span key={k} className="mr-3">
              {[t("窗口", "Context", "視窗", "문맥", "コンテキスト"), t("输出上限", "Output", "輸出上限", "출력", "出力上限"), t("思考模式", "Mode", "思考模式", "추론 모드", "思考モード")][i]} {base[k]}
              {base[k] !== settings[k] ? " → " + settings[k] : ""}{" "}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
const reasons = {
  task: ["题面或规则变更", "Task or rule changed", "題面或規則變更", "문제 또는 규칙 변경", "問題文かルールに変更あり"],
  grade: ["判分或配对未核实", "Grade or pair unverified", "判分或配對未覈實", "채점 또는 쌍 미확인", "採点か組み合わせが未確認"],
  model: ["模型或基座未对齐", "Model or base unverified", "模型或基座未對齊", "모델 또는 기반 모델 불일치", "モデルかベースが不一致"],
  delivery: ["未核实完整输入", "Delivery unverified", "未覈實完整輸入", "전체 입력 미확인", "入力全体が未確認"],
  weights: ["权重摘要", "Weight digest", "權重摘要", "가중치 해시", "重みのハッシュ"],
  input: ["输入序列", "Token sequence", "輸入序列", "입력 시퀀스", "入力列"],
  tokenizer: ["分词器", "Tokenizer", "分詞器", "토크나이저", "トークナイザー"],
  template: ["模板", "Template", "模板", "템플릿", "テンプレート"],
  runtime: ["后端版本", "Runtime", "後端版本", "백엔드 버전", "バックエンドの版"],
  adapter: ["适配器状态", "Adapter state", "適配器狀態", "어댑터 상태", "アダプターの状態"],
  decode: ["输出参数", "Decoding", "輸出參數", "출력 설정", "出力設定"],
  window: ["上下文窗口", "Context limit", "上下文窗口", "문맥 창", "コンテキスト長"],
  precision: ["量化精度", "Precision", "量化精度", "양자화 정밀도", "量子化精度"],
};
const outcomes = {
  unknown: ["待核实", "Unknown", "待覈實", "확인 필요", "要確認"],
  "input-limit": ["输入被截断", "Input truncated", "輸入被截斷", "입력 잘림", "入力の切り捨て"],
  "output-limit": ["输出到达上限", "Output limit", "輸出到達上限", "출력 상한 도달", "出力上限に到達"],
  pass: ["通过", "Pass", "通過", "통과", "合格"],
  omitted: ["漏答", "Omission", "漏答", "응답 누락", "回答漏れ"],
  format: ["字段或格式错误", "Field or format error", "字段或格式錯誤", "필드 또는 형식 오류", "フィールドまたは書式の誤り"],
  unsupported: ["无依据作答", "Unsupported answer", "無依據作答", "근거 없는 답변", "根拠のない回答"],
  unsupportedFormat: ["格式错误且无依据作答", "Invalid format and unsupported answer", "格式錯誤且無依據作答", "형식 오류 및 근거 없는 답변", "書式に誤り、根拠もなし"],
  mismatch: ["答案或引文不符", "Answer or quote mismatch", "答案或引文不符", "답변 또는 인용 불일치", "回答または引用が不一致"],
};
function signed(x: number | null, unit: string, scale = 1) {
  return x === null ? "—" : (x > 0 ? "+" : "") + (x / scale).toFixed(scale === 1 ? 0 : 1) + " " + unit;
}
export function ControlReview({
  locale,
  input,
  pairs,
  session,
  en,
  inspect,
}: {
  locale?: AppLocale;
  input: UpgradeReportInput;
  pairs: UpgradePair[];
  session?: UpgradeSession;
  en: boolean;
  inspect: (id: string) => void;
}) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const [prior, setPrior] = useState<UpgradeReportInput>();
  const [state, setState] = useState<"ready" | "loading" | "failed">("ready");
  const link = session?.plan.input.reuseOf;
  const data = useMemo(() => calibration(pairs.filter((p) => !p.preference)), [pairs]);
  const probes = pairs.filter((p) => p.contextProbe);
  const results = useMemo(
    () =>
      prior
        ? contrast({ input, pairs }, { input: prior, pairs: buildUpgradePairs(prior) })
        : input.changeKind === "quantization"
          ? contrast({ input, pairs })
          : [],
    [input, pairs, prior],
  );
  if (!pairs.some((p) => !p.preference) || (!link && !results.length && !probes.length && !data.length))
    return null;
  async function load() {
    if (!link) return;
    setState("loading");
    try {
      const r = await fetch("/api/benchmarks/upgrade?id=" + encodeURIComponent(link.id), {
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) throw Error();
      const d: UpgradeDetail = await r.json();
      if (
        !d.evaluation ||
        !session ||
        d.session.id !== link.id ||
        !d.session.plan.manifestDigest ||
        d.session.jobs.evaluation?.status !== "completed" ||
        d.session.jobs.evaluation.runId !== link.runId ||
        d.evaluation.runId !== link.runId ||
        !sameUpgradeScope(session.plan.input.pack.scope, d.session.plan.input.pack.scope)
      )
        throw Error();
      const old = reportInput(d.session, d.evaluation);
      buildUpgradePairs(old);
      setPrior(old);
      setState("ready");
    } catch {
      setState("failed");
    }
  }
  return (
    <details className="space-y-3 rounded-lg border border-slate-700 p-3 text-sm">
      <summary className="cursor-pointer font-semibold">
        {t("核对运行条件与耗时", "Check conditions and timing", "核對執行條件與耗時", "실행 조건과 시간 확인", "実行条件と時間を確認")}
      </summary>
      {link && (
        <button
          type="button"
          className={button}
          disabled={state === "loading"}
          onClick={() => (prior ? setPrior(undefined) : void load())}
        >
          {prior
            ? t("返回本次对照", "Back to this run", "返回本次對照", "이번 비교로 돌아가기", "今回の比較に戻る")
            : t("与原报告逐模型对照窗口", "Compare context with the original run", "與原報告逐模型對照窗口", "원래 보고서와 모델별 문맥 비교", "元のレポートとモデル別にコンテキストを比較")}
        </button>
      )}
      {state === "failed" && (
        <p role="alert">
          {t("未能核实原运行与题包，请重新打开原报告。", "Could not verify the original run and worksheet. Reopen the report.", "未能覈實原執行與題包，請重新打開原報告。", "최초 실행과 문제 묶음을 확인할 수 없습니다. 원래 보고서를 다시 여세요.", "元の実行と問題セットを確認できません。元のレポートを開き直してください。")}
        </p>
      )}
      {!!results.length && (
        <p>
          {prior
            ? t("只变窗口 · 同模型跨次观察", "Context only · same model across runs", "只變窗口 · 同模型跨次觀察", "문맥 길이만 변경 · 동일 모델의 실행 간 비교", "コンテキストだけ変更 · 同一モデルの実行間比較")
            : t("只变量化 · 同一基座", "Precision only · same base", "只變量化 · 同一基座", "양자화만 변경 · 같은 기반 모델", "量子化だけ変更 · 同じベースモデル")}{" "}
          ·{" "}
          {t("仅列可核实的同题配对。等待和峰值只统计加载状态相同、未重试的请求。", "Verified pairs only. Timing and peak memory require matching load states and no retries.", "僅列可覈實的同題配對。等待和峰值只統計載入狀態相同、未重試的請求。", "같은 문제로 확인된 쌍만 표시합니다. 대기 시간과 최대 사용량은 로드 상태가 같고 재시도하지 않은 요청만 집계합니다.", "同じ問題と確認できたペアのみ表示します。待ち時間とピークは読み込み状態が同じで再試行のないリクエストに限ります。")}
        </p>
      )}
      {results.map((r) => (
        <div key={r.side} className="space-y-1">
          <strong>
            {prior
              ? r.side === "baseline"
                ? t("当前", "Baseline", "當前", "현재", "現行")
                : t("候选", "Candidate", "候選", "후보", "候補")
              : t("当前与候选", "Baseline vs candidate", "當前與候選", "현재와 후보", "現行と候補")}{" "}
            · {r.verified}/{r.total}
          </strong>
          {!!r.verified && (
            <p>
              {r.from} → {r.to} · {t("严格通过", "Strict passes", "嚴格通過", "엄격 통과", "厳密合格")} {r.was} → {r.win} ·{" "}
              {t("等待中位差", "Median wait delta", "等待中位差", "대기 시간 차이의 중앙값", "待ち時間差の中央値")} {signed(r.ms, "ms")} (n={r.timed}) ·{" "}
              {t("峰值中位差", "Median peak delta", "峰值中位差", "최대 사용량 차이의 중앙값", "ピーク差の中央値")} {signed(r.memory, "MiB", 1048576)} (n={r.memoryPairs})
            </p>
          )}
          {!!r.gaps.length && (
            <p>
              {t("未对齐或缺失", "Different or missing", "未對齊或缺失", "불일치 또는 누락", "不一致または不足")} · {r.gaps.map((g) => reasons[g][reportIndex(locale, en)]).join(" · ")}
            </p>
          )}
          {r.first && (
            <button type="button" className={button} onClick={() => inspect(r.first!)}>
              {r.loss ? t("查看首条退步", "First regression", "檢視首條退步", "첫 성능 저하 보기", "最初の悪化を表示") : t("查看首条改善", "First improvement", "檢視首條改善", "첫 개선 보기", "最初の改善を表示")}
            </button>
          )}
        </div>
      ))}
      {!!probes.length && (
        <section>
          <h4 className="font-semibold">{t("引文位置与送达", "Quote location and delivery", "引文位置與送達", "인용 위치와 전달", "引用位置と到達")}</h4>
          <p>
            {t("同源变体只计一份来源。逐题列出实际 token 数，等字数不保证等 token。", "Variants share a source. Equal character counts can yield different token counts.", "同源變體只計一份來源。逐題列出實際 token 數，等字數不保證等 token。", "같은 자료의 변형은 하나의 출처로 셉니다. 문제별로 실제 토큰 수를 표시합니다. 글자 수가 같아도 토큰 수는 다를 수 있습니다.", "同じ資料の派生版は1つの出典とします。問題別に実際のトークン数を表示します。文字数が同じでもトークン数は異なります。")}
          </p>
          {probes.map((p) => (
            <button
              key={p.id}
              type="button"
              className="block py-1 text-left text-cyan-200"
              onClick={() => inspect(p.id)}
            >
              {({
                开头: t("开头", "Start", "開頭", "처음", "冒頭"),
                中段: t("中段", "Middle", "中段", "중간", "中間"),
                末尾: t("末尾", "End", "結尾", "끝", "末尾"),
                无答案: t("无答案", "Absent", "無答案", "답변 없음", "回答なし"),
              } as Record<string, string>)[p.stratum] ?? p.stratum}{" "}
              · #{p.round}
              {sides.map((s, i) => {
                const a = p[s],
                  window = input.frozen?.identities[i].requestedContextWindow;
                const observed = citationOutcome(
                  a,
                  window,
                  p.jsonRule?.fields.find((f) => f.key === "answer")?.type === "null",
                );
                const verified = i ? p.candidateVerified : p.baselineVerified;
                const status = verified || observed === "input-limit" || observed === "output-limit" ? observed : "unknown";
                return (
                  <span key={s}>
                    {" "}
                    · {i ? t("候选", "Candidate", "候選", "후보", "候補") : t("当前", "Baseline", "當前", "현재", "現行")} {a?.runtimeEvidence?.inputTokens ?? "—"}{" "}
                    {outcomes[status][reportIndex(locale, en)]}
                  </span>
                );
              })}
            </button>
          ))}
        </section>
      )}
      {!!data.length && (
        <section>
          <h4 className="font-semibold">{t("按来源校验等待时间", "Check wait estimates by source", "按來源驗證等待時間", "출처별 대기 시간 확인", "出典別に待ち時間を確認")}</h4>
          <p>
            {t("每份来源取一次中位数。至少三份独立来源且加载状态已知时，逐份留出核对平均绝对误差。", "Each source contributes one median. Leave-one-source-out error requires three sources and a known load state.", "每份來源取一次中位數。至少三份獨立來源且載入狀態已知時，逐份留出核對平均絕對誤差。", "출처마다 중앙값 하나를 사용합니다. 독립 출처가 3개 이상이고 로드 상태가 확인되면 한 번에 한 출처를 제외하며 평균 절대 오차를 검증합니다.", "出典ごとに中央値を1つ使います。独立した出典が3つ以上で読み込み状態が既知なら、1つずつ除外して平均絶対誤差を検証します。")}
          </p>
          {data.map((r, i) => (
            <p key={i}>
              {r.side === "baseline" ? t("当前", "Baseline", "當前", "현재", "現行") : t("候选", "Candidate", "候選", "후보", "候補")} · {r.language} · {r.size}{" "}
              tokens ·{" "}
              {r.state === "cold"
                ? t("需加载", "Cold", "需載入", "로드 필요", "読み込みが必要")
                : r.state === "resident"
                  ? t("已驻留", "Resident", "已駐留", "이미 로드됨", "読み込み済み")
                  : t("状态未知", "Unknown", "狀態未知", "상태 미상", "状態不明")}{" "}
              · {r.count} {t("来源", "sources", "來源", "출처", "出典")} / {r.n} {t("次", "calls", "次", "회", "回")} · {t("实测中位数", "Measured median", "實測中位數", "측정 중앙값", "実測中央値")}{" "}
              {Math.round(r.actual!)} ms ·{" "}
              {r.mae === null
                ? t("暂不估时", "No estimate", "暫不估時", "추정 불가", "推定なし")
                : t("预计每次", "Per call", "預計每次", "회당 예상", "1回の見込み") +
                  " " +
                  Math.round(r.estimate!) +
                  " ms · MAE " +
                  Math.round(r.mae) +
                  " ms"}
            </p>
          ))}
        </section>
      )}
    </details>
  );
}
