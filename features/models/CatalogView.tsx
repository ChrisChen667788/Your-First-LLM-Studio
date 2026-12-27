"use client";

import { useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { labels } from "./catalog-labels";
import {
  catalogExample,
  readCatalog,
  replaceCatalog,
  undoCatalog,
  type CatalogSession,
  type Side,
} from "./catalog-view";
import { CatalogRows } from "./CatalogRows";
import css from "./CatalogView.module.css";

// /v1/models identifies the wire format, not the provider behind it.
const format = { ollama: "Ollama", lmstudio: "LM Studio", openai: "/v1/models" };

function Session() {
  const t = useInterfaceText();
  const l = labels(t);
  const [session, setSession] = useState<CatalogSession>({ current: {} });
  const [revision, setRevision] = useState(0);
  const [problem, setProblem] = useState<keyof typeof l.problem>();
  const [pending, setPending] = useState<Side>();
  const [cancelled, setCancelled] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  function reset() {
    active.current?.abort();
    active.current = null;
    setPending(undefined);
    setProblem(undefined);
    setCancelled(false);
  }
  function update(next: CatalogSession) {
    reset();
    setSession(next);
    setRevision((n) => n + 1);
  }
  async function load(file: File, side: Side) {
    reset();
    const job = new AbortController();
    active.current = job;
    setPending(side);
    try {
      const result = await readCatalog(file, job.signal);
      if (job.signal.aborted) return;
      if (result.ok) update(replaceCatalog(session, side, result.catalog));
      else setProblem(result.problem);
    } catch {
      if (!job.signal.aborted) setProblem("invalid");
    } finally {
      if (active.current === job) {
        setPending(undefined);
        active.current = null;
      }
    }
  }

  const { before, after, example } = session.current;
  return (
    <div className={css.group}>
      <p>
        {t(
          "分别选择更新前后的目录 JSON。只在本页读取，收起即清空。",
          "Choose the catalog JSON before and after an update. Files stay in this page. Closing the panel clears them.",
          "分別選擇更新前後的目錄 JSON。僅在本頁讀取，收合即清空。",
          "변경 전후의 목록 JSON을 선택하세요. 이 페이지에서만 읽고 접으면 지웁니다.",
          "更新前後の一覧 JSON を選択します。この画面内だけで読み込み、閉じると消去します。",
        )}
      </p>
      <p>
        Ollama <code>/api/tags</code> · LM Studio <code>/api/v1/models</code> · <code>/v1/models</code> · 1 MiB ·{" "}
        {t(
          "每份最多 1,000 条",
          "Up to 1,000 entries each",
          "每份最多 1,000 筆",
          "목록당 최대 1,000개",
          "各一覧 1,000 件まで",
        )}
      </p>
      <div className={css.fields}>
        {(["before", "after"] as const).map((side) => {
          const catalog = session.current[side];
          return (
            <div key={side}>
              <label className={`analysis-action ${css.action}`}>
                <StudioIcon name="restore" size={15} />
                {catalog
                  ? t("替换", "Replace", "替換", "교체", "差し替え")
                  : t("载入", "Load", "載入", "불러오기", "読み込む")}{" "}
                · {l[side]}
                <input
                  type="file"
                  className="sr-only"
                  data-catalog-input={side}
                  accept=".json,application/json"
                  disabled={!!pending}
                  onChange={(e) => {
                    const file = e.currentTarget.files?.[0];
                    e.currentTarget.value = "";
                    if (file) void load(file, side);
                  }}
                />
              </label>
              {catalog && (
                <span role="status" data-count={side}>
                  {l[side]} · {format[catalog.kind]} · {catalog.rows.length}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div className={css.wrap}>
        <button
          type="button"
          className="analysis-action"
          data-catalog-example=""
          disabled={!!example || !!pending}
          onClick={() => update({ current: catalogExample(), previous: session.current })}
        >
          {t("查看标签变化示例", "Try a tag change", "查看標籤變更範例", "태그 변경 예시", "タグ変更の例")}
        </button>
        <button
          type="button"
          className="analysis-action"
          data-catalog-undo=""
          disabled={!session.previous || !!pending}
          onClick={() => update(undoCatalog(session))}
        >
          {t("撤销上次载入", "Undo last load", "復原上次載入", "마지막 불러오기 취소", "直前の読込を取り消す")}
        </button>
        <button
          type="button"
          className="analysis-action"
          data-catalog-clear=""
          disabled={!session.previous && !before && !after && !problem && !pending && !cancelled}
          onClick={() => update({ current: {} })}
        >
          {t("清空", "Clear all", "全部清空", "모두 지우기", "すべて消去")}
        </button>
        {pending && (
          <button
            type="button"
            className="analysis-action"
            data-cancel-catalog=""
            onClick={() => {
              reset();
              setCancelled(true);
            }}
          >
            {t("取消读取", "Cancel read", "取消讀取", "읽기 취소", "読込を中止")} · {l[pending]}
          </button>
        )}
      </div>
      {problem && (
        <p role="alert">
          {l.problem[problem]}{" "}
          {t(
            "原选择未变。",
            "Selections are unchanged.",
            "原選擇未變。",
            "기존 선택을 유지합니다.",
            "選択は変更されていません。",
          )}
        </p>
      )}
      {cancelled && (
        <p role="status">
          {t("已取消读取。", "Read cancelled.", "已取消讀取。", "읽기를 취소했습니다.", "読込を取り消しました。")}
        </p>
      )}
      {example && (
        <p data-example="" role="status">
          <strong>{t("演示数据", "Example data", "示範資料", "예시 데이터", "サンプルデータ")}</strong> ·{" "}
          {t(
            "载入自己的文件会移除两份示例。",
            "Loading your own file replaces both examples.",
            "載入自己的檔案會移除兩份範例。",
            "파일을 불러오면 두 예시를 모두 제거합니다.",
            "ファイルを読み込むと両方の例が消えます。",
          )}
        </p>
      )}
      {before && after && (
        <>
          <p data-catalog-scope="">
            {t(
              "两份目录只显示服务声明。即使摘要相同，也请用这次推理的加载记录确认实际文件和量化。仅凭选中变体无法确认。",
              "Catalogs report what the service lists. Even when digests match, check the load record for this run to verify the file and quantization. The selected variant alone cannot confirm either.",
              "兩份目錄只顯示服務聲明。即使摘要相同，也請用這次推論的載入記錄確認實際檔案和量化。僅憑選取的變體無法確認。",
              "목록은 서비스가 보고한 정보입니다. 다이제스트가 같아도 이번 추론의 로드 기록에서 실제 파일과 양자화를 확인하세요. 선택한 변형만으로는 알 수 없습니다.",
              "一覧はサービスの申告値です。ダイジェストが同じでも、今回の推論の読み込み記録で実際のファイルと量子化を確認してください。選択中のバリアントだけでは判断できません。",
            )}
          </p>
          {before.kind !== after.kind ? (
            <p role="alert">
              {t(
                "来源格式不同，请更换一份以便配对。",
                "Sources differ. Replace one file to match the other format.",
                "來源格式不同，請更換一份以便配對。",
                "같은 형식의 파일로 교체하세요.",
                "形式が異なります。同じ形式のファイルに差し替えてください。",
              )}
            </p>
          ) : (
            <div hidden={!!pending} className={css.comparison}>
              <CatalogRows key={revision} before={before} after={after} example={example} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
export function CatalogView() {
  const [open, setOpen] = useState(false);
  const t = useInterfaceText();
  return (
    <details
      id="model-catalog-history"
      className={`analysis-pane ${css.pane}`}
      data-catalog-view=""
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <span className="analysis-title">
          <StudioIcon name="models" size={16} />
          {t(
            "核对更新前后的模型目录",
            "Compare model catalogs across updates",
            "核對更新前後的模型目錄",
            "변경 전후 모델 목록 비교",
            "更新前後のモデル一覧を比較",
          )}
        </span>
      </summary>
      {open && <Session />}
    </details>
  );
}
