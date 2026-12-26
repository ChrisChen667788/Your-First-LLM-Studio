"use client";
import { useRef, useState } from "react";
import { LOCALE_LABELS, useInterfaceText, useLocale } from "./LocaleProvider";
import { LocalFilePicker } from "./LocalFilePicker";
import { StudioIcon } from "./StudioIcon";
import {
  changePreferences,
  currentPreferences,
  exportPreferences,
  maxPreferenceBytes,
  parsePreferences,
  preferenceKeys,
  type Preferences,
} from "./portable-preferences";
import type { Dock } from "./workspace-sizing";

type Review = { before: Preferences; after: Preferences; applied: boolean };
type Problem = "file" | "storage" | "changed" | "partial";

export function WorkspaceTransfer() {
  const ui = useInterfaceText();
  const { locale } = useLocale();
  const [review, setReview] = useState<Review>();
  const [problem, setProblem] = useState<Problem>();
  const [undone, setUndone] = useState(false);
  const [reading, setReading] = useState(false);
  const focus = useRef<HTMLDivElement>(null);
  const pick = useRef<HTMLDivElement>(null);
  const problems = {
    file: ui(
      "请选择从这里导出的工作区 JSON（最多 8 KiB）。评测归档请在上方打开。",
      "Choose a workspace JSON exported here (up to 8 KiB). Open comparison archives above.",
      "請選擇在此匯出的工作區 JSON（最多 8 KiB）。評測封存檔請在上方開啟。",
      "여기서 내보낸 작업 공간 JSON(최대 8 KiB)을 선택하세요. 평가 파일은 위에서 여세요.",
      "ここで出力した設定 JSON（8 KiB 以下）を選択してください。評価アーカイブは上で開きます。",
    ),
    storage: ui(
      "无法读写设置。请检查浏览器的站点存储权限和剩余空间。",
      "Cannot access preferences. Check site storage permissions and free space.",
      "無法讀寫設定。請檢查瀏覽器的網站儲存權限與可用空間。",
      "설정에 접근할 수 없습니다. 사이트 저장 권한과 여유 공간을 확인하세요.",
      "設定にアクセスできません。サイトの保存権限と空き容量を確認してください。",
    ),
    changed: ui(
      "其他窗口更改了设置。请重新选择文件核对差异。",
      "Settings changed in another window. Choose the file again to review changes.",
      "其他視窗已變更設定。請重新選取檔案核對差異。",
      "다른 창에서 설정이 변경되었습니다. 파일을 다시 선택하세요.",
      "別のウインドウで設定が変わりました。ファイルを選択し直してください。",
    ),
    partial: ui(
      "部分设置未能还原。请检查站点存储权限后重新导入备份。",
      "Some settings could not be restored. Check site storage and import your backup again.",
      "部分設定未能還原。請檢查網站儲存權限並重新匯入備份。",
      "일부 설정을 복원하지 못했습니다. 저장 권한을 확인하고 백업을 다시 가져오세요.",
      "一部の設定を復元できませんでした。保存権限を確認しバックアップを再度読み込んでください。",
    ),
  };
  const labels: Record<keyof Preferences, string> = {
    "agent-ui-locale": ui("界面语言", "Language", "介面語言", "언어", "言語"),
    "studio.appearance": ui("外观", "Appearance", "外觀", "화면 모드", "外観"),
    "studio.sidebar": ui("侧栏", "Sidebar", "側邊欄", "사이드바", "サイドバー"),
    "studio.sidebar.width": ui("侧栏宽度", "Sidebar width", "側邊欄寬度", "사이드바 너비", "サイドバー幅"),
    "studio.chat.folded": ui("会话列表", "Chat list", "對話清單", "대화 목록", "会話一覧"),
    "studio.density.events": ui("事件行距", "Event rows", "事件行距", "이벤트 행", "イベント行"),
    "studio.density.models": ui("模型行距", "Model rows", "模型行距", "모델 행", "モデル行"),
    "studio.density.windows": ui("窗口行距", "Window rows", "視窗行距", "창 행", "ウインドウ行"),
    "studio.dock.v1.chat": ui("对话布局", "Chat layout", "對話配置", "대화 레이아웃", "チャット配置"),
    "studio.dock.v1.compare": ui("对比布局", "Comparison layout", "比較配置", "비교 레이아웃", "比較配置"),
    "studio.dock.v1.retrieval": ui("检索布局", "Search layout", "檢索配置", "검색 레이아웃", "検索配置"),
    "studio.dock.v1.workflow": ui("工作流布局", "Workflow layout", "工作流程配置", "워크플로 레이아웃", "ワークフロー配置"),
    "studio.dock.v1.draft": ui("编辑器布局", "Editor layout", "編輯器配置", "편집기 레이아웃", "エディター配置"),
  };
  const folded = ui("收起", "Collapsed", "收合", "접힘", "折りたたみ");
  const auto = ui("自动", "Auto", "自動", "자동", "自動");
  const valueNames: Record<string, string> = {
    ...LOCALE_LABELS,
    auto,
    "1": folded,
    light: ui("浅色", "Light", "淺色", "라이트", "ライト"),
    dark: ui("深色", "Dark", "深色", "다크", "ダーク"),
    wide: ui("展开", "Expanded", "展開", "펼침", "展開"),
    normal: ui("标准", "Standard", "標準", "표준", "標準"),
    compact: ui("紧凑", "Compact", "精簡", "좁게", "コンパクト"),
  };
  function describe(value: string | null) {
    if (value === null) return ui("默认", "Default", "預設", "기본값", "既定");
    if (!value.startsWith("{")) return valueNames[value] ?? value + " px";
    const dock: Dock = JSON.parse(value);
    return [
      dock.width ? dock.width + " px" : dock.preset ? ui("详情优先", "Details", "詳細優先", "상세 우선", "詳細優先") : auto,
      dock.flip && ui("换边", "Swapped", "換邊", "좌우 전환", "左右入替"),
      dock.folded && folded,
      dock.paletteWidth && dock.paletteWidth + " px",
      dock.paletteFolded && ui("工具栏收起", "Tools collapsed", "工具列收合", "도구 접힘", "ツールを折りたたむ"),
    ]
      .filter(Boolean)
      .join(" · ");
  }
  function download() {
    setProblem(undefined);
    try {
      const data = exportPreferences(localStorage, locale);
      const a = document.createElement("a");
      a.download = "Studio-workspace.json";
      a.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch {
      setProblem("storage");
    }
  }
  async function preview(file?: File) {
    if (!file || reading) return;
    setReading(true);
    setProblem(undefined);
    setUndone(false);
    let after: Preferences;
    try {
      if (file.size > maxPreferenceBytes) throw new Error();
      after = parsePreferences(await file.text());
    } catch {
      setProblem("file");
      return;
    } finally {
      setReading(false);
    }
    try {
      setReview({ before: currentPreferences(localStorage), after, applied: false });
      requestAnimationFrame(() => focus.current?.focus());
    } catch {
      setProblem("storage");
    }
  }
  function dismiss() {
    setReview(undefined);
    setProblem(undefined);
    requestAnimationFrame(() => pick.current?.querySelector("input")?.focus());
  }
  function commit({ before, after, applied }: Review) {
    try {
      if (applied) changePreferences(localStorage, after, before);
      else changePreferences(localStorage, before, after);
      setProblem(undefined);
      if (applied) {
        dismiss();
        setUndone(true);
      } else {
        setReview({ before, after, applied: true });
        requestAnimationFrame(() => focus.current?.focus());
      }
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      setProblem(code === "changed" || code === "partial" ? code : "storage");
    }
  }
  const diff = review ? preferenceKeys.filter((key) => review.before[key] !== review.after[key]) : [];
  return (
    <section className="ws-transfer" aria-labelledby="ws-transfer-title">
      <div className="ws-transfer-head">
        <StudioIcon name="panel" size={21} />
        <div>
          <h2 id="ws-transfer-title">
            {ui("工作区设置", "Workspace settings", "工作區設定", "작업 공간 설정", "ワークスペース設定")}
          </h2>
          <p>
            {ui(
              "迁移语言、外观、表格密度和分栏布局。仅在浏览器内处理，不含题目、模型和密钥。",
              "Move language, appearance, row density and panel layouts. Processed in this browser only. No tasks, models or keys.",
              "移轉語言、外觀、表格密度與分欄配置。僅在瀏覽器內處理，不含題目、模型與金鑰。",
              "언어, 화면 모드, 행 간격, 패널 배치를 옮깁니다. 브라우저에서만 처리하며 문제, 모델, 키는 포함하지 않습니다.",
              "言語、外観、行間、パネル配置を移行します。ブラウザ内で処理し、問題、モデル、キーは含みません。",
            )}
          </p>
        </div>
      </div>
      {!review && (
        <div ref={pick} className="ws-transfer-actions">
          <button type="button" onClick={download}>
            <StudioIcon name="arrowDown" size={16} />
            {ui("导出设置", "Export settings", "匯出設定", "설정 내보내기", "設定を書き出す")}
          </button>
          <LocalFilePicker
            disabled={reading}
            label={ui("预览设置文件", "Preview settings", "預覽設定檔", "설정 미리보기", "設定をプレビュー")}
            onFiles={(files) => preview(files[0])}
          />
        </div>
      )}
      {review && (
        <div className="ws-transfer-review" tabIndex={-1} ref={focus} aria-labelledby="ws-review-status" role="group">
          <strong id="ws-review-status" role="status">
            {review.applied
              ? ui(
                  "已保存。刷新后生效，刷新前可以撤销。",
                  "Saved. Reload to apply, or undo before reloading.",
                  "已儲存。重新整理後生效，之前可以復原。",
                  "저장했습니다. 새로 고치면 적용되며 그전에 취소할 수 있습니다.",
                  "保存しました。再読み込みで反映され、それまでは元に戻せます。",
                )
              : diff.length
                ? ui("核对更改", "Review changes", "核對變更", "변경 사항 확인", "変更を確認") + " · " + diff.length
                : ui("与当前设置一致", "Already up to date", "與目前設定一致", "현재 설정과 동일합니다", "現在の設定と同じです")}
          </strong>
          {!review.applied && !!diff.length && (
            <dl>
              {diff.map((key) => (
                <div key={key}>
                  <dt>{labels[key]}</dt>
                  <dd>
                    {describe(review.before[key])}
                    <span aria-hidden> → </span>
                    <span className="sr-only">{ui("改为", "to", "改為", "다음으로 변경", "変更後")}</span>
                    <b>{describe(review.after[key])}</b>
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <div className="ws-transfer-actions">
            {review.applied && (
              <button type="button" className="studio-primary" onClick={() => location.reload()}>
                {ui("刷新页面", "Reload page", "重新整理", "새로 고침", "再読み込み")}
              </button>
            )}
            {diff.length > 0 && (
              <button type="button" className={review.applied ? "" : "studio-primary"} onClick={() => commit(review)}>
                {review.applied
                  ? ui("撤销更改", "Undo changes", "復原變更", "변경 취소", "変更を元に戻す")
                  : ui("保存更改", "Save changes", "儲存變更", "변경 저장", "変更を保存")}
              </button>
            )}
            {(!review.applied || problem === "changed" || problem === "partial") && (
              <button type="button" onClick={dismiss}>
                {ui("关闭预览", "Close preview", "關閉預覽", "미리보기 닫기", "プレビューを閉じる")}
              </button>
            )}
          </div>
        </div>
      )}
      {problem && <p role="alert">{problems[problem]}</p>}
      {undone && (
        <p role="status">
          {ui(
            "已还原之前的设置。",
            "Previous settings restored.",
            "已還原先前的設定。",
            "이전 설정으로 복원했습니다.",
            "以前の設定に戻しました。",
          )}
        </p>
      )}
    </section>
  );
}
