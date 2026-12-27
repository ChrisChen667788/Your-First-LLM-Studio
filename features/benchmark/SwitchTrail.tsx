"use client";
import React, { useState, useRef, useEffect, useMemo } from "react";
import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { UpgradeSession } from "./upgrade-session";
import {
  replayFloor,
  patterns,
  scopes,
  priorities,
  traceRows,
  filterRows,
  shortlist,
  trailSummary,
  validTrail,
  type Scope,
  type Pattern,
  type Trail,
} from "./switch-trail";
import { trailCopy } from "./trail-copy";
import css from "./SwitchTrail.module.css";
import pane from "./DeviceInsight.module.css";

type Props = { locale: AppLocale; session: UpgradeSession; logId: string };
export function SwitchTrail({ locale, session, logId }: Props) {
  const t = interfaceText(locale);
  const [data, setData] = useState<Trail | null>(null);
  const [depth, setDepth] = useState(4);
  const [status, setStatus] = useState<"idle" | "busy" | "error" | "cancelled">("idle");
  const control = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      control.current?.abort();
      control.current = null;
    },
    [],
  );
  function cancel() {
    control.current?.abort();
    control.current = null;
    setStatus("cancelled");
  }
  async function load() {
    control.current?.abort();
    const key = new AbortController();
    control.current = key;
    const timeout = setTimeout(() => key.abort(), 12000);
    setData(null);
    setStatus("busy");
    try {
      const req = await fetch(
        "/api/benchmarks/upgrade?" + new URLSearchParams({ view: "trail", id: session.id, depth: String(depth) }),
        { cache: "no-store", signal: key.signal },
      );
      if (!req.ok) throw Error();
      const result: Trail = await req.json();
      if (key.signal.aborted || !validTrail(result, session, logId, depth)) throw Error();
      if (control.current === key) {
        setData(result);
        setStatus("idle");
      }
    } catch {
      if (control.current === key) setStatus("error");
    } finally {
      clearTimeout(timeout);
      if (control.current === key) control.current = null;
    }
  }
  if (
    !session.plan.input.reuseOf ||
    !session.plan.manifestDigest ||
    session.jobs.evaluation?.status !== "completed" ||
    session.plan.input.supplementOf
  )
    return null;
  return (
    <details
      className={`analysis-pane ${pane.pane} ${css.trail}`}
      data-switch-trail=""
      onToggle={(e) => {
        if (!e.currentTarget.open) {
          if (control.current) cancel();
          setData(null);
          setStatus("idle");
        }
      }}
    >
      <summary>
        {t(
          "连续换模后，哪些问题又出现了？",
          "Which errors came back across model changes?",
          "連續換模型後，哪些問題又出現了？",
          "모델 교체 후 어떤 오류가 재발했나요?",
          "モデルを替えて再発した問題は？",
        )}
      </summary>
      <p>
        {t(
          "只看本次题单中可核对的原题。按沿用顺序读取本机记录，不调用模型。",
          "Trace this worksheet back through saved runs on this device. No model calls.",
          "只看本次題單中可核對的原題。按沿用順序讀取本機紀錄，不呼叫模型。",
          "현재 문제지의 기기 내 기록을 추적합니다. 모델을 호출하지 않습니다.",
          "今回の問題集の履歴を端末内でたどります。モデルは呼び出しません。",
        )}
      </p>
      <div className={pane.flex}>
        <label>
          {t("最多读取", "Run limit", "最多讀取", "실행 수 제한", "読込上限")}{" "}
          <select
            className="analysis-action"
            disabled={status === "busy"}
            value={depth}
            onChange={(e) => {
              setDepth(Number(e.target.value));
              setData(null);
              setStatus("idle");
            }}
          >
            {[2, 3, 4, 5, 6, 7, 8].map((i) => (
              <option key={i}>{i}</option>
            ))}
          </select>
        </label>
        {status === "busy" ? (
          <button type="button" className="analysis-action" onClick={cancel}>
            {t("取消读取", "Cancel", "取消讀取", "취소", "キャンセル")}
          </button>
        ) : (
          <button type="button" data-read-trail="" className="analysis-action" onClick={load}>
            {data
              ? t("重新读取", "Reload", "重新讀取", "다시 읽기", "再読込")
              : t("读取历史", "Read history", "讀取歷史", "기록 읽기", "履歴を読む")}
          </button>
        )}
        {data && (
          <button type="button" className="analysis-action" onClick={() => setData(null)}>
            {t("清除视图", "Clear view", "清除檢視", "보기 지우기", "表示を消去")}
          </button>
        )}
      </div>
      <p role="status">
        {status === "error"
          ? t(
              "读取超时或记录已变化。请刷新报告后重试。",
              "Timed out or records changed. Refresh the report and try again.",
              "讀取逾時或紀錄已變更。請重新整理報告再試。",
              "시간 초과 또는 기록 변경. 보고서를 새로 고치세요.",
              "時間切れか記録が変更されました。レポートを再読込してください。",
            )
          : status === "cancelled"
            ? t("已取消", "Cancelled", "已取消", "취소됨", "キャンセル済み")
            : null}
      </p>
      {data && <TrailView locale={locale} session={session} data={data} />}
    </details>
  );
}

