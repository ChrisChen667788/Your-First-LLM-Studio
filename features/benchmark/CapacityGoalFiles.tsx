"use client";

import { useEffect, useRef, type Dispatch } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import {
  goalDifferences, maxGoalBytes, readGoalFile, writeGoalFile, type GoalAction, type GoalChoice,
  type GoalKey, type GoalState,
} from "./load-capacity-file";
import { readTargets, type Preference } from "./load-capacity";
import base from "./DeviceInsight.module.css";
import css from "./LoadCapacityPanel.module.css";

type Props={
  state:GoalState;
  dispatch:Dispatch<GoalAction>;
  names:Record<GoalKey,string>;
  preferences:Record<Preference,string>;
};

export function CapacityGoalFiles({state,dispatch,names,preferences}:Props) {
  const t=useInterfaceText();
  const input=useRef<HTMLInputElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const revision=useRef(0);
  const {selected,preview,pending,status}=state;
  useEffect(()=>()=>{revision.current++},[selected]);
  const readLabel=t("读取目标","Open goals","讀取目標","목표 열기","目標を開く");
  const messages:Record<GoalState["status"],string>={
    ready:"",
    reading:t("正在检查目标…","Checking goals…","正在檢查目標…","목표 확인 중…","目標を確認中…"),
    invalid:t("无法校验目标。请选择完整的目标文件（最多 1 KiB）。当前设置未变。","Could not verify goals. Choose an intact goals file up to 1 KiB. Current settings kept.",
      "無法驗證目標。請選完整的目標檔案（最多 1 KiB）。目前設定未變。","목표 파일을 확인할 수 없습니다. 1 KiB 이하의 원본을 선택하세요. 현재 설정은 유지됩니다.","目標を検証できません。1 KiB 以内の元ファイルを選んでください。現在の設定を保持しました。"),
    same:t("目标与偏好均相同，无需更改。","Goals and preference already match.","目標與偏好相同，無須變更。","목표와 선택 기준이 같습니다.","目標と選択基準は同じです。"),
    preview:t("仅显示将更改的项目，尚未应用。","Only changes are shown. Nothing applied yet.","僅顯示將變更的項目，尚未套用。","바뀌는 항목만 표시합니다. 아직 적용되지 않았습니다.","変更点のみ表示しています。未適用です。"),
    cancelled:t("已取消读取，保留当前目标。","Import cancelled. Current goals kept.","已取消讀取，保留目前目標。","불러오기를 취소했습니다. 현재 목표를 유지합니다.","読み込みを取り消し、現在の目標を保持しました。"),
    applied:t("已应用。下次编辑前可撤销。","Applied. Undo is available until the next edit.","已套用。下次編輯前可還原。","적용했습니다. 다시 편집하기 전까지 취소할 수 있습니다.","適用しました。次の編集まで元に戻せます。"),
    restored:t("已恢复上次的目标与偏好。","Previous goals and preference restored.","已還原上次的目標與偏好。","이전 목표와 기준을 복원했습니다.","前の目標と選択基準に戻しました。"),
    saveFailed:t("无法生成文件，请在本机安全页面重试。","Could not create the file. Retry on a secure local page.","無法產生檔案，請在本機安全頁面重試。","파일 생성 실패. 안전한 로컬 페이지에서 다시 시도하세요.","ファイルを作成できません。安全なローカルページで再試行してください。"),
  };
  const describe=(choice:GoalChoice,key:GoalKey)=>{
    if(key==="preference") return preferences[choice.preference];
    if(readTargets(choice.fields).invalid.includes(key)) return t("待修正","Invalid","待修正","수정 필요","修正が必要");
    return choice.fields[key]||t("不限","No limit","不限","제한 없음","制限なし");
  };
  async function save() {
    const ticket=++revision.current;
    try {
      const data=await writeGoalFile(selected);
      if(ticket!==revision.current) return;
      const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
      try {
        const link=document.createElement("a");
        link.href=url;
        link.download="capacity-goals.json";
        link.click();
      } finally { setTimeout(()=>URL.revokeObjectURL(url),1000); }
    } catch {
      if(ticket===revision.current) dispatch({type:"saveFailed"});
    }
  }
  async function load(file:File) {
    const ticket=++revision.current;
    dispatch({type:"read",ticket});
    try {
      if(!file.size || file.size>maxGoalBytes) throw Error("size");
      const source=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
      const choice=await readGoalFile(source);
      if(ticket===revision.current) dispatch({type:"received",ticket,choice});
    } catch {
      if(ticket===revision.current) dispatch({type:"received",ticket,choice:null});
    }
  }
  function finish(type:"confirm"|"cancel"|"undo") {
    revision.current++;
    dispatch({type});
    trigger.current?.focus();
  }
  return <div className={css.file} data-capacity-files="">
    <div className={base.flex}>
      <button data-goals-save="" className="analysis-action" type="button" onClick={save}
        disabled={!readTargets(selected.fields).targets || pending!==null || !!preview}>
        {t("保存目标","Save goals","儲存目標","목표 저장","目標を保存")}
      </button>
      <button ref={trigger} data-goals-open="" className="analysis-action" type="button" onClick={()=>input.current?.click()}>{readLabel}</button>
      <input ref={input} hidden aria-label={readLabel} data-goals-file="" type="file" accept="application/json,.json" onChange={event=>{
        const file=event.currentTarget.files?.[0];
        event.currentTarget.value="";
        if(file) {trigger.current?.focus();void load(file);}
      }}/>
      {state.undo && pending===null && !preview &&
        <button data-goals-undo="" type="button" className="analysis-action" onClick={()=>finish("undo")}>
          {t("撤销应用","Undo import","還原套用","적용 취소","適用を元に戻す")}
        </button>}
    </div>
    <p>{t("文件只含五项目标和选档偏好。不含设备、模型或实测记录。读取后先核对差异。",
      "The file contains five goals and your selection preference. No device, model or measurements. Review changes before applying.",
      "檔案僅含五項目標和選檔偏好。不含裝置、模型或實測紀錄。讀取後先核對差異。",
      "목표 5개와 선택 기준만 저장합니다. 기기, 모델, 측정값은 포함되지 않습니다. 적용 전 차이를 확인하세요.",
      "目標 5 件と選択基準だけを保存します。端末・モデル・測定値は含みません。適用前に差分を確認してください。")}</p>
    {status!=="ready" && <p role="status" data-goals-state={status}>{messages[status]}</p>}
    {preview && <div className={css.changes}>
      <strong>{t("当前值 → 文件值","Current → File","目前值 → 檔案值","현재 값 → 파일 값","現在値 → ファイルの値")}</strong>
      <dl>{goalDifferences(selected,preview).map(k=><div key={k} data-goals-change={k}>
        <dt>{names[k]}</dt>
        <dd>{describe(selected,k)} → {describe(preview,k)}</dd>
      </div>)}</dl>
    </div>}
    {(preview || pending!==null) && <div className={base.flex}>
      {preview && <button data-goals-apply="" type="button" className="analysis-action" onClick={()=>finish("confirm")}>
        {t("应用并重新计算","Apply and recalculate","套用並重新計算","적용 후 다시 계산","適用して再計算")}
      </button>}
      <button data-goals-cancel="" type="button" className="analysis-action" onClick={()=>finish("cancel")}>
        {t("取消","Cancel","取消","취소","キャンセル")}
      </button>
    </div>}
  </div>;
}
