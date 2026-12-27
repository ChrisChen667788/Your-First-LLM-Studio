"use client";

import { useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { normalizeContextWindow } from "@/lib/agent/metrics";
import { BENCHMARK_DEFAULT_SYSTEM_PROMPT } from "./contracts";
import type { UpgradePlan } from "./upgrade-planner";
import type { UpgradeSettings } from "./upgrade-session";
import {
  checkContext,
  contextSummary,
  countSheet,
  emptyContext,
  selectChecks,
  sizePlan,
  taskFootprint,
  type ContextAudit,
  type ContextDraft,
  type ContextFilter,
  type ContextIssue,
  type ContextOrder,
  type Sizing,
} from "./context-plan";
import styles from "./ContextCheck.module.css";

export function useContextPlanning(plan: UpgradePlan | null, settings: UpgradeSettings) {
  const [protect, setProtect] = useState(false);
  const [entry, setEntry] = useState<{ plan: UpgradePlan; thinking: string; draft: ContextDraft }>();
  const current = entry && entry.plan === plan && entry.thinking === settings.thinkingMode ? entry.draft : null;
  const draft = useMemo(() => current ?? emptyContext(), [current]);
  const tasks = useMemo(() => (plan ? taskFootprint(plan) : []), [plan]);
  const result = useMemo(() => checkContext(tasks, plan?.rounds ?? 0, settings, draft), [tasks, plan, settings, draft]);
  const ready = !("issue" in result) && result.ready;
  function update(change: Partial<ContextDraft>) {
    if (plan) setEntry({ plan, thinking: settings.thinkingMode, draft: { ...draft, ...change } });
  }
  return {
    protect,
    setProtect,
    ready,
    draft,
    update,
    result,
    stale: !!entry && !current,
    blocked: !!plan && protect && !ready,
  };
}

type UI = ReturnType<typeof useInterfaceText>;
function issueLabel(t: UI, problem: ContextIssue) {
  const labels = {
    length: t(
      "表格过长，请只填选中题目的计数。",
      "Use counts for selected tasks only.",
      "表格過長，請只填所選題目的計數。",
      "선택한 문제의 수치만 입력하세요.",
      "選択した課題の数だけ入力してください。",
    ),
    columns: t(
      "每行需要三列。",
      "Use three columns per row.",
      "每列需有三欄。",
      "한 줄에 세 열을 입력하세요.",
      "各行に3列入力してください。",
    ),
    position: t(
      "题序超出范围。",
      "Position out of range.",
      "題序超出範圍。",
      "문제 순번이 범위를 벗어납니다.",
      "課題の番号が範囲外です。",
    ),
    duplicate: t("题序重复。", "Repeated position.", "題序重複。", "중복된 순번입니다.", "課題の番号が重複しています。"),
    tokens: t(
      "输入 1–10000000 或 ?",
      "Enter 1–10000000 or ?",
      "輸入 1–10000000 或 ?",
      "1–10000000 또는 ? 입력",
      "1–10000000 または ? を入力",
    ),
    window: t(
      "窗口填 1–10000000 或留空。",
      "Use a window of 1–10000000 or leave blank.",
      "視窗填 1–10000000 或留空。",
      "창은 1–10000000 또는 빈칸으로 두세요.",
      "ウィンドウは1–10000000または空欄です。",
    ),
    extra: t(
      "额外预留填 0–10000000 的整数。",
      "Use a whole number from 0 to 10000000 for reserves.",
      "額外預留填 0–10000000 的整數。",
      "여유분은 0–10000000 사이의 정수입니다.",
      "追加分は0–10000000の整数で入力してください。",
    ),
    budget: t(
      "总额度需为正整数或留空。",
      "Enter a positive whole budget or leave blank.",
      "總額度需為正整數或留空。",
      "총 한도는 양의 정수 또는 빈칸입니다.",
      "合計上限は正の整数または空欄です。",
    ),
    settings: t(
      "检查第 3 步。窗口 512–131072，输出 32–16384 且小于窗口。",
      "Check step 3. Window 512–131072, output 32–16384 and below the window.",
      "檢查第 3 步。視窗 512–131072，輸出 32–16384 且小於視窗。",
      "3단계 확인. 창은 512–131072, 출력은 32–16384이며 창보다 작아야 합니다.",
      "手順3を確認。ウィンドウは512–131072、出力は32–16384かつウィンドウ未満です。",
    ),
  };
  return [
    problem.line && t("行", "Line", "列", "줄", "行"),
    problem.line,
    problem.side === undefined ? "" : ["A", "B"][problem.side],
    labels[problem.issue],
  ]
    .filter(Boolean)
    .join(" ");
}

function download(payload: string, filename: string, mime: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([payload], { type: mime }));
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function Review({ audit }: { audit: ContextAudit }) {
  const t = useInterfaceText();
  const [filter, setFilter] = useState<ContextFilter>("all");
  const [sort, setSort] = useState<ContextOrder>("plan");
  const [page, setPage] = useState(0);
  const filters = {
    all: t("全部", "All", "全部", "전체", "すべて"),
    unresolved: t("需处理", "Needs review", "需處理", "검토 필요", "要確認"),
    over: t("超额", "Over limit", "超額", "한도 초과", "超過"),
    unknown: t("信息不全", "Incomplete", "資訊不全", "정보 부족", "情報不足"),
    asymmetric: t("两边状态不同", "Different outcomes", "兩邊狀態不同", "결과가 다름", "判定に差あり"),
    critical: t("必过题", "Required", "必過題", "필수", "必須"),
    retest: t("旧错", "Retests", "舊錯", "재평가", "再テスト"),
    holdout: t("留出题", "Holdout", "保留題", "검증용", "検証用"),
  };
  const order = {
    plan: t("执行顺序", "Run order", "執行順序", "실행 순서", "実行順"),
    slack: t("最缺空间", "Least room", "最缺空間", "최소 여유", "余裕の少ない順"),
    cost: t("最大用量", "Largest total", "最大用量", "총 사용량 순", "合計の大きい順"),
    bytes: t("最长原文", "Largest input (bytes)", "最長原文", "원문 바이트 순", "原文のバイト順"),
  };
  const statuses = { ...filters, fit: t("可容纳", "Fits", "可容納", "한도 이내", "収まる") };
  const list = selectChecks(audit.checks, filter, sort);
  const last = Math.max(0, Math.ceil(list.length / 5) - 1);
  const current = Math.min(page, last);
  return (
    <details>
      <summary>
        {t("逐题核对", "Inspect tasks", "逐題核對", "문제별 확인", "課題別に確認")} · {list.length}/{audit.checks.length}
      </summary>
      <div className={styles.grid}>
        <label>
          {t("筛选", "Filter", "篩選", "필터", "絞り込み")}
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value as ContextFilter);
              setPage(0);
            }}
          >
            {Object.entries(filters).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("排序", "Sort", "排序", "정렬", "並べ替え")}
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as ContextOrder);
              setPage(0);
            }}
          >
            {Object.entries(order).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="analysis-note">
        {t(
          "UTF-8 原文字节仅供排查长度，不能代替分词。? 表示未知。",
          "UTF-8 bytes show text size only. Use tokenizer counts for planning. ? means unknown.",
          "UTF-8 原文字節僅供核對長度，不能取代分詞。? 表示未知。",
          "UTF-8 바이트는 길이 참고용입니다. 토큰 수를 사용하세요. ?는 미확인입니다.",
          "UTF-8 バイトは原文の長さです。計算にはトークン数を使用します。? は不明です。",
        )}
      </p>
      {!list.length && (
        <p role="status">
          {t(
            "没有符合条件的题目。",
            "No matching tasks.",
            "沒有符合條件的題目。",
            "일치하는 문제가 없습니다.",
            "該当する課題がありません。",
          )}
        </p>
      )}
      {list.slice(current * 5, current * 5 + 5).map((row) => (
        <div className={styles.record} key={row.position}>
          <strong>#{row.position}</strong> · {row.bytes} B
          {row.siblings > 0 && (
            <>
              {" "}
              · {t("同材料", "Shared source", "相同材料", "같은 자료", "同じ資料")} × {row.siblings + 1}
            </>
          )}
          {row.critical && " · " + filters.critical}
          {row.holdout && " · " + filters.holdout}
          {row.retest && " · " + filters.retest}
          <div className={styles.grid}>
            {[row.a, row.b].map((side, i) => (
              <div key={i}>
                <b>
                  {i ? "B" : "A"} · {statuses[side.status]}
                </b>
                <p>
                  {t("所需 / 可用", "Needed / available", "所需 / 可用", "필요 / 가능", "必要 / 利用可能")}{" "}
                  {side.required ?? "?"} / {audit.lanes[i].max == null ? "≤ " : ""}
                  {side.ceiling}
                </p>
                <p>
                  {t("余量", "Remaining", "餘量", "잔여", "残り")}{" "}
                  {side.remaining == null ? "?" : (audit.lanes[i].max == null ? "≤ " : "") + side.remaining}
                  {side.serviceShort && (
                    <>
                      {" "}
                      ·{" "}
                      {t(
                        "服务窗口不足",
                        "Service window too small",
                        "服務視窗不足",
                        "서비스 창 부족",
                        "サービス上限不足",
                      )}
                    </>
                  )}
                </p>
              </div>
            ))}
          </div>
        </div>
      ))}
      {last > 0 && (
        <div className={styles.flex}>
          <button type="button" className="analysis-action" disabled={!current} onClick={() => setPage(current - 1)}>
            {t("上一页", "Previous", "上一頁", "이전", "前へ")}
          </button>
          <span aria-live="polite">
            {current + 1} / {last + 1}
          </span>
          <button
            type="button"
            className="analysis-action"
            disabled={current === last}
            onClick={() => setPage(current + 1)}
          >
            {t("下一页", "Next", "下一頁", "다음", "次へ")}
          </button>
        </div>
      )}
    </details>
  );
}

