import { useTrainingText } from "@/features/finetune/use-training-text";
import { useId, useRef, useState } from "react";
import { StudioIcon } from "@/components/layout/StudioIcon";
import {
  changedRecipeNumbers,
  integerField,
  parseRecipeNumber,
  recipeKeys,
  recipeLimits,
  updateRecipeNumbers,
  type RecipeChange,
  type RecipeNumbers,
} from "@/features/finetune/recipe-parameters";
import type {
  FineTuneRecipeSetupSectionProps,
  NumericRecipeFieldDescriptor as Field,
  NumericRecipeFieldKey as Key,
} from "./FineTuneSetupSectionTypes";

type NumericDrafts = Partial<Record<Key, { text: string; original: number }>>;

// Keep partially typed values local. Clearing a numeric field must never submit a synthetic zero.
export function useRecipeDrafts(form: RecipeNumbers) {
  const [drafts, setDrafts] = useState<NumericDrafts>({});
  const [reviewing, setReviewing] = useState(false);
  const [group, setGroup] = useState(0);
  const id = useId();
  const value = (key: Key) => {
    const draft = drafts[key];
    return draft && draft.original === form[key] ? draft.text : String(form[key]);
  };
  const invalid = recipeKeys.filter((key) => parseRecipeNumber(key, value(key)) === null);
  function edit(key: Key, text: string) {
    setDrafts((current) => ({ ...current, [key]: { text, original: form[key] } }));
  }
  function clear(...keys: Key[]) {
    setDrafts((current) => {
      const next = { ...current };
      keys.forEach((key) => delete next[key]);
      return next;
    });
  }
  return { value, invalid, edit, clear, reviewing, setReviewing, group, setGroup, id, drafts };
}

type EditorProps = Pick<
  FineTuneRecipeSetupSectionProps,
  "recipeForm" | "setRecipeForm" | "summary" | "updateRecipeNumber"
> & {
  editor: ReturnType<typeof useRecipeDrafts>;
  groups: { label: string; fields: Field[] }[];
  defaults: RecipeNumbers;
  showHelp: boolean;
};

function RecipeNumber({
  field,
  editor,
  updateRecipeNumber,
  showHelp,
}: Pick<EditorProps, "editor" | "updateRecipeNumber" | "showHelp"> & { field: Field }) {
  const t = useTrainingText();
  const { key, label, helper } = field;
  const { invalid, value, edit, clear, id } = editor;
  const [min, max] = recipeLimits[key];
  const inputId = id + "-" + key;
  const error = invalid.includes(key);
  const integer = integerField(key);
  const range = min + " – " + max;
  const format = integer ? (t("整数", "Whole number", "整數", "정수", "整数")) : t("数值", "Number", "數值", "숫자", "数値");
  const unit = key === "sequenceLength" ? "tokens" : key === "validationSplitPct" ? "%" : "";
  return (
    <div className="rp-field">
      <label htmlFor={inputId}>{label}</label>
      <div className="rp-value">
        <input
          id={inputId}
          name={key}
          type="text"
          dir="ltr"
          inputMode={integer && min >= 0 ? "numeric" : key === "learningRate" || min < 0 ? "text" : "decimal"}
          spellCheck={false}
          autoComplete="off"
          aria-keyshortcuts="Escape ArrowUp ArrowDown"
          aria-invalid={error || undefined}
          aria-describedby={inputId + "-note"}
          value={value(key)}
          onChange={(event) => edit(key, event.target.value)}
          onBlur={(event) => {
            const number = parseRecipeNumber(key, event.target.value);
            if (number === null || !editor.drafts[key]) return;
            if (number !== editor.drafts[key]?.original) updateRecipeNumber(key, String(number));
            clear(key);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (
              (event.key === "ArrowUp" || event.key === "ArrowDown") &&
              !event.altKey &&
              !event.ctrlKey &&
              !event.metaKey &&
              !event.shiftKey
            ) {
              const current = parseRecipeNumber(key, event.currentTarget.value);
              if (current === null) return;
              event.preventDefault();
              const delta = event.key === "ArrowUp" ? field.step : -field.step;
              const stepped = Number((current + delta).toPrecision(12));
              edit(key, String(Math.max(min, Math.min(max, stepped))));
            }
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              clear(key);
            }
            if (event.key === "Enter") {
              event.preventDefault();
              if (!error) event.currentTarget.blur();
            }
          }}
        />
        {error ? (
          <button
            type="button"
            aria-label={(t("还原", "Undo edit to ", "還原", "되돌리기 · ", "元に戻す · ")) + label}
            title={t("还原输入", "Undo edit", "還原輸入", "입력 되돌리기", "入力を元に戻す")}
            onClick={() => {
              clear(key);
              document.getElementById(inputId)?.focus();
            }}
          >
            <StudioIcon name="undo" size={16} />
          </button>
        ) : (
          unit && <span>{unit}</span>
        )}
      </div>
      <div id={inputId + "-note"} className={error ? "rp-error" : showHelp ? "rp-help" : "sr-only"}>
        {error ? (
          <>
            <StudioIcon name="alert" size={14} />
            {format} · {range}
          </>
        ) : (
          <>
            {helper} {range}
          </>
        )}
      </div>
    </div>
  );
}

