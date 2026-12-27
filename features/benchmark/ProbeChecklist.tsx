"use client";

import { useReducer, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { ProbeReport } from "./json-probe";
import { loadSums } from "./local-load";
import {
  checklistBytes, checklistDiff, checklistFile, checklistReducer, checklistRows, emptyChecklist, parseChecklist,
} from "./probe-checklist";
import css from "./ProbeChecklist.module.css";
import pane from "./DeviceInsight.module.css";

const numbers = (ids:number[]) => ids.map(id=>"#"+id).join(", ") || "—";

// JsonProbe mounts one instance for each eligible pair of parsed reports.
export function ProbeChecklist({first,second}:{first:ProbeReport;second:ProbeReport}) {
  const t = useInterfaceText();
  const [state,dispatch] = useReducer(checklistReducer,emptyChecklist);
  const { confirmed, reviewed, undo, preview } = state;
  const [saveError, setSaveError] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const ticket = useRef(0);
  const rows = checklistRows(first,second);
  if (!rows.length) return null;
  const visible = rows.filter(r=>r.candidate || confirmed.includes(r.id));
  const diff = preview?.ids && checklistDiff(confirmed,preview.ids);
  const results = {
    passed:t("通过","Passed","通過","통과","合格"),
    format:t("格式不符","Format error","格式不符","형식 오류","形式エラー"),
    value:t("数值错误","Wrong value","數值錯誤","값 오류","値が不正"),
    truncated:t("截断","Truncated","截斷","잘림","途中で切断"),
    filtered:t("被过滤","Filtered","已過濾","필터링됨","フィルターで除外"),
    empty:t("空答","Empty","空白回覆","빈 응답","空の回答"),
    stopped:t("中断","Interrupted","中斷","중단","中断"),
    missing:t("未运行","Not run","未執行","미실행","未実行"),
  };
  function label(row:typeof rows[number]) {
    const arm = row.arm==="schema" ? t("加约束","With schema","加上約束","스키마 추가","スキーマあり")
      : t("仅提示","Prompt only","僅提示","프롬프트만","指示のみ");
    return "#"+row.id+" · "+t("轮次","Round","輪次","회차","ラウンド")+" "+row.round+" · "+
      loadSums[row.task-1].join(" + ")+" · "+arm;
  }
  async function read(file:File) {
    const id = ++ticket.current;
    dispatch({type:"start",ticket:id});
    try {
      if (file.size > checklistBytes) throw Error();
      const text = new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
      dispatch({type:"settled",ticket:id,ids:parseChecklist(text,first.rounds)});
    } catch {
      dispatch({type:"settled",ticket:id});
    }
  }
  function save() {
    try {
      const blob = new Blob([JSON.stringify(checklistFile(first.rounds,confirmed))],{type:"application/json"});
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      setTimeout(()=>URL.revokeObjectURL(link.href),1500);
      link.download = "total-checklist.json";
      link.click();
      setSaveError(false);
    } catch { setSaveError(true); }
  }
  function finish(action:"merge"|"cancel"|"undo") {
    dispatch({type:action});
    input.current?.focus();
  }
  return <details className={pane.row+" "+css.root} data-probe-checklist="">
    <summary>{t("复测清单","Retest checklist","複測清單","재검사 목록","再テストリスト")} · {confirmed.length}</summary>
    <p>{t(
      "先勾选未通过或缺测的请求，再保存清单。下一次导入两份同轮数报告后，读取清单即可核对原题。",
      "Select failed or missing requests and save the list. Load it with two new reports of the same round count to revisit those tasks.",
      "先勾選未通過或缺測的請求，再儲存清單。下次匯入兩份相同輪數的報告後，讀取清單即可核對原題。",
      "실패하거나 누락된 요청을 선택해 목록을 저장하세요. 회차 수가 같은 새 보고서 두 개에서 목록을 열면 해당 문제를 다시 확인할 수 있습니다.",
      "不合格または未実行の要求を選んでリストを保存します。次回、同じラウンド数のレポート2件と一緒に読み込むと、元の設問を確認できます。")}</p>
    <div className={pane.flex}>
      <label className={"analysis-action "+css.import}>
        {t("读取清单","Load checklist","讀取清單","목록 열기","リストを読込")}
        <input ref={input} type="file" accept=".json,application/json" className="sr-only" onChange={e=>{
          const f=e.target.files?.[0];
          e.target.value="";
          if (f) void read(f);
        }}/>
      </label>
      <button className="analysis-action" type="button" data-check-save="" disabled={!confirmed.length} onClick={save}>
        {t("保存清单","Save checklist","儲存清單","목록 저장","リストを保存")}
      </button>
      {!!undo.length && <button className="analysis-action" type="button" data-check-undo="" onClick={()=>finish("undo")}>
        {t("撤销上次合并","Undo last merge","復原上次合併","마지막 병합 취소","前回の統合を取り消す")} · {undo.length}
      </button>}
    </div>
    <p className={css.note}>{t(
      "文件只含版本、轮数和已选编号。复查进度仅在当前页面保留。不会发起请求或更改评分。",
      "Only versions, round count and selected IDs are saved. Review progress stays on this page. No requests or score changes.",
      "檔案僅含版本、輪數和已選編號。複查進度只留在本頁。不會發送請求或更改評分。",
      "버전, 회차 수, 선택한 번호만 저장합니다. 검토 진행률은 이 페이지에서만 유지됩니다. 요청을 보내거나 점수를 바꾸지 않습니다.",
      "保存するのはバージョン、ラウンド数、選んだ番号のみです。確認状況はこのページ内に限ります。リクエスト送信や採点変更は行いません。")}</p>
    {saveError && <p role="alert">{t("未能保存，请重试。","Could not save. Try again.","無法儲存，請重試。","저장 실패. 다시 시도하세요.","保存できません。もう一度お試しください。")}</p>}
    {preview && <div className={css.preview} data-check-preview="">
      {preview.error ? <p role="alert">{t(
        "清单无效或轮数不符。请选择相同轮数的原始清单，最大 1 KiB。",
        "Invalid checklist or round count. Choose the original checklist with matching rounds, up to 1 KiB.",
        "清單無效或輪數不符。請選擇相同輪數的原始清單，最大 1 KiB。",
        "목록이 잘못되었거나 회차 수가 다릅니다. 회차 수가 같은 원본 목록을 선택하세요. 최대 1 KiB.",
        "リストが無効か、ラウンド数が異なります。ラウンド数が同じ元のリストを選んでください。上限は 1 KiB です。")}</p>
      : diff ? <>
        <div role="status"><strong>{diff.additions.length
          ? t("确认要加入的编号","Check new IDs before merging","確認要加入的編號","추가할 번호 확인","追加する番号を確認")
          : t("清单中的编号都已加入","All IDs are already on the list","清單中的編號皆已加入","모든 번호가 이미 목록에 있습니다","すべて追加済みです")}</strong></div>
        <dl>
          <div><dt>{t("新增","New","新增","추가","新規")}</dt><dd data-check-new="">{numbers(diff.additions)}</dd></div>
          <div><dt>{t("重复","Already selected","重複","중복","重複")}</dt><dd data-check-same="">{numbers(diff.overlap)}</dd></div>
          <div><dt>{t("仅本页保留","Kept from this page","僅本頁保留","현재 목록에 유지","このページから維持")}</dt><dd data-check-kept="">{numbers(diff.retained)}</dd></div>
        </dl>
        {!!diff.additions.length && <div className={css.changes}>
          {diff.additions.map(id=>{
            const r=rows[id-1];
            return <div key={id}>{label(r)} · A {results[r.a]} / B {results[r.b]}</div>;
          })}
        </div>}
      </> : <span role="status">{t("正在读取…","Reading…","讀取中…","읽는 중…","読込中…")}</span>}
      <div className={pane.flex}>
        {!!diff?.additions.length && <button type="button" className="analysis-action" data-check-merge="" onClick={()=>finish("merge")}>
          {t("确认合并","Confirm merge","確認合併","병합 확인","統合を確定")} · {diff.additions.length}
        </button>}
        <button type="button" className="analysis-action" data-check-cancel="" onClick={()=>finish("cancel")}>
          {t("取消","Cancel","取消","취소","キャンセル")}
        </button>
      </div>
    </div>}
    <p role="status" data-check-status="">{t("本次已核对","Reviewed this time","本次已核對","이번 검토 완료","今回の確認済み")} · {reviewed.length} / {confirmed.length}</p>
    {!visible.length ? <p>{t(
      "本次全部通过。可读取旧清单核对历史问题。",
      "All passed. Load a previous checklist to review past issues.",
      "本次全部通過。可讀取舊清單核對過往問題。",
      "모두 통과했습니다. 이전 목록에서 과거 문제를 확인하세요.",
      "今回はすべて合格です。以前のリストから過去の問題を確認できます。")}</p>
    : <div className={css.rows}>
      {visible.map(row=>{
        const selected = confirmed.includes(row.id);
        return <div className={css.line} key={row.id} data-check-id={row.id}>
          <div>
            <strong>{label(row)}</strong>
            <div>A {results[row.a]} · B {results[row.b]}</div>
          </div>
          <div className={css.choices}>
            <label>
              <input type="checkbox" checked={selected} data-check-add="" onChange={()=>{
                dispatch({type:"toggle",id:row.id});
                if (!row.candidate) input.current?.focus();
              }}/>
              {t("加入清单","Include","加入清單","목록에 추가","追加")}<span className="sr-only"> {label(row)}</span>
            </label>
            {selected && <label>
              <input type="checkbox" data-check-review="" checked={reviewed.includes(row.id)}
                onChange={()=>dispatch({type:"review",id:row.id})}/>
              {t("已核对","Reviewed","已核對","검토 완료","確認済み")}<span className="sr-only"> {label(row)}</span>
            </label>}
          </div>
        </div>;
      })}
    </div>}
  </details>;
}