type Props = {
  plan: UpgradePlan;
  planning: ReturnType<typeof useContextPlanning>;
  settings: UpgradeSettings;
  onSettings?: (value: UpgradeSettings) => void;
  allow: (sizing: Sizing) => boolean;
  resize: (sizing: Sizing) => void;
};

function Forecast({
  plan,
  audit,
  settings,
  onSettings,
  allow,
  resize,
}: Omit<Props, "planning"> & { audit: ContextAudit }) {
  const t = useInterfaceText();
  const options = useMemo(() => sizePlan(plan, audit).filter(allow), [plan, audit, allow]);
  const output = audit.outputLimit;
  const safe = audit.minimum;
  const summary = JSON.stringify(contextSummary(audit), null, 2);
  const cost = t("总用量上限", "Maximum total", "總用量上限", "최대 합계", "合計の上限");
  const use = t("应用", "Apply", "套用", "적용", "適用");
  return (
    <>
      <Review audit={audit} />
      <details>
        <summary>
          {t("改用其他窗口", "Try a different window", "改用其他視窗", "다른 창으로 비교", "別のウィンドウを試す")}
        </summary>
        <p>
          {t(
            "容纳全部题目至少需要",
            "Minimum required for every task",
            "容納全部題目至少需要",
            "모든 문제에 필요한 최소 한도",
            "全問に必要な最小値",
          )}{" "}
          <b>{safe ?? "?"}</b>
          {audit.cannotExpand && (
            <>
              {" "}
              ·{" "}
              {t(
                "已超过服务或评测器上限。",
                "Exceeds a service or runner limit.",
                "已超過服務或評測器上限。",
                "서비스 또는 실행 한도를 넘습니다.",
                "サービスまたは実行上限を超えます。",
              )}
            </>
          )}
        </p>
        <p>
          {t(
            "按当前窗口，所有题都能预留的输出上限",
            "Output room shared by all tasks at this window",
            "按目前視窗，所有題都能預留的輸出上限",
            "현재 창에서 공통으로 가능한 출력 상한",
            "現設定で全問に確保できる出力上限",
          )}{" "}
          <b>{output ?? "?"}</b>
        </p>
        {onSettings && output != null && output >= 32 && output < settings.maxTokens && (
          <button
            type="button"
            className="analysis-action"
            onClick={(e) => {
              e.currentTarget.closest("details")?.querySelector("summary")?.focus();
              onSettings({ ...settings, maxTokens: output });
            }}
          >
            {t("降低输出上限", "Reduce output limit", "降低輸出上限", "출력 한도 줄이기", "出力上限を下げる")} · {output}
          </button>
        )}
        <p className="analysis-note">
          {t(
            "调整前先确认内存和服务加载参数。此处只改评测设置。",
            "Check memory and the loaded service first. Applying changes only the plan.",
            "調整前先確認記憶體與服務載入參數。此處只改評測設定。",
            "메모리와 서비스 설정을 확인하세요. 평가 설정만 변경합니다.",
            "メモリとサービス設定を確認してください。変更は評価設定のみです。",
          )}
        </p>
        {audit.curve.map((c) => (
          <div key={c.window} className={styles.record}>
            <div className={styles.flex}>
              <b>{c.window}</b>
              <span>
                {t("可容纳", "Fits", "可容納", "한도 이내", "収まる")} {c.fit}/{plan.selected.length} ·{" "}
                {t("超额", "Over", "超額", "초과", "超過")} {c.over}
              </span>
              {!!c.recovered && (
                <span>
                  {t("新增可容纳", "New fits", "新增可容納", "추가 가능", "新たに収まる")} +{c.recovered}
                </span>
              )}
              {!!c.lost && (
                <span>
                  {t("不再容纳", "No longer fit", "不再容納", "초과로 변경", "新たに超過")} {c.lost}
                </span>
              )}
              {!!c.unsafeRequired && (
                <span>
                  {t("必过题待查", "Required to review", "必過題待查", "필수 확인", "必須要確認")} {c.unsafeRequired}
                </span>
              )}
              {c.window === settings.contextWindow ? (
                <span className="analysis-badge">{t("当前", "Current", "目前", "현재", "現在")}</span>
              ) : (
                onSettings &&
                !c.over &&
                c.fit === plan.selected.length &&
                audit.lanes.every((l) => l.max != null && l.max >= c.window) && (
                  <button
                    type="button"
                    className="analysis-action"
                    onClick={(e) => {
                      e.currentTarget.closest("details")?.querySelector("summary")?.focus();
                      onSettings({ ...settings, contextWindow: c.window });
                    }}
                  >
                    {use} {c.window}
                  </button>
                )
              )}
            </div>
          </div>
        ))}
      </details>
      <details>
        <summary>
          {cost} · {audit.all.max ?? "?"}
        </summary>
        <p>
          {t(
            "仅计正式调用，按每题用满输出估算。余量、试跑和重试另计。",
            "Planned calls at full output only. Excludes margin, pilots and retries.",
            "僅計正式呼叫，按每題用滿輸出估算。餘量、試跑與重試另計。",
            "최대 출력 기준입니다. 여유분, 예비 실행, 재시도 제외.",
            "出力上限での本実行のみ。余裕分、試行、再試行は除外。",
          )}
        </p>
        {[
          t("输入 A", "Input A", "輸入 A", "입력 A", "入力 A"),
          t("输入 B", "Input B", "輸入 B", "입력 B", "入力 B"),
        ].map((name, i) => {
          const lane = audit.all.lanes[i];
          return (
            <p key={i}>
              {name} · {lane.missing ? "≥ " : ""}
              {lane.known} {lane.missing ? t("待填", "Missing", "待填", "미입력", "未入力") + " " + lane.missing : ""}
            </p>
          );
        })}
        <p>
          {t("输出合计上限", "Combined output cap", "輸出合計上限", "출력 상한 합계", "合計出力上限")}{" "}
          {audit.all.outputCap}
        </p>
        <p>
          {t("单轮", "Per round", "單輪", "회당", "1回分")} {audit.one.max ?? "?"} ·{" "}
          {t("必过题", "Required", "必過題", "필수", "必須")} {audit.required.max ?? "?"} ·{" "}
          {t("其中旧错", "Retests included", "其中舊錯", "이전 오답 포함", "うち再テスト")} {audit.retest.max ?? "?"}
        </p>
        {audit.budget != null && (
          <p>
            {t(
              "额度最多支持的整轮数（最多 10 轮）",
              "Full rounds within budget (up to 10)",
              "額度最多支援的完整輪數（最多 10 輪）",
              "예산 내 전체 반복 수 (최대 10회)",
              "予算内で可能な回数（最大10回）",
            )}{" "}
            {audit.roundsAffordable ?? "?"}
          </p>
        )}
      </details>
      {!!options.length && (
        <div className={styles.recommend}>
          <b>
            {t(
              "保留原顺序，缩小本次评测",
              "Reduce this run in the same order",
              "保留原順序，縮小本次評測",
              "순서를 유지하고 평가 축소",
              "順序を変えずに評価を縮小",
            )}
          </b>
          <p>
            {t(
              "只改调用上限和轮次。应用后请重新核对分词数。",
              "Changes the call cap and rounds only. Recheck counts after applying.",
              "只改呼叫上限與輪次。套用後請重新核對分詞數。",
              "호출 한도와 반복만 변경합니다. 적용 후 수치를 다시 확인하세요.",
              "呼び出し上限と回数のみ変更します。適用後に再確認してください。",
            )}
          </p>
          {options.map((option) => (
            <div key={option.calls + "-" + option.tasks} className={styles.flex}>
              <span>
                {option.tasks} × 2 × {option.rounds} = {option.calls} · {option.cost} tokens
              </span>
              <span>
                {t("移除材料组", "Source groups omitted", "移除材料群組", "제외 자료 그룹", "除外する資料グループ")}{" "}
                {option.removedGroups}
              </span>
              <button type="button" className="analysis-action" onClick={() => resize(option)}>
                {use} {option.tasks} × 2 × {option.rounds}
              </button>
            </div>
          ))}
        </div>
      )}
      <details>
        <summary>
          {t(
            "分享前查看摘要",
            "Preview a summary to share",
            "分享前查看摘要",
            "공유용 요약 미리보기",
            "共有用の概要を確認",
          )}
        </summary>
        <p>
          {t(
            "仅含数量和规划上限，不含原文、模型名和地址。",
            "Counts and planning limits only. Omits prompts, model names and addresses.",
            "僅含數量與規劃上限，不含原文、模型名稱與地址。",
            "수치와 계획 한도만 포함하며 원문, 모델명, 주소는 제외합니다.",
            "件数と見積もりのみ。原文、モデル名、アドレスは含みません。",
          )}
        </p>
        <pre>{summary}</pre>
        <button
          className="analysis-action"
          type="button"
          onClick={() => download(summary, "context-plan.json", "application/json")}
        >
          {t("下载摘要", "Download summary", "下載摘要", "요약 다운로드", "概要をダウンロード")}
        </button>
      </details>
    </>
  );
}