export function RecipeParameterEditor({
  groups,
  recipeForm,
  setRecipeForm,
  summary,
  updateRecipeNumber,
  editor,
  defaults,
  showHelp,
}: EditorProps) {
  const t = useTrainingText();
  const { invalid, reviewing, setReviewing, group, setGroup, id } = editor;
  const toggle = useRef<HTMLButtonElement>(null);
  const [sourceId, setSourceId] = useState("");
  const [selection, setSelection] = useState<Key[]>([]);
  const [history, setHistory] = useState<RecipeChange[]>([]);
  const [notice, setNotice] = useState("");
  const recipes = summary?.recipes || [];
  const source = sourceId ? recipes.find((recipe) => recipe.id === sourceId) : defaults;
  const fields = groups.flatMap((item) => item.fields);
  const changes = reviewing && source ? changedRecipeNumbers(recipeForm, source) : [];
  const selected = changes.filter(({ key }) => selection.includes(key));
  const restorable = history.filter(({ key, after }) => recipeForm[key] === after && !invalid.includes(key));
  const names = new Map(fields.map(({ key, label }) => [key, label]));
  const title = t("沿用参数", "Reuse parameters", "沿用參數", "설정 재사용", "設定を再利用");
  function close() {
    setReviewing(false);
    toggle.current?.focus();
  }
  function apply() {
    if (!selected.length || invalid.length) return;
    setRecipeForm((current) => updateRecipeNumbers(current, selected));
    setHistory(selected);
    setNotice("");
    setGroup(groups.findIndex((g) => g.fields.some((field) => field.key === selected[0].key)));
    close();
  }
  return (
    <section className="rp-parameters" aria-label={t("训练参数", "Training parameters", "訓練參數", "학습 매개변수", "学習パラメーター")}>
      <div className="rp-bar">
        <div className="rp-switch" role="group" aria-label={t("参数分组", "Parameter groups", "參數分組", "매개변수 그룹", "パラメーターのグループ")}>
          {groups.map(({ label, fields: subset }, index) => {
            const count = subset.filter(({ key }) => invalid.includes(key)).length;
            return (
              <button
                key={index}
                type="button"
                aria-pressed={!reviewing && group === index}
                onClick={() => {
                  setReviewing(false);
                  setGroup(index);
                  setNotice("");
                }}
              >
                <span>{label}</span>
                {count > 0 && (
                  <span className="rp-error">
                    <StudioIcon name="alert" size={14} />
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <button
          ref={toggle}
          className="rp-toggle"
          type="button"
          aria-expanded={reviewing}
          aria-controls={id + "-review"}
          disabled={!!invalid.length}
          onClick={() => {
            if (!reviewing) {
              setSourceId(recipes[0]?.id || "");
              setSelection([]);
            }
            setReviewing(!reviewing);
          }}
        >
          <StudioIcon name="copy" size={16} />
          {title}
        </button>
      </div>
      <div
        id={id + "-review"}
        hidden={!reviewing}
        className="rp-review"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
      >
        <label className="rp-source">
          <span>{t("参数来源", "Use values from", "參數來源", "원본 설정", "再利用元")}</span>
          <select
            title={recipes.find((recipe) => recipe.id === sourceId)?.label}
            value={sourceId}
            onChange={(e) => {
              setSelection([]);
              setSourceId(e.target.value);
            }}
          >
            {!source && (
              <option value={sourceId} disabled>
                {t("该配方已移除", "Unavailable", "該配方已移除", "삭제된 설정", "削除済みのレシピ")}
              </option>
            )}
            {recipes.map((recipe) => (
              <option key={recipe.id} value={recipe.id}>
                {recipe.label}
              </option>
            ))}
            <option value="">{t("默认数值", "Default values", "預設數值", "기본값", "既定値")}</option>
          </select>
        </label>
        <p>
          {t("仅列出可沿用且有差异的数值。保留当前模型、数据集和适配器。", "Only available numeric differences are shown. Model, dataset and adapter stay unchanged.", "僅列出可沿用且有差異的數值。保留當前模型、資料集和轉接器。", "재사용 가능한 차이만 표시합니다. 모델, 데이터, 어댑터는 유지됩니다.", "再利用できる差分のみ表示します。モデル、データ、アダプターは変更しません。")}
        </p>
        {changes.length ? (
          <div className="rp-options">
            <div className="rp-matrix rp-head">
              <label>
                <input
                  type="checkbox"
                  checked={selected.length === changes.length}
                  ref={(el) => {
                    if (el) el.indeterminate = selected.length > 0 && selected.length < changes.length;
                  }}
                  onChange={(e) => setSelection(e.target.checked ? changes.map(({ key }) => key) : [])}
                />
                {t("全选", "Select all", "全選", "모두 선택", "すべて選択")} · {changes.length}
              </label>
              <span>{t("当前", "Current", "當前", "현재", "現在値")}</span>
              <span>{t("选用值", "Source", "選用值", "적용값", "適用値")}</span>
            </div>
            {changes.map(({ key, before, after }) => (
              <label key={key} className="rp-matrix">
                <span>
                  <input
                    type="checkbox"
                    name={key}
                    checked={selection.includes(key)}
                    onChange={(event) => {
                      setSelection(
                        event.target.checked ? [...selection, key] : selection.filter((k) => k !== key),
                      );
                    }}
                  />
                  {names.get(key)}
                </span>
                <span>
                  <span className="sr-only">{t("当前 ", "Current ", "當前 ", "현재 ", "現在値 ")}</span>
                  {before}
                </span>
                <strong>
                  <span className="sr-only">{t("选用值 ", "Source ", "選用值 ", "적용값 ", "適用値 ")}</span>
                  {after}
                </strong>
              </label>
            ))}
          </div>
        ) : (
          <div className="rp-empty" role="status">
            {!source
              ? t("请改选其他配方。", "Choose another recipe.", "請改選其他配方。", "다른 설정을 선택하세요.", "別のレシピを選んでください。")
              : t("没有可沿用的差异。", "No differences to apply.", "沒有可沿用的差異。", "재사용할 차이가 없습니다.", "再利用できる差分はありません。")}
          </div>
        )}
        <div className="rp-actions">
          <button type="button" className="mw-action" onClick={close}>
            {t("取消", "Cancel", "取消", "취소", "キャンセル")}
          </button>
          <button
            type="button"
            className="mw-primary"
            onClick={apply}
            disabled={!selected.length || !!invalid.length}
          >
            {t("应用所选", "Apply selected", "應用所選", "선택 적용", "選択を適用")} · {selected.length}
          </button>
        </div>
      </div>
      {!reviewing && (
        <>
          <div className="rp-grid" onChange={() => setNotice("")}>
            {groups[group].fields.map((field) => (
              <RecipeNumber key={field.key} {...{ field, editor, updateRecipeNumber, showHelp }} />
            ))}
          </div>
          <div role="status" className="rp-status">
            {restorable.length > 0 ? (
              <>
                <span>
                  <StudioIcon name="check" size={15} />
                  {t(
                    "已沿用 " + restorable.length + " 项参数",
                    "Applied " + restorable.length + (restorable.length === 1 ? " parameter" : " parameters"),
                    "已套用 " + restorable.length + " 項參數",
                    "매개변수 " + restorable.length + "개 적용됨",
                    restorable.length + " 項目の設定を適用しました",
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setRecipeForm((current) => updateRecipeNumbers(current, restorable, true));
                    setHistory([]);
                    setNotice(t("已撤销沿用的参数。", "Parameter changes undone.", "已撤銷沿用的參數。", "변경을 되돌렸습니다.", "変更を元に戻しました。"));
                    toggle.current?.focus({ preventScroll: true });
                  }}
                >
                  <StudioIcon name="undo" size={15} />
                  {t("撤销", "Undo", "撤銷", "실행 취소", "元に戻す")}
                </button>
              </>
            ) : (
              notice
            )}
          </div>
        </>
      )}
    </section>
  );
}
