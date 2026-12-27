"use client";

import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { TaskCheckPanel } from "./TaskCheckPanel";
import { blankFields, inspectDraft } from "./task-review";
import { sampleText } from "./starter-template";
import { readLocalTaskFile, TaskInputError, type TaskFormat } from "./task-input";
import type { UpgradePack } from "./upgrade-planner";

const ConversationImport = lazy(() => import("./ConversationImport"));
const field = "block w-full min-w-0 max-w-full rounded-lg border border-[var(--control)] bg-[var(--paper)] p-2 text-sm";

export function UpgradePaste({ apply, editing, busy }: {
  apply: (raw: string, mode: "json") => Promise<boolean>;
  editing: (active: boolean) => void;
  busy: boolean;
}) {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const [text, setText] = useState("");
  const [fields, setFields] = useState(blankFields);
  const [mode, setMode] = useState<TaskFormat>("single");
  const [reading, setReading] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [failed, setFailed] = useState<TaskInputError>();
  const [pack, setPack] = useState<UpgradePack>();
  const input = useRef<HTMLTextAreaElement>(null);
  const editor = useRef<HTMLDetailsElement>(null);
  const review = useRef<HTMLDivElement>(null);
  const version = useRef(0);
  const locked = reading || busy;
  const hasFields = !!(fields.source || fields.scenario || fields.critical);
  const dirty = !!text.trim() || hasFields;
  const ok = t("检查并使用这些题", "Check and use tasks", "檢查並使用這些題", "문제 확인 후 사용", "課題を確認して使用");
  const single = t("一题，可跨多行", "One multiline task", "一題，可跨多行", "여러 줄의 문제 하나", "複数行の1問");
  const byLine = t("每行一题", "One task per line", "每行一題", "한 줄에 한 문제", "1行に1問");

  useEffect(() => {
    if (pack) review.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [pack]);
  useEffect(() => () => { ++version.current; }, []);

  function clearError() { setFailed(undefined); setDiscard(false); }
  function reset() {
    clearError(); setText(""); setFields(blankFields); setPack(undefined);
    editing(false);
  }
  function problem(error: unknown) {
    setFailed(error instanceof TaskInputError ? error : new TaskInputError(
      t("无法读取，请核对格式后重试。", "Check the format and retry.", "無法讀取，請核對格式。", "형식을 확인한 뒤 다시 시도하세요.", "形式を確認し再試行してください。")));
  }
  async function read(file: File) {
    const token = ++version.current;
    clearError(); setReading(true); editing(true);
    try {
      const result = await readLocalTaskFile(file, locale);
      if (token !== version.current) return;
      setMode(result.mode);
      setText(result.text);
      const active = !!result.text.trim();
      editing(active);
      if (active) setPack(inspectDraft(result.text, result.mode, blankFields, locale));
      else throw new TaskInputError(t("文件为空。", "Empty file.", "檔案空白。", "빈 파일입니다.", "ファイルが空です。"));
    } catch (error) {
      if (token === version.current) { editing(true); problem(error); }
    } finally { if (token === version.current) setReading(false); }
  }
  function inspect() {
    clearError();
    try { return inspectDraft(text, mode, fields, locale); }
    catch (error) { problem(error); }
  }
  async function accept(checked?: UpgradePack) {
    if (!checked || locked) return;
    setReading(true);
    try {
      if (await apply(JSON.stringify(checked), "json")) {
        reset(); document.getElementById("upgrade-tasks")?.focus();
      }
    } catch (error) { problem(error); }
    finally { setReading(false); }
  }
  function locate(n: number) {
    const el = input.current;
    if (!el) return;
    const lines = el.value.split("\n");
    const offset = lines.slice(0,n-1).reduce((total,line)=>total+line.length+1,0);
    el.focus(); el.setSelectionRange(offset,offset+(lines[n-1]?.length ?? 0));
    // Browsers differ in whether setSelectionRange scrolls a wrapped textarea.
    el.scrollTop = Math.max(0,(n-2)*parseFloat(getComputedStyle(el).lineHeight));
  }
  function reviewConversation(incoming: UpgradePack) {
    if (locked || dirty || text || pack || !editor.current) return false;
    const raw = JSON.stringify(incoming);
    try {
      const checked = inspectDraft(raw, "json", blankFields, locale);
      clearError();
      setMode("json");
      setText(raw);
      setPack(checked);
      editing(true);
      editor.current.open = true;
      return true;
    } catch { return false; }
  }
  return <>
  {!pack && <Suspense fallback={null}>
    <ConversationImport busy={locked} draft={dirty || !!text} handoff={reviewConversation} />
  </Suspense>}
  <details ref={editor} data-task-editor="" className="min-w-0 rounded-xl border border-cyan-300/25 p-4 text-sm">
    <summary className="cursor-pointer text-cyan-200">{t("粘贴自己的任务 · 一题或批量导入", "Paste one task or a list", "貼上自己的任務 · 一題或批量匯入", "직접 붙여넣기 · 한 문제 또는 일괄 가져오기", "課題を貼り付ける · 1問または一括")}</summary>
    <p className="my-3 text-slate-300">
      {t("只在本页解析。请先去掉真实姓名、联系方式和凭据，自动检查可能漏检。导入后默认按已见材料处理。", "Parsed on this page. Remove names, contact details and credentials first. Automatic checks can miss them. Imported tasks count as previously seen by default.", "只在本頁解析。請先去掉真實姓名、聯繫方式和憑據，自動檢查可能漏檢。匯入後預設按已見材料處理。", "이 페이지에서만 처리합니다. 자동 검사에 누락될 수 있으므로 이름, 연락처, 인증 정보를 먼저 제거하세요. 기본적으로 기존 자료로 처리됩니다.", "このページ内でのみ処理します。自動検出には限界があるため、氏名、連絡先、認証情報は先に削除してください。既定で既出扱いになります。")}
    </p>
    <div hidden={!!pack} className="space-y-3">
      <label className="block">{t("输入格式", "Input format", "輸入格式", "입력 형식", "入力形式")}
        <select className={field} value={mode} disabled={locked || hasFields} onChange={e => { clearError(); setMode(e.target.value as TaskFormat); editing(dirty); }}>
          <option value="single">{single}</option><option value="lines">{byLine} · TSV / TXT</option>
          <option value="csv">CSV</option><option value="jsonl">{byLine} · JSONL</option><option value="json">JSON</option>
        </select>
      </label>
      {hasFields && <button type="button" className="analysis-action" disabled={locked} onClick={() => {
        clearError(); setFields(blankFields); editing(!!text.trim());
      }}>{t("清除附加设置后切换格式", "Clear task options to switch format", "清除附加設定後切換格式", "문제 설정을 지우고 형식 변경", "課題設定を消去して形式を切替")}</button>}
      {mode === "lines" && <p className="analysis-note">{t("按 Tab 分列。题目必填，可附加场景、来源组、必过（是/否），不含表头。","Use tabs and no header. Prompt first, then optional scenario, source group and required (yes/no).","以 Tab 分欄，不含標頭。題目必填，可附加場景、來源組、必過（是/否）。","탭으로 구분하고 헤더를 제외하세요. 문제 뒤에 시나리오, 출처 그룹, 필수 여부(예/아니요)를 추가할 수 있습니다.","見出しなしでタブ区切り。課題の後に場面・出典グループ・必須（はい/いいえ）を追加できます。")}</p>}
      {mode==="csv" && <p className="analysis-note">{t("首行为表头，需含 prompt。", "Start with a header including prompt.", "首行標頭需含 prompt。","첫 줄 헤더에 prompt를 포함하세요.","先頭行の見出しに prompt を含めてください。")} <code className="break-all">prompt,scenario,sourceGroupId,critical</code></p>}
      {mode==="jsonl" && <p className="analysis-note">{t("每行一个 JSON 对象，至少含 prompt。","One JSON object per line. A prompt is required.","每行一個 JSON 物件，至少含 prompt。","한 줄에 prompt가 있는 JSON 객체 하나씩 입력하세요.","各行に prompt を含む JSON オブジェクトを入力します。")}</p>}
      {mode==="single" && <>
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          <label>{t("来源组（可选）", "Source group (optional)", "來源組（可選）", "출처 그룹(선택)", "出典グループ（任意）")}
            <input className={field} value={fields.source} maxLength={120} autoComplete="off" disabled={locked} onChange={e => {
              clearError(); setFields({...fields, source:e.target.value}); editing(!!(text.trim() || fields.scenario || e.target.value || fields.critical));
            }} />
          </label>
          <label>{t("场景（可选）", "Scenario (optional)", "場景（可選）", "시나리오(선택)", "場面（任意）")}
            <input className={field} value={fields.scenario} maxLength={120} autoComplete="off" disabled={locked} onChange={e => {
              clearError(); setFields({...fields, scenario:e.target.value}); editing(!!(text.trim() || fields.source || e.target.value || fields.critical));
            }} />
          </label>
        </div>
        <p className="analysis-note">{t("同一材料用同一组。留空不计独立来源。", "Use one group per source. Blank groups do not count as independent sources.", "同一材料用同一組。留空不計獨立來源。", "같은 자료는 같은 그룹에 넣으세요. 빈 그룹은 독립 출처에서 제외됩니다.", "同じ資料は同じグループにします。空欄は独立した出典に含みません。")}</p>
        <label className="block"><input type="checkbox" checked={fields.critical} disabled={locked} onChange={e => {
          clearError(); setFields({...fields, critical:e.target.checked}); editing(!!(text.trim() || fields.source || fields.scenario || e.target.checked));
        }}/> {t("这道题必须通过", "This task must pass", "這題必須通過", "이 문제는 필수", "この課題は必須")}</label>
      </>}
      {!dirty && <div className="flex flex-wrap gap-2">
        <button type="button" disabled={locked} className="analysis-action" onClick={() => {
          clearError(); setText(sampleText(mode, locale)); editing(true); input.current?.focus();
        }}>{t("填入格式示例", "Insert example", "填入格式範例", "예시 삽입", "入力例を挿入")}</button>
        <LocalFilePicker label={t("从文件预览", "Preview file", "從檔案預覽", "파일 미리보기", "ファイルをプレビュー")} disabled={locked}
          accept=".csv,.tsv,.txt,.jsonl,.ndjson,.json,application/json" onFiles={files => read(files[0])}/>
        {reading && <button type="button" className="analysis-action" onClick={() => { ++version.current; setReading(false); editing(false); }}>{t("取消读取","Cancel read","取消讀取","읽기 취소","読み込みを中止")}</button>}
      </div>}
      <textarea ref={input} aria-label={t("粘贴任务", "Paste tasks", "貼上任務", "문제 붙여넣기", "課題を貼り付け")}
        dir="auto" rows={5} disabled={locked} spellCheck={false} autoComplete="off" className={field}
        value={text} onChange={e => {
          clearError(); setText(e.target.value); editing(!!e.target.value.trim() || hasFields);
        }}/>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="analysis-action" disabled={!text.trim() || locked} onClick={() => setPack(inspect())}>
          {t("预览并选题","Preview and select","預覽並選題","미리보기 및 선택","プレビューして選択")}
        </button>
        <button type="button" className="analysis-action" disabled={!text.trim() || locked} onClick={() => accept(inspect())}>{ok}</button>
        {(dirty || failed) && (discard ? <>
          <button type="button" disabled={locked} className="analysis-action" onClick={() => {reset(); input.current?.focus();}}>{t("确认清空草稿","Clear draft","確認清空草稿","초안 삭제","下書きを消去")}</button>
          <button type="button" disabled={locked} className="analysis-action" onClick={() => setDiscard(false)}>{t("保留草稿","Keep draft","保留草稿","초안 유지","下書きを残す")}</button>
        </> : <button type="button" disabled={locked} className="analysis-action" onClick={() => setDiscard(true)}>
          {t("放弃粘贴", "Discard pasted text", "放棄貼上", "붙여넣기 취소", "貼り付けを破棄")}
        </button>)}
      </div>
    </div>
    {failed && <div role="alert" className="mt-2">{failed.message} {failed.line && <button type="button" className="analysis-action" onClick={() => locate(failed.line!)}>{t("定位此行", "Go to line", "定位此行", "행으로 이동", "該当行へ")}</button>}</div>}
    <div ref={review}>{pack && <TaskCheckPanel pack={pack} onChoose={accept} busy={locked} back={edited => {
      if (edited) {
        setFields(blankFields);
        setMode("json");
        setText(JSON.stringify(edited));
        editing(true);
      }
      setPack(undefined);
      requestAnimationFrame(() => input.current?.focus());
    }}/>}</div>
  </details>
  </>;
}