export function ContextCheck(props: Props) {
  const { planning, settings, plan } = props;
  const { draft, result, update, protect, setProtect, blocked, ready, stale } = planning;
  const t = useInterfaceText();
  const audit = "issue" in result ? null : result;
  const summary = audit && contextSummary(audit);
  const [open, setOpen] = useState(false);
  const sheet = useRef<HTMLTextAreaElement>(null);
  const review = t("待核对", "To verify", "待核對", "확인 필요", "要確認");
  const title = t("上下文检查", "Context check", "上下文檢查", "컨텍스트 확인", "コンテキストの確認");
  const over = t("超额", "Over limit", "超額", "한도 초과", "超過");
  const label = blocked
    ? t("已暂停保存", "Saving paused", "已暫停儲存", "저장 보류", "保存保留")
    : ready
      ? t("预算内", "Within budget", "預算內", "예산 이내", "予算内")
      : summary?.exceeds || audit?.tooExpensive
        ? over
        : review;
  const displayedRequest =
    Number.isSafeInteger(settings.contextWindow) && settings.contextWindow >= 512 && settings.contextWindow <= 131072
      ? normalizeContextWindow(settings.contextWindow)
      : "?";
  const bad = "issue" in result;
  const error: ContextIssue | null = bad ? result : null;
  const spreadsheetError = !!error && (error.line != null || error.issue === "length");
  function field(key: "limits" | "template" | "margin" | "budget", name: string, i?: number) {
    const value = key === "limits" || key === "template" ? draft[key][i!] : draft[key];
    const invalid =
      !!error &&
      error.side === i &&
      (key === "limits"
        ? error.issue === "window"
        : key === "budget"
          ? error.issue === "budget"
          : error.issue === "extra");
    return (
      <label>
        {name}
        <input
          inputMode="numeric"
          value={value}
          data-context={key}
          autoComplete="off"
          aria-invalid={invalid}
          aria-describedby={invalid ? "context-error" : undefined}
          onChange={(e) => {
            const next = e.target.value;
            if (key === "limits" || key === "template") {
              const pair: [string, string] = [...draft[key]];
              pair[i!] = next;
              update({ [key]: pair });
            } else update({ [key]: next });
          }}
        />
      </label>
    );
  }
  return (
    <details
      id="context-check"
      className={"analysis-pane " + styles.panel}
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <strong>{title}</strong> · {displayedRequest} − {settings.maxTokens} tokens{" "}
        <span className="analysis-badge" data-tone={blocked ? "bad" : ready ? "good" : undefined}>
          {label}
        </span>
      </summary>
      {open && (
        <div className={styles.stack}>
          <p className="analysis-note">
            {t(
              "只在本页试算。使用加载后的窗口和各自分词器计数，留空表示未核实。不能保证实际送达。",
              "Page-only estimate. Use loaded windows and each model’s tokenizer. Blank means unverified. Delivery is not guaranteed.",
              "僅在本頁試算。使用載入後的視窗與各自的分詞計數，留空表示未核實。不能保證實際送達。",
              "현재 페이지에서만 계산합니다. 로드한 창과 모델별 토큰 수를 입력하세요. 빈칸은 미확인입니다. 실제 전달 여부는 별도 확인하세요.",
              "このページ内の試算です。読み込み後の上限と各モデルのトークン数を入力してください。空欄は未確認です。実際の送信は別途確認してください。",
            )}
          </p>
          {audit && audit.request !== settings.contextWindow && (
            <p role="status">
              {t(
                "评测器调整窗口",
                "Runner adjusts the window",
                "評測器調整視窗",
                "평가기가 창 조정",
                "実行時にウィンドウを調整",
              )}{" "}
              · {settings.contextWindow} → {audit.request}
            </p>
          )}
          {stale && (
            <p role="status">
              {t(
                "方案已变，旧计数已停用。",
                "Plan changed. Previous counts are inactive.",
                "方案已變，舊計數已停用。",
                "계획 변경으로 이전 수치를 사용하지 않습니다.",
                "計画変更のため以前の値は無効です。",
              )}
            </p>
          )}
          <div className={styles.grid}>
            {[
              t("A 当前配置", "A · Baseline", "A 目前設定", "A 기준", "A 基準"),
              t("B 候选配置", "B · Candidate", "B 候選設定", "B 후보", "B 候補"),
            ].map((lane, i) => (
              <div key={i} role="group" aria-label={lane} className={styles.lane}>
                <strong>{lane}</strong>
                {field(
                  "limits",
                  t("服务窗口上限", "Loaded window", "服務視窗上限", "서비스 창 한도", "サービス上限"),
                  i,
                )}
                {field(
                  "template",
                  t(
                    "未计入的系统和模板开销",
                    "System and template tokens not counted",
                    "未計入的系統與範本用量",
                    "미포함 시스템 및 템플릿 토큰",
                    "未計上のシステム・テンプレート分",
                  ),
                  i,
                )}
              </div>
            ))}
          </div>
          <div className={styles.grid}>
            {field(
              "margin",
              t("每题额外余量", "Extra room per task", "每題額外餘量", "문제별 여유분", "課題ごとの余裕"),
            )}
            {field(
              "budget",
              t(
                "两边总额度（可选）",
                "Total token cap (optional)",
                "雙方總額度（選填）",
                "양쪽 총 한도(선택)",
                "合計トークン上限（任意）",
              ),
            )}
          </div>
          <div>
            <label>
              {t(
                "执行序号、A 输入、B 输入",
                "Position, A input, B input",
                "執行序號、A 輸入、B 輸入",
                "실행 순번, A 입력, B 입력",
                "実行順、A 入力、B 入力",
              )}
              <textarea
                ref={sheet}
                spellCheck={false}
                data-context="counts"
                value={draft.counts}
                rows={Math.max(5, Math.min(10, plan.selected.length))}
                placeholder={"1\t100\t120\n2\t?\t99"}
                autoComplete="off"
                aria-invalid={spreadsheetError}
                aria-describedby={spreadsheetError ? "context-help context-error" : "context-help"}
                onChange={(e) => update({ counts: e.target.value })}
              />
            </label>
            <p className="analysis-note" id="context-help" style={{ marginTop: 6 }}>
              {t(
                "用空格、逗号或制表符分列，未知填 ?。计数已含系统消息和聊天模板时，附加开销填 0。",
                "Separate with spaces, commas or tabs. Use ? for unknown. Enter 0 overhead for fully templated inputs including the system message.",
                "用空格、逗號或定位字元分欄，未知填 ?。計數已含系統訊息與聊天範本時，附加用量填 0。",
                "공백, 쉼표, 탭으로 구분하세요. 모르면 ?를 쓰세요. 시스템과 템플릿을 포함했다면 추가분은 0입니다.",
                "空白、コンマ、タブで区切り、不明は ? にします。システムとテンプレートを含む場合、追加分は0です。",
              )}
            </p>
            <p className="analysis-note">
              {t("系统消息", "System message", "系統訊息", "시스템 메시지", "システムメッセージ")} ·{" "}
              <bdi>{BENCHMARK_DEFAULT_SYSTEM_PROMPT}</bdi>
            </p>
          </div>
          <div className={styles.flex}>
            <button
              type="button"
              className="analysis-action"
              disabled={!audit || audit.checks.every((c) => c.a.input != null && c.b.input != null)}
              onClick={() => {
                if (audit) update({ counts: countSheet(audit.values) });
                sheet.current?.focus();
              }}
            >
              {t("填入全部题序", "Insert positions", "填入全部題序", "순번 채우기", "番号を挿入")}
            </button>
            <button
              type="button"
              className="analysis-action"
              disabled={!audit}
              onClick={() => {
                if (audit) download(countSheet(audit.values), "context-counts.tsv", "text/tab-separated-values");
              }}
            >
              {t("保存计数表", "Save count sheet", "儲存計數表", "수치표 저장", "カウント表を保存")}
            </button>
            <button
              type="button"
              className="analysis-action"
              disabled={!draft.counts}
              onClick={() => {
                update({ counts: "" });
                sheet.current?.focus();
              }}
            >
              {t("清空计数", "Clear counts", "清空計數", "수치 지우기", "カウントを消去")}
            </button>
          </div>
          {error && (
            <p id="context-error" role="alert">
              {issueLabel(t, error)}
            </p>
          )}
          <div className={styles.record}>
            <label className={styles.guard}>
              <input
                type="checkbox"
                data-context="protect"
                checked={protect}
                onChange={(e) => setProtect(e.target.checked)}
              />
              {t(
                "双方都在预算内才允许保存方案",
                "Require both sides within budget before saving",
                "雙方都在預算內才允許儲存方案",
                "양쪽 모두 예산 이내인 경우만 저장",
                "両方が予算内の場合のみ保存",
              )}
            </label>
            <p role="status">
              {label}
              {summary && (
                <>
                  {" "}
                  · {t("可容纳", "Fits", "可容納", "한도 이내", "収まる")} {summary.fits}/{summary.tasks} · {over}{" "}
                  {summary.exceeds} · {review} {summary.unknown}
                </>
              )}
            </p>
            {audit && (!audit.caps || !audit.complete) && (
              <p className="analysis-note">
                {!audit.caps &&
                  t(
                    "请填写双方服务窗口。",
                    "Fill both loaded windows. ",
                    "請填寫雙方服務視窗。",
                    "양쪽 창 크기를 입력하세요. ",
                    "両方のサービス上限を入力してください。",
                  )}
                {!audit.complete &&
                  t(
                    "补全每道题的两组计数。",
                    "Complete both counts for every task.",
                    "補齊每道題的兩組計數。",
                    "문제별 양쪽 수치를 입력하세요.",
                    "各課題の両方の数値を入力してください。",
                  )}
              </p>
            )}
            {audit?.mismatch && (
              <p>
                {t(
                  "请求窗口与评测器或服务上限不一致，展开窗口试算后调整。",
                  "Requested window differs from the runner or service limit. Try another window below.",
                  "要求視窗與評測器或服務上限不一致，展開視窗試算後調整。",
                  "요청한 창과 실행 또는 서비스 한도가 다릅니다. 아래에서 다른 창을 확인하세요.",
                  "要求値と実行またはサービス上限が異なります。別のウィンドウで試してください。",
                )}
              </p>
            )}
            {audit?.tooExpensive && (
              <p>
                {t(
                  "总用量上限超过额度",
                  "Total estimate exceeds cap",
                  "總用量上限超過額度",
                  "총 예상량이 한도 초과",
                  "合計見積もりが上限超過",
                )}{" "}
                · {audit.all.counted} &gt; {audit.budget}
              </p>
            )}
            <a href="#upgrade-review">
              {t(
                "核对窗口与输出设置",
                "Review window and output settings",
                "核對視窗與輸出設定",
                "창과 출력 설정 확인",
                "ウィンドウと出力設定を確認",
              )}
            </a>
          </div>
          {audit && <Forecast {...props} audit={audit} />}
        </div>
      )}
    </details>
  );
}
