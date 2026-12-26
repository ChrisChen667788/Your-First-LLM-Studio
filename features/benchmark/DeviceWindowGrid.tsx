"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { RowDensity } from "@/components/layout/RowDensity";
import { PanelFocus } from "@/components/layout/PanelFocus";
import { StudioSelect } from "@/components/layout/StudioSelect";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { Stage } from "./device-receipt";
import {
  copyWindowRows,
  metricText,
  metricTitle,
  orderedWindows,
  windowColumns,
  windowName,
  windowViews,
  type WindowMetric,
  type WindowSort,
} from "./window-inspection";

type View = keyof typeof windowViews | "all";

export function DeviceWindowGrid({ stages }: { stages: Stage[] }) {
  const { locale } = useLocale();
  const t = interfaceText(locale);
  const title = t("逐窗口明细", "Window details", "逐視窗明細", "구간별 세부 정보", "区間別の詳細");
  const [view, setView] = useState<View>("summary");
  const [sort, setSort] = useState<WindowSort>();
  const [onlyMisses, setOnlyMisses] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const [copy, setCopy] = useState<"pending" | "done" | "manual">();
  const fallback = useRef<HTMLTextAreaElement>(null);
  const copyVersion = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);
  const hint = useId();
  useEffect(() => {
    if (copy === "manual") {
      fallback.current?.focus();
      fallback.current?.select();
    }
  }, [copy]);

  const metrics = windowColumns(t);
  const views: Record<View, string> = {
    summary: t("概览", "Summary", "概覽", "요약", "概要"),
    waits: t("耗时", "Latency", "耗時", "지연", "時間"),
    misses: t("未通过", "Misses", "未通過", "미통과", "未達"),
    rates: t("吞吐", "Throughput", "吞吐", "처리량", "処理量"),
    all: t("全部列", "All columns", "全部欄", "전체 열", "全列"),
  };
  const columns: readonly WindowMetric[] =
    view === "all" ? (Object.keys(metrics) as WindowMetric[]) : windowViews[view];
  const rows = orderedWindows(stages, onlyMisses, sort && metrics[sort.key], sort?.order);
  const chosen = rows.filter(({ index }) => selected.has(index));
  const all = rows.length > 0 && chosen.length === rows.length;
  const copied = copyWindowRows(
    chosen.map(({ stage }) => stage),
    columns.map((key) => metrics[key]),
    t,
  );

  function invalidate() {
    setCopy(undefined);
    copyVersion.current++;
  }
  function select(next: Set<number>) {
    invalidate();
    setSelected(next);
  }
  function changeView(next: View) {
    if (next === view) return;
    invalidate();
    setView(next);
    if (sort && next !== "all" && !(windowViews[next] as readonly WindowMetric[]).includes(sort.key))
      setSort(undefined);
    if (scroller.current) scroller.current.scrollLeft = 0;
  }
  function changeFilter() {
    setOnlyMisses(!onlyMisses);
    select(new Set());
    scroller.current?.scrollTo(0, 0);
  }
  function changeOrder(key: WindowMetric) {
    invalidate();
    setSort(
      sort?.key !== key
        ? { key, order: "ascending" }
        : sort.order === "ascending"
          ? { key, order: "descending" }
          : undefined,
    );
    if (scroller.current) scroller.current.scrollTop = 0;
  }
  async function write() {
    if (!chosen.length || copy === "pending") return;
    const version = ++copyVersion.current;
    setCopy("pending");
    try {
      await navigator.clipboard.writeText(copied);
      if (copyVersion.current === version) setCopy("done");
    } catch {
      if (copyVersion.current === version) setCopy("manual");
    }
  }

  const groupLabel = t("指标分组", "Metric sets", "指標分組", "지표 그룹", "指標の分類");
  const count = chosen.length;
  const selectAll = t(
    "全选当前列表",
    "Select all visible rows",
    "全選目前清單",
    "표시된 행 전체 선택",
    "表示行をすべて選択",
  );
  const copyAction = t("复制所选", "Copy selected", "複製所選", "선택 항목 복사", "選択行をコピー");
  const showAll = t(
    "显示全部窗口",
    "Show all windows",
    "顯示全部視窗",
    "모든 구간 표시",
    "すべての区間を表示",
  );
  return (
    <details className="window-details workbench" lang={locale}>
      <summary>
        <StudioIcon name="right" size={15} />
        {title}
        <span>{stages.length}</span>
      </summary>
      <div className="window-grid">
        <div className="window-toolbar">
          <h3>
            <StudioIcon name="bars" size={16} />
            {title}
          </h3>
          <div className="window-views" role="group" aria-label={groupLabel}>
            {(Object.keys(views) as View[]).map((key) => (
              <button key={key} type="button" aria-pressed={key === view} onClick={() => changeView(key)}>
                {views[key]}
              </button>
            ))}
          </div>
          <StudioSelect
            aria-label={groupLabel}
            value={view}
            onChange={(event) => changeView(event.currentTarget.value as View)}
          >
            {(Object.keys(views) as View[]).map((key) => (
              <option value={key} key={key}>
                {views[key]}
              </option>
            ))}
          </StudioSelect>
          <div className="window-actions">
            <label>
              <input type="checkbox" checked={onlyMisses} onChange={changeFilter} />
              {t(
                "只看错漏、超时或中断",
                "Misses only",
                "只看錯漏、逾時或中斷",
                "미통과 구간만",
                "未達の区間のみ",
              )}
            </label>
            <span className="window-count">
              {rows.length} / {stages.length}
            </span>
            <RowDensity scope="windows" />
          <PanelFocus panel=".window-grid" title={title} />
          </div>
        </div>
        <div className="window-selection">
          <span role="status" className="window-status">
            {copy === "done" ? (
              <>
                <StudioIcon name="check" size={15} />
                {t("已复制", "Copied", "已複製", "복사됨", "コピーしました")} · {count}
              </>
            ) : count ? (
              <>
                {t("已选择", "Selected", "已選取", "선택됨", "選択中")} · {count}
              </>
            ) : (
              t(
                "勾选窗口，可复制当前列到表格。",
                "Select rows to copy the visible columns into a spreadsheet.",
                "勾選視窗，可複製目前的欄到試算表。",
                "구간을 선택해 현재 열을 스프레드시트로 복사하세요.",
                "区間を選択すると表示列を表計算ソフトにコピーできます。",
              )
            )}
          </span>
          {count > 0 && (
            <button type="button" onClick={() => select(new Set())}>
              {t("清空选择", "Clear selection", "清除選取", "선택 해제", "選択解除")}
            </button>
          )}
          <button
            className="window-copy"
            type="button"
            disabled={!count}
            aria-busy={copy === "pending"}
            onClick={write}
          >
            <StudioIcon name="copy" size={15} />
            {copyAction}
          </button>
        </div>
        {copy === "manual" && (
          <label className="window-manual">
            <span role="alert">
              {t(
                "无法访问剪贴板。请手动复制下方内容。",
                "Clipboard unavailable. Copy the selected text below.",
                "無法存取剪貼簿。請手動複製下方內容。",
                "클립보드를 사용할 수 없습니다. 아래 텍스트를 복사하세요.",
                "クリップボードを使用できません。下のテキストをコピーしてください。",
              )}
            </span>
            <textarea
              readOnly
              rows={3}
              value={copied}
              onFocus={(e) => e.currentTarget.select()}
              ref={fallback}
            />
          </label>
        )}
        {rows.length ? (
          <div
            ref={scroller}
            className="window-scroll"
            tabIndex={0}
            role="region"
            aria-label={t(
              "逐窗口指标明细",
              "Window metrics",
              "逐視窗指標明細",
              "구간별 지표",
              "区間別の指標",
            )}
            aria-describedby={hint}
          >
            <table>
              <caption className="sr-only">
                {title} · {views[view]}
              </caption>
              <thead>
                <tr>
                  <th scope="col">
                    <label>
                      <input
                        type="checkbox"
                        aria-label={selectAll}
                        checked={all}
                        ref={(el) => {
                          if (el) el.indeterminate = count > 0 && !all;
                        }}
                        onChange={() => select(new Set(all ? [] : rows.map(({ index }) => index)))}
                      />
                      <span>
                        {t("负载 · 窗口", "Load · Window", "負載 · 視窗", "부하 · 구간", "負荷 · 区間")}
                      </span>
                    </label>
                  </th>
                  {columns.map((key) => {
                    const metric = metrics[key];
                    const active = sort?.key === key;
                    return (
                      <th key={key} scope="col" aria-sort={active ? sort.order : undefined}>
                        <button
                          type="button"
                          onClick={() => changeOrder(key)}
                          aria-label={metricTitle(metric)}
                          title={
                            active && sort.order === "descending"
                              ? t(
                                  "恢复原始顺序",
                                  "Restore original order",
                                  "還原原始順序",
                                  "순서 복원",
                                  "元の順序に戻す",
                                )
                              : metricTitle(metric)
                          }
                        >
                          <span>
                            {metric.title}
                            {"unit" in metric && <small> {metric.unit}</small>}
                          </span>
                          <StudioIcon name="arrowDown" size={12} />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ stage, index }) => {
                  const checked = selected.has(index);
                  return (
                    <tr key={index} data-checked={checked}>
                      <th scope="row">
                        <label>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const next = new Set(selected);
                              if (checked) next.delete(index);
                              else next.add(index);
                              select(next);
                            }}
                            onKeyDown={(event) => {
                              const inputs =
                                scroller.current?.querySelectorAll<HTMLInputElement>("tbody input");
                              if (!inputs) return;
                              const i = Array.from(inputs).indexOf(event.currentTarget);
                              const target =
                                event.key === "ArrowDown"
                                  ? i + 1
                                  : event.key === "ArrowUp"
                                    ? i - 1
                                    : event.key === "Home"
                                      ? 0
                                      : event.key === "End"
                                        ? inputs.length - 1
                                        : null;
                              if (target === null) return;
                              event.preventDefault();
                              inputs[target]?.focus();
                            }}
                          />
                          <span>{windowName(stage, t)}</span>
                        </label>
                      </th>
                      {columns.map((key) => {
                        const metric = metrics[key];
                        const value = metricText(metric, stage);
                        const warning =
                          ("exception" in metric && (metric.read(stage) ?? 0) > 0) ||
                          (key === "correctTimely" && stage.correctTimely < stage.planned);
                        return (
                          <td
                            key={key}
                            data-tone={
                              value === "—"
                                ? "missing"
                                : warning
                                  ? "warning"
                                  : key === "goodput"
                                    ? "accent"
                                    : undefined
                            }
                          >
                            {value}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="window-empty">
            <span role="status">
              {t(
                "所有窗口均按时答对全部题目。",
                "All windows are complete and every answer was correct and on time.",
                "所有視窗均準時答對全部題目。",
                "모든 구간의 모든 답변이 시간 내에 정답입니다.",
                "全区間ですべての回答が期限内に正解しました。",
              )}
            </span>
            <button type="button" onClick={changeFilter}>
              {showAll}
            </button>
          </div>
        )}
        <p id={hint} className="window-note">
          {t(
            "点击列名可依次升序、降序、还原。切换筛选会清空选择。— 表示数据不足或未采集。",
            "Click a column to sort ascending, descending or reset. Filtering clears the selection. A dash indicates missing or insufficient data.",
            "點選欄名可依序升冪、降冪、還原。變更篩選會清除選取。— 表示資料不足或未收集。",
            "열 제목을 눌러 오름차순, 내림차순, 원래 순서로 변경합니다. 필터를 변경하면 선택이 해제됩니다. —는 데이터가 없거나 부족함을 뜻합니다.",
            "列名を押すと昇順、降順、元の順に切り替わります。絞り込みで選択が解除されます。— はデータ不足または未取得です。",
          )}
        </p>
        <p className="window-note">
          {t(
            "排队时间从计划到达时刻计至实际派发，队满计入未派发。首字计时不完整时不显示首字 P50。成功数少于 20 或 100 时，分别隐藏 P95 或 P99。每秒速率只要求按时完成，每分钟任务量另要求答对，均计入排空时间。",
            "Queue time runs from scheduled arrival to dispatch. Unsent includes full queues. First text P50 requires complete timing. P95 and P99 need 20 and 100 successes. Rates include drain time. Per-second counts timely completions, per-minute also requires correctness.",
            "排隊從預定抵達至實際送出，佇列已滿計入未送出。首字 P50 需完整計時。P95 與 P99 分別需 20、100 次成功。每秒計準時完成，每分鐘還需答對，均含清空時間。",
            "대기 시간은 예정 도착부터 전송까지입니다. 미전송은 대기열 초과를 포함합니다. 첫 글자 P50은 전체 측정이 필요하며 P95와 P99는 각각 20회와 100회 성공이 필요합니다. 초당은 시간 내 완료, 분당은 정답도 필요하며 모두 소진 시간을 포함합니다.",
            "待ち時間は到着予定から送信まで。未送信はキュー満杯を含みます。初回表示 P50 は全件の計測が必要です。P95 と P99 には各 20、100 件の成功が必要です。毎秒は期限内完了、毎分はさらに正解が必要で、いずれも排出時間を含みます。",
          )}
        </p>
      </div>
    </details>
  );
}
