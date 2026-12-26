"use client";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useState } from "react";

export function UpgradePaste({
  apply,
  editing,
}: {
  apply: (raw: string, mode: "single" | "lines", singleSource?: string) => Promise<boolean>;
  editing: (active: boolean) => void;
}) {
  const ui = useInterfaceText();
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [multi, setMulti] = useState(false);
  const [reading, setReading] = useState(false);
  return (
    <details className="rounded-xl border border-cyan-300/25 p-4 text-sm">
      <summary className="cursor-pointer text-cyan-200">{ui("粘贴自己的任务 · 一题或批量导入", "Paste one task or a list", "貼上自己的任務 · 一題或批量匯入", "직접 붙여넣기 · 한 문제 또는 일괄 가져오기", "課題を貼り付ける · 1問または一括")}</summary>
      <p className="my-3 text-slate-300">
        {ui("只在本页解析。请先去掉真实姓名、联系方式和凭据，自动检查可能漏检。导入后默认按已见材料处理。", "Parsed on this page. Remove names, contact details and credentials first. Automatic checks can miss them. Imported tasks count as previously seen by default.", "只在本頁解析。請先去掉真實姓名、聯繫方式和憑據，自動檢查可能漏檢。匯入後預設按已見材料處理。", "이 페이지에서만 처리합니다. 자동 검사에 누락될 수 있으므로 이름, 연락처, 인증 정보를 먼저 제거하세요. 기본적으로 기존 자료로 처리됩니다.", "このページ内でのみ処理します。自動検出には限界があるため、氏名、連絡先、認証情報は先に削除してください。既定で既出扱いになります。")}
      </p>
      <label>
        <input
          type="checkbox"
          checked={multi}
          disabled={reading}
          onChange={(e) => setMulti(e.target.checked)}
        />{" "}
        {ui("每行一题，支持从表格复制", "One task per line, including pasted spreadsheet rows", "每行一題，支持從表格複製", "한 줄에 한 문제, 표에서 복사 가능", "1行に1問、表からコピー可能")}
      </label>
      {multi && (
        <p className="my-2">
          {ui("按 Tab 分列，依次为题目、场景、来源组、必过（是/否或 yes/no）。后三列可省略。同份材料填同一组，空组不计独立来源。", "Separate the prompt, scenario, source group and required flag (yes/no) with tabs. Only the prompt is required. Group tasks from one source together. Blank groups do not count as independent sources.", "按 Tab 分列，依次為題目、場景、來源組、必過（是/否或 yes/no）。後三列可省略。同份材料填同一組，空組不計獨立來源。", "탭으로 문제, 시나리오, 출처 그룹, 필수 여부(yes/no)를 구분하세요. 뒤 세 열은 선택입니다. 같은 자료는 같은 그룹을 사용하며 빈 그룹은 독립 출처로 세지 않습니다.", "タブ区切りで課題、場面、出典グループ、必須（yes/no）の順です。後ろの3列は省略できます。同じ資料には同じグループを使い、空欄は独立した出典に含めません。")}
        </p>
      )}
      {!multi && <label className="mt-2 block">{ui("来源组（可选）", "Source group (optional)", "來源組（可選）", "출처 그룹(선택)", "出典グループ（任意）")}
        <input className="ml-2 max-w-full rounded bg-slate-950 px-2 py-1" value={source} maxLength={120}
          disabled={reading} onChange={e => setSource(e.target.value)} placeholder={ui("例如 会议01", "e.g. Meeting01", "例如 會議01", "예: 회의01", "例 会議01")} />
        <span className="mt-1 block text-xs text-slate-300">{ui("同一材料用同一组。留空不计入独立来源或双次复用验证。", "Use the same group for the same material. Ungrouped tasks do not count as independent sources or verified reuse.", "同一材料用同一組。留空不計入獨立來源或雙次復用驗證。", "같은 자료는 같은 그룹을 사용하세요. 비워 두면 독립 출처나 2회 재사용 검증에 포함되지 않습니다.", "同じ資料は同じグループにします。空欄は独立した出典や2回の再利用確認には含めません。")}</span>
      </label>}
      <textarea
        aria-label={ui("粘贴任务", "Paste tasks", "貼上任務", "문제 붙여넣기", "課題を貼り付け")}
        dir="auto"
        rows={5}
        disabled={reading}
        className="my-3 block w-full rounded-lg bg-slate-950 p-3"
        placeholder={
          multi
            ? ui("请提取会议决定\t会议整理\t会议01\t是", "List decisions\tMeetings\tMeeting01\tyes", "請提取會議決定\t會議整理\t會議01\t是", "회의 결정 사항 추출\t회의록\t회의01\tyes", "会議の決定事項を抽出\t議事録\t会議01\tyes")
            : ui("可粘贴带换行的一道题，例如一段代码或一份会议记录。", "Paste a task in any language. You can include line breaks, code or meeting notes.", "可貼上帶換行的一道題，例如一段代碼或一份會議記錄。", "코드나 회의록 등 줄바꿈이 있는 문제도 붙여넣을 수 있습니다.", "コードや議事録など改行を含む1問も貼り付けられます。")
        }
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          editing(!!e.target.value.trim());
        }}
      />
      <button
        type="button"
        className="rounded-lg bg-cyan-200 px-4 py-2 text-slate-950 disabled:opacity-50"
        disabled={!text.trim() || reading}
        onClick={async () => {
          setReading(true);
          try {
            if (await apply(text, multi ? "lines" : "single", source)) {
              setText(""); setSource("");
              editing(false);
            }
          } finally {
            setReading(false);
          }
        }}
      >
        {ui("检查并使用这些题", "Check and use tasks", "檢查並使用這些題", "문제 확인 후 사용", "課題を確認して使用")}
      </button>
      {text && (
        <button
          type="button"
          disabled={reading}
          className="ml-4 text-cyan-200"
          onClick={() => {
            setText(""); setSource("");
            editing(false);
          }}
        >
          {ui("放弃粘贴", "Discard pasted text", "放棄貼上", "붙여넣기 취소", "貼り付けを破棄")}
        </button>
      )}
    </details>
  );
}