function integer(value: string, max: number) {
  return /^[1-9]\d*$/.test(value) && Number(value) <= max ? Number(value) : null;
}
function download(content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "switch-trail.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function TrailView({ locale, session, data }: { locale: AppLocale; session: UpgradeSession; data: Trail }) {
  const t = interfaceText(locale);
  const words = trailCopy(locale);
  const [scope, setScope] = useState<Scope>("all");
  const [pattern, setPattern] = useState<Pattern | "all">("all");
  const [sort, setSort] = useState<(typeof priorities)[number]>("required");
  const [start, setStart] = useState(0);
  const [time, setTime] = useState("");
  const [shown, setShown] = useState(6);
  const [showTask, setShowTask] = useState(false);
  const [calls, setCalls] = useState(String(session.plan.totalCalls));
  const [rounds, setRounds] = useState(session.plan.rounds);
  const timeLimit = integer(time, 86400000);
  const invalid = time !== "" && timeLimit === null;
  const rows = useMemo(
    () => traceRows(data, session.plan.selected, start, timeLimit),
    [data, session, start, timeLimit],
  );
  const filtered = filterRows(rows, scope, pattern, sort);
  const total = trailSummary(rows, data.columns.length - start, timeLimit);
  const budget = integer(calls, 5120);
  const list = budget ? shortlist(filtered, budget, rounds) : null;
  const floor = list ? replayFloor(session.plan.selected, list.picked, rounds) : 0;
  const summary = JSON.stringify(total, null, 2);
  const colLabel = (i: number) => "#" + (i + 1) + " · M" + data.columns[i].model;
  const reset = () => {
    setStart(0);
    setTime("");
    setPattern("all");
    setSort("required");
    setScope("all");
    setShown(6);
    setShowTask(false);
  };
  return (
    <>
      <p className={css.hint}>
        {words.stop[data.stop]} ·{" "}
        {t(
          "从早到晚排列，M 表示本页的候选配置编号。同号仅表示记录中的配置相同。",
          "Oldest first. M numbers refer to saved candidate settings on this page only.",
          "由早到晚排列，M 代表本頁的候選設定編號。",
          "오래된 순서입니다. M 번호는 이 화면의 저장된 후보 설정입니다.",
          "古い順。M 番号はこの画面内の保存済み候補設定です。",
        )}
      </p>
      {data.columns.map(
        (col, i) =>
          col.changes.length > 0 && (
            <p key={i}>
              {colLabel(i)} · {words.gaps.conditions} ·{" "}
              {col.changes.map((change) => words.changes[change]).join(" / ")}
            </p>
          ),
      )}
      {data.columns.length === 1 ? (
        <p>
          {t(
            "没有可追溯的上次记录。",
            "No linked earlier run available.",
            "沒有可追溯的上次紀錄。",
            "연결된 이전 기록 없음",
            "前回の記録がありません。",
          )}
        </p>
      ) : (
        <>
          <div className={pane.box}>
            <label>
              {t("起始记录", "Start with", "起始紀錄", "시작 기록", "開始記録")}
              <select
                value={start}
                onChange={(e) => {
                  setStart(Number(e.target.value));
                  setShown(6);
                }}
              >
                {data.columns.slice(0, -1).map((_, i) => (
                  <option value={i} key={i}>
                    {colLabel(i)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t(
                "单次时限（毫秒，可留空）",
                "Deadline (ms, optional)",
                "單次時限（毫秒，可留空）",
                "제한 시간 (ms, 선택)",
                "制限時間（ms、任意）",
              )}
              <input
                data-deadline=""
                aria-invalid={invalid}
                inputMode="numeric"
                maxLength={9}
                placeholder="1 – 86400000"
                value={time}
                onChange={(e) => {
                  setTime(e.target.value);
                  setShown(6);
                }}
              />
            </label>
          </div>
          {invalid ? (
            <p role="alert">
              {t(
                "请输入 1 至 86400000 的整数。",
                "Enter an integer from 1 to 86400000.",
                "請輸入 1 至 86400000 的整數。",
                "1~86400000 사이의 정수를 입력하세요.",
                "1〜86400000 の整数を入力してください。",
              )}
            </p>
          ) : (
            <>
              <dl className={css.kpis}>
                {[
                  [
                    t("可连续比较", "Comparable tasks", "可連續比較", "비교 가능", "比較可能"),
                    total.tasks - total.patterns.gap - total.patterns.manual + " / " + rows.length,
                  ],
                  [words.pattern.again, total.patterns.again],
                  [
                    t(
                      "本次未全过的必过题",
                      "Required misses now",
                      "本次未全過的必過題",
                      "필수 미통과",
                      "今回の必須未達",
                    ),
                    total.requiredAtRisk,
                  ],
                  [
                    timeLimit ? words.scope.changed : words.pattern.fixed,
                    timeLimit ? total.changedByDeadline : total.patterns.fixed,
                  ],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <p>
                {t(
                  "每格为候选通过次数 / 轮次。填入时限后，仅统计限时内答对的轮次。来源和题目都可能重复，不能推算换模收益。",
                  "Each cell shows candidate passes / rounds. Set a deadline to count only on-time passes. Tasks can share sources. These counts do not establish a model advantage.",
                  "每格為候選通過次數 / 輪次。填入時限後，只統計按時答對的輪次。來源可能重複，無法推論換模型效益。",
                  "각 칸은 후보 통과 수 / 반복 수입니다. 제한을 두면 시간 내 정답만 셉니다. 출처가 겹칠 수 있어 모델 우위를 보장하지 않습니다.",
                  "各欄は候補の合格数 / 反復数。制限時間がある場合は時間内の正解のみ。出典が重なるため優劣は断定できません。",
                )}
              </p>
              <div className={pane.box}>
                <label>
                  {t("题目范围", "Tasks", "題目範圍", "문항 범위", "問題の範囲")}
                  <select
                    value={scope}
                    onChange={(e) => {
                      setScope(e.target.value as Scope);
                      setShown(6);
                    }}
                  >
                    {scopes.map((id) => (
                      <option key={id} value={id}>
                        {words.scope[id]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("变化", "Trend", "變化", "추세", "推移")}
                  <select
                    data-pattern=""
                    value={pattern}
                    onChange={(e) => {
                      setPattern(e.target.value as Pattern | "all");
                      setShown(6);
                    }}
                  >
                    <option value="all">{t("全部", "All", "全部", "전체", "すべて")}</option>
                    {patterns.map((id) => (
                      <option key={id} value={id}>
                        {words.pattern[id]} ({total.patterns[id]})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("顺序", "Order", "順序", "순서", "並び順")}
                  <select
                    value={sort}
                    onChange={(e) => {
                      setSort(e.target.value as typeof sort);
                      setShown(6);
                    }}
                  >
                    {priorities.map((id) => (
                      <option key={id} value={id}>
                        {words.sort[id]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className={pane.flex}>
                <span role="status">
                  {t("匹配", "Matching", "符合", "일치", "該当")} {filtered.length} / {rows.length}
                </span>
                <label>
                  <input type="checkbox" checked={showTask} onChange={(e) => setShowTask(e.target.checked)} />
                  {t("显示本页题面", "Show current prompts", "顯示本頁題目", "현재 질문 표시", "今回の設問を表示")}
                </label>
                <button type="button" className="analysis-action" onClick={reset}>
                  {t("重置视图", "Reset view", "重設檢視", "보기 초기화", "表示をリセット")}
                </button>
              </div>
              {filtered.slice(0, shown).map((row) => (
                <div key={row.index} className={css.task} data-trend={row.pattern}>
                  <div className={css.heading}>
                    <strong>
                      #{row.index + 1} · {words.pattern[row.pattern]}
                    </strong>
                    {row.task.critical && <span className="analysis-badge">{words.scope.required}</span>}
                    {row.source !== "other" && <span className="analysis-badge">{words.scope[row.source]}</span>}
                    {row.deadlineChanged && (
                      <span className="analysis-badge" data-tone="warn">
                        {words.scope.changed}
                      </span>
                    )}
                  </div>
                  {showTask && <p dir="auto">{row.task.prompt}</p>}
                  <ol className={css.sequence}>
                    {row.points.map((p, i) => (
                      <li key={i} data-state={typeof p === "string" ? "none" : p.state}>
                        {colLabel(i + start)}
                        <b>
                          {typeof p === "string"
                            ? words.gaps[p]
                            : p.kept === null
                              ? t("计时不全", "Missing time", "計時不全", "시간 누락", "計測不足")
                              : p.kept + " / " + p.total}
                        </b>
                        {typeof p !== "string" && p.slowest !== null && <span>≤ {Math.ceil(p.slowest)} ms</span>}
                      </li>
                    ))}
                  </ol>
                  <p className={css.hint}>
                    {t("连续同一结果", "Current streak", "連續同一結果", "현재 연속 횟수", "直近連続合否")}{" "}
                    {row.streak} · {t("对错切换", "Reversals", "對錯切換", "결과 반전", "合否の変化")} {row.flips}
                    {row.lostToBaseline ? " · " + words.scope.baseline : ""}
                    {row.late ? " · " + words.scope.slower + " ≥ " + row.late : ""}
                  </p>
                </div>
              ))}
              {filtered.length > shown && (
                <button type="button" className="analysis-action" onClick={() => setShown(shown + 6)}>
                  {t("显示更多", "Show more", "顯示更多", "더 보기", "さらに表示")}
                </button>
              )}
              <details className={css.more} data-retry-list="">
                <summary>
                  {t(
                    "按调用预算排复测顺序",
                    "Plan a retest within budget",
                    "按呼叫預算安排複測順序",
                    "호출 예산별 재검사 계획",
                    "呼び出し予算で再テストを計画",
                  )}
                </summary>
                <p>
                  {t(
                    "仅从筛选结果选本次未全过的题。先保必过题，同级先覆盖不同来源。序号按本次题单，费用另计。不会自动开跑。",
                    "Only current misses in this filter. Required tasks first, then distinct sources at each priority. Numbers follow the current worksheet. No run will start.",
                    "只從篩選結果選本次未全過的題目。必過題優先，同級先涵蓋不同來源。序號依本次題單，不會自動執行。",
                    "필터 내 이번 미통과 문항만 대상으로 필수와 서로 다른 출처를 우선합니다. 현재 문제지 번호이며 자동 실행되지 않습니다.",
                    "絞り込み中の今回未達問題のみ。必須を優先し同順位では出典を分散。今回の問題番号です。自動実行しません。",
                  )}
                </p>
                <div className={pane.box}>
                  <label>
                    {t(
                      "两侧总调用上限",
                      "Calls across both models",
                      "兩側總呼叫上限",
                      "양쪽 총 호출 한도",
                      "両側の合計呼び出し上限",
                    )}
                    <input
                      inputMode="numeric"
                      maxLength={5}
                      value={calls}
                      aria-invalid={!budget}
                      onChange={(e) => setCalls(e.target.value)}
                    />
                  </label>
                  <label>
                    {words.changes.rounds}
                    <select value={rounds} onChange={(e) => setRounds(Number(e.target.value))}>
                      {Array.from({ length: 10 }, (_, i) => (
                        <option key={i}>{i + 1}</option>
                      ))}
                    </select>
                  </label>
                </div>
                {list ? (
                  <>
                    <p role="status">
                      {t("预计调用", "Planned calls", "預計呼叫", "예상 호출", "予定呼び出し")} {list.used} / {calls}{" "}
                      · {t("剩余", "Unused", "剩餘", "남음", "残り")} {list.remaining} ·{" "}
                      {t("全部复测需", "All misses need", "全部複測需", "전체 재검사에 필요", "全件に必要")}{" "}
                      {list.cost} · {t("来源数", "Sources", "來源數", "출처 수", "出典数")} {list.sources}
                    </p>
                    {floor > list.used && (
                      <p data-minimum-calls="">
                        {t(
                          "这份清单只排复核顺序。按当前选题保留必过题、旧错和关联译本，正式复测至少需要以下调用数。",
                          "Review order only. Minimum calls to keep required tasks, retests and linked translations in this selection",
                          "此清單只排複核順序。保留必過題、舊錯和關聯譯本所需的最低呼叫數",
                          "검토 순서만 표시합니다. 필수 문항, 재검사와 번역 쌍을 유지할 최소 호출 수",
                          "確認順のみ。必須、再テスト、翻訳の組を維持する最低呼び出し数",
                        )}{" "}
                        {floor}
                      </p>
                    )}
                    {list.requiredShortage > 0 && (
                      <p>
                        {t(
                          "必过题还差的调用数",
                          "Extra calls for required tasks",
                          "必過題還差的呼叫數",
                          "필수 문항 추가 호출",
                          "必須に不足する呼び出し",
                        )}{" "}
                        {list.requiredShortage}
                      </p>
                    )}
                    <p>
                      {list.picked.map((row) => "#" + (row.index + 1)).join(" · ") ||
                        t(
                          "预算内没有可选题",
                          "No eligible task fits",
                          "預算內無可選題",
                          "예산 내 문항 없음",
                          "予算内で選べる問題なし",
                        )}
                    </p>
                  </>
                ) : (
                  <p role="alert">1 – 5120</p>
                )}
              </details>
              <details className={css.more} data-trail-share="">
                <summary>
                  {t(
                    "导出全部题目的匿名计数",
                    "Export counts for all tasks",
                    "匯出全部題目的匿名計數",
                    "전체 문항의 익명 집계 내보내기",
                    "全問の匿名集計を出力",
                  )}
                </summary>
                <p>
                  {t(
                    "按当前起点和时限统计，忽略列表筛选。无题面、模型名或标识。",
                    "Uses the chosen start and deadline, ignoring list filters. No prompts, model names or IDs.",
                    "依目前起點和時限統計，忽略清單篩選。無題目、模型名或識別碼。",
                    "시작점과 제한 시간을 반영하며 필터는 제외합니다. 질문, 모델명, ID 없음.",
                    "起点と期限を適用し、一覧の絞り込みは除外。問題、モデル名、ID は含みません。",
                  )}
                </p>
                <pre>{summary}</pre>
                <button type="button" className="analysis-action" onClick={() => download(summary)}>
                  {t("下载 JSON", "Download JSON", "下載 JSON", "JSON 다운로드", "JSON を保存")}
                </button>
              </details>
            </>
          )}
        </>
      )}
    </>
  );
}
