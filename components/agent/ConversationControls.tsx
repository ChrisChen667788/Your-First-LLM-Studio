"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { StudioIcon, type StudioIconName } from "@/components/layout/StudioIcon";
import type { AgentTarget } from "@/lib/agent/types";

const paths = {
  difference: "M4 5h16 M4 19h16 M3 9h18v6H3z M7 12h5",
  pin: "m14 3 7 7-2 2-2-1-5 5v3l-7-7h3l5-5-1-2z M8.5 15.5 3 21",
  person: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 6 0 0 1 16 0",
  send: "M12 20V4 M5 11l7-7 7 7",
  stop: "M6 6h12v12H6z",
  expand: "M15 4h5v5 M20 4l-6 6 M9 20H4v-5 M4 20l6-6",
  collapse: "M20 9h-5V4 M15 9l6-6 M4 15h5v5 M9 15l-6 6",
  lock: "M6.5 10h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2M8 10V7a4 4 0 1 1 8 0v3M12 14v3",
  cloud: "M6.5 18a4.5 4.5 0 0 1-.2-9 6 6 0 0 1 11.5 1A4 4 0 1 1 18 18Z",
  todo: "m3 6 2 2 4-5 M12 6h9 M3 13l2 2 4-5 M12 13h9 M12 20h9",
  download: "M12 3v11.5M7 9.5l5 5 5-5M4 15v3a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 18v-3",
} as const;

export function ConversationIcon({
  name,
  size = 16,
}: {
  name: StudioIconName | keyof typeof paths;
  size?: number;
}) {
  if (!(name in paths)) return <StudioIcon name={name as StudioIconName} size={size} />;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill={name === "stop" ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth={size <= 14 ? 1.95 : size <= 16 ? 1.85 : 1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name as keyof typeof paths]} />
    </svg>
  );
}

export type ModelScope = AgentTarget["execution"] | "all";

export function CatalogSearch({
  english,
  search,
  scope,
  targets,
  onSearch,
  onScope,
}: {
  english: boolean;
  search: string;
  scope: ModelScope;
  targets: AgentTarget[];
  onSearch: (text: string) => void;
  onScope: (scope: ModelScope) => void;
}) {
  const local = targets.filter((item) => item.execution === "local").length;
  const remote = targets.length - local;
  const ui = useInterfaceText();
  const placeholder = ui("搜索模型或接口", "Search models", "搜尋模型或介面", "모델 또는 API 검색", "モデルまたは API を検索");
  return (
    <div className="cc-catalog-filter">
      <label>
        <ConversationIcon name="search" />
        <input
          type="search"
          value={search}
          className="cc-search"
          placeholder={placeholder}
          aria-label={placeholder}
          onChange={(event) => onSearch(event.target.value)}
        />
      </label>
      {((local > 0 && remote > 0) || scope !== "all") && (
        <select
          aria-label={ui("按运行位置筛选", "Filter by location", "依執行位置篩選", "실행 위치 필터", "実行場所で絞り込む")}
          data-filtered={scope !== "all"}
          value={scope}
          onChange={(event) => onScope(event.target.value as ModelScope)}
        >
          <option value="all">{ui("全部", "All", "全部", "전체", "すべて")}</option>
          <option value="local">{ui("本地", "Local", "本機", "로컬", "ローカル")}</option>
          <option value="remote">{ui("远端", "Remote", "遠端", "원격", "リモート")}</option>
        </select>
      )}
    </div>
  );
}

export function ExpandEditor({
  expanded,
  onToggle,
  english,
}: {
  expanded: boolean;
  onToggle: () => void;
  english: boolean;
}) {
  const ui = useInterfaceText();
  const label = expanded
    ? ui("收起编辑区", "Collapse editor", "收合編輯區", "편집기 접기", "エディタを折りたたむ")
    : ui("展开编辑区", "Expand editor", "展開編輯區", "편집기 펼치기", "エディタを展開");
  return (
    <button
      className="cc-icon-button"
      type="button"
      onClick={onToggle}
      aria-expanded={expanded}
      aria-label={label}
      title={label}
    >
      <ConversationIcon name={expanded ? "collapse" : "expand"} />
    </button>
  );
}
