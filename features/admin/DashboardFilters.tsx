import { useLocale } from "@/components/layout/LocaleProvider";
import { interfaceText } from "@/components/layout/workspace-routes";

type Filter = {
  label: string;
  value: string;
  choices?: (number | string)[];
  set: (value: string) => void;
};

export function DashboardFilters({ visible, filters }: { visible: boolean; filters: Filter[] }) {
  const { locale } = useLocale();
  const t = interfaceText(locale);
  return (
    <div id="request-filters" hidden={!visible} className="panel-filters">
      {filters.map(({ label, value, choices = [], set }) => (
        <label key={label}>
          {label}
          <select value={value} onChange={(event) => set(event.target.value)}>
            <option value="all">{t("全部", "All", "全部", "전체", "すべて")}</option>
            {value !== "all" && !choices.some((item) => String(item) === value) && (
              <option value={value}>{value}</option>
            )}
            {choices.map((item) => (
              <option key={item} value={item}>
                {typeof item === "number" && item >= 1024 && item % 1024 === 0 ? item / 1024 + "K" : item}
              </option>
            ))}
          </select>
        </label>
      ))}
      <button
        type="button"
        disabled={filters.every((filter) => filter.value === "all")}
        className="panel-control"
        onClick={() => filters.forEach((filter) => filter.set("all"))}
      >
        {t("清除筛选", "Clear filters", "清除篩選", "필터 지우기", "絞り込み解除")}
      </button>
    </div>
  );
}
