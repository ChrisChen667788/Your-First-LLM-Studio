"use client";
import { useEffect, useMemo, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import {
  catalogFields,
  catalogStatuses,
  diffCatalog,
  shareCatalogDiff,
  type Catalog,
  type CatalogEntry,
  type CatalogField,
} from "./catalog-diff";
import { catalogPage, orderCatalog, type CatalogFilter } from "./catalog-view";
import { labels } from "./catalog-labels";
import css from "./CatalogView.module.css";

function value(entry: CatalogEntry | null, key: CatalogField | "name") {
  if (!entry) return "—";
  const v = entry[key];
  return Array.isArray(v) ? v.join(" · ") || "—" : (v ?? "—");
}

function save(content: string) {
  const uri = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  const link = document.createElement("a");
  link.download = "catalog-counts.json";
  link.href = uri;
  link.click();
  setTimeout(() => URL.revokeObjectURL(uri), 1500);
}

export function CatalogRows({ before, after, example }: { before: Catalog; after: Catalog; example?: boolean }) {
  const t = useInterfaceText();
  const l = labels(t);
  const unverified = t("未经核实", "Unverified", "未經核實", "미확인", "未確認");
  const [filter, setFilter] = useState<CatalogFilter>("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [reveal, setReveal] = useState(false);
  useEffect(() => {
    if (!reveal) return;
    function conceal() {
      setReveal(false);
      setQuery("");
      setPage(0);
    }
    function visibility() {
      if (document.hidden) conceal();
    }
    window.addEventListener("pagehide", conceal);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("pagehide", conceal);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [reveal]);
  const changes = useMemo(() => diffCatalog(before, after), [before, after]);
  const ordered = useMemo(() => orderCatalog(changes), [changes]);
  const minimal = useMemo(() => JSON.stringify(shareCatalogDiff(changes), null, 2), [changes]);
  const result = catalogPage(ordered, filter, query, page);

  return (
    <>
      <div className={css.wrap}>
        <button
          type="button"
          data-priority=""
          aria-pressed={filter === "priority"}
          className="analysis-action"
          onClick={() => {
            setFilter(filter === "priority" ? "all" : "priority");
            setQuery("");
            setPage(0);
          }}
        >
          {t("优先复查", "Priority review", "優先複查", "우선 검토", "優先確認")} ·{" "}
          {ordered.filter((item) => item.priority <= 1).length}
        </button>
        <span>
          {t(
            "先看同名冲突、匹配歧义和配置变化。",
            "Check conflicts, ambiguous matches and configuration changes first.",
            "先看同名衝突、配對歧義與設定變化。",
            "이름 충돌, 불분명한 일치 및 설정 변경부터 확인하세요.",
            "同名の競合、対応不明、設定変更を先に確認します。",
          )}
        </span>
      </div>
      <label>
        <input
          type="checkbox"
          data-reveal-catalog=""
          checked={reveal}
          onChange={(e) => {
            setReveal(e.currentTarget.checked);
            setQuery("");
            setPage(0);
          }}
        />
        {t(
          "在本机显示名称、路径与字段值，并启用搜索",
          "Reveal names, paths and values locally and enable search",
          "在本機顯示名稱、路徑和欄位值，並啟用搜尋",
          "이 기기에 이름, 경로, 값 표시 및 검색 사용",
          "この端末で名前、パス、値を表示して検索を有効化",
        )}
      </label>
      <div className={css.fields}>
        <label>
          {t("筛选", "Filter", "篩選", "필터", "絞り込み")}
          <select
            data-catalog-filter=""
            value={filter}
            onChange={(e) => {
              setFilter(e.currentTarget.value as CatalogFilter);
              setPage(0);
            }}
          >
            <option value="all">{t("全部", "All", "全部", "전체", "すべて")}</option>
            <option value="priority">{t("优先复查", "Priority review", "優先複查", "우선 검토", "優先確認")}</option>
            <option value="configuration">
              {t("字段变化", "Changed fields", "欄位變化", "필드 변경", "項目の変更")}
            </option>
            {catalogStatuses.map((key) => (
              <option key={key} value={key}>
                {l.status[key]}
              </option>
            ))}
          </select>
        </label>
        {reveal && (
          <label>
            {t(
              "搜索更新前后的名称",
              "Search both names",
              "搜尋更新前後名稱",
              "변경 전후 이름 검색",
              "更新前後の名前を検索",
            )}
            <input
              type="search"
              data-catalog-search=""
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={512}
              value={query}
              onChange={(e) => {
                setQuery(e.currentTarget.value);
                setPage(0);
              }}
            />
          </label>
        )}
      </div>
      <div className="analysis-head">
        <div role="status" data-matched={result.count}>
          {t("匹配", "Matches", "相符", "일치", "一致")} {result.count} / {changes.length} · {result.index + 1} /{" "}
          {result.pages} {t("页", result.pages === 1 ? "page" : "pages", "頁", "페이지", "ページ")}
        </div>
        <button
          type="button"
          className="analysis-action"
          data-reset-filter=""
          disabled={!query && filter === "all" && !result.index}
          onClick={() => {
            setFilter("all");
            setQuery("");
            setPage(0);
          }}
        >
          {t("清除筛选", "Reset filters", "清除篩選", "필터 지우기", "絞り込み解除")}
        </button>
      </div>
      {result.count === 0 && (
        <p>
          {changes.length
            ? t(
                "没有匹配项，请清除筛选再试。",
                "No matches. Try resetting the filters.",
                "沒有相符項目，請清除篩選再試。",
                "일치하는 항목이 없습니다. 필터를 지우세요.",
                "一致する項目がありません。絞り込みを解除してください。",
              )
            : t(
                "两份列表都为空，无法核对身份。",
                "Both lists are empty. Identity cannot be checked.",
                "兩份清單皆為空白，無法核對身分。",
                "두 목록이 비어 있어 식별할 수 없습니다.",
                "両方の一覧が空のため照合できません。",
              )}
        </p>
      )}
      <ol>
        {result.rows.map(({ change: row, id, priority }) => (
          <li key={id} className={css.row} data-catalog-item={row.status}>
            <div className={css.wrap}>
              <strong>#{id}</strong>
              <span
                className="analysis-badge"
                data-tone={priority === 0 ? "bad" : priority <= 2 ? "warn" : undefined}
              >
                {l.status[row.status]}
              </span>
              {row.changed.length > 0 && (
                <span>
                  {t("已变", "Changed", "已變", "변경", "変更")} · {row.changed.map((f) => l.field[f]).join(" · ")}
                </span>
              )}
            </div>
            {reveal && (
              <div translate="no">
                <bdi>{row.before?.name ?? "—"}</bdi> → <bdi>{row.after?.name ?? "—"}</bdi>
              </div>
            )}
            {row.unknown.length > 0 && (
              <div>
                {t("无法比较", "Unknown", "無法比較", "비교 불가", "比較不可")} ·{" "}
                {row.unknown.map((f) => l.field[f]).join(" · ")}
              </div>
            )}
            {reveal && (
              <details>
                <summary>{t("核对原值", "Inspect values", "核對原值", "원래 값 확인", "元の値を確認")}</summary>
                <dl className={css.details}>
                  {catalogFields.map((f) => (
                    <RowField
                      key={f}
                      field={l.field[f]}
                      labels={l}
                      prior={value(row.before, f)}
                      current={value(row.after, f)}
                    />
                  ))}
                  <RowField
                    field={t("本次推理量化", "Runtime quantization", "本次推論量化", "추론 시 양자화", "推論時の量子化")}
                    labels={l}
                    prior={row.before ? unverified : "—"}
                    current={row.after ? unverified : "—"}
                  />
                </dl>
              </details>
            )}
          </li>
        ))}
      </ol>
      {result.pages > 1 && (
        <div className={css.wrap}>
          <button
            type="button"
            data-previous-page=""
            className="analysis-action"
            disabled={result.index === 0}
            onClick={() => setPage(result.index - 1)}
          >
            {t("上一页", "Previous", "上一頁", "이전", "前へ")}
          </button>
          <button
            type="button"
            data-next-page=""
            className="analysis-action"
            disabled={result.index + 1 === result.pages}
            onClick={() => setPage(result.index + 1)}
          >
            {t("下一页", "Next", "下一頁", "다음", "次へ")}
          </button>
        </div>
      )}
      {!example && (
        <details data-catalog-share="" className={css.row}>
          <summary>
            {t(
              "预览全部计数并导出",
              "Preview and export all counts",
              "預覽全部計數並匯出",
              "전체 건수 미리보기 및 내보내기",
              "全件の集計を確認して保存",
            )}
          </summary>
          <p>
            {t(
              "按两份完整目录统计，不受筛选影响。分享前请确认数量也可公开。",
              "Counts cover both full catalogs, regardless of filters. Check that the counts can be shared.",
              "依兩份完整目錄統計，不受篩選影響。分享前請確認數量也可公開。",
              "필터와 무관하게 두 목록 전체를 집계합니다. 건수를 공개해도 되는지 확인하세요.",
              "絞り込みに関係なく一覧全体を集計します。件数を公開できるか確認してください。",
            )}
          </p>
          <pre dir="ltr">{minimal}</pre>
          <button type="button" data-export-catalog="" className="analysis-action" onClick={() => save(minimal)}>
            {t("仅保存计数", "Save counts only", "只儲存計數", "건수만 저장", "件数のみ保存")}
          </button>
        </details>
      )}
    </>
  );
}

function RowField({
  field,
  labels,
  prior,
  current,
}: {
  field: string;
  labels: { before: string; after: string };
  prior: string | number;
  current: string | number;
}) {
  return (
    <>
      <dt>{field}</dt>
      <dd>
        {labels.before} · <bdi translate="no">{prior}</bdi>
      </dd>
      <dd>
        {labels.after} · <bdi translate="no">{current}</bdi>
      </dd>
    </>
  );
}
