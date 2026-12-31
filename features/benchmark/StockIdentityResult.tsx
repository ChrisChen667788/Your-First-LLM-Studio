"use client";

import {Fragment,useRef} from "react";
import {useInterfaceText} from "@/components/layout/LocaleProvider";
import type {compareStockIdentity,IdentityField,StockIdentity} from "./stock-identity";
import pane from "./DeviceInsight.module.css";
import css from "./InventorySetup.module.css";

export type Comparison=ReturnType<typeof compareStockIdentity>;
export function StockIdentityResult({result,original,other,independent=false}:{
  result:Comparison;original?:StockIdentity;other?:StockIdentity;independent?:boolean;
}){
  const t=useInterfaceText();
  const first=useRef<HTMLTableCellElement>(null),jump=useRef<HTMLButtonElement>(null);
  const fields:Record<IdentityField,string>={
    instanceHash:t("加载实例","Loaded instance","載入執行個體","로드된 인스턴스","ロード済みインスタンス"),
    replyModelHash:t("响应标识","Response ID","回應識別碼","응답 모델 ID","応答モデル ID"),
    revisionHash:t("声明的修订","Declared revision","宣告的修訂","명시된 리비전","申告されたリビジョン"),
    serviceVersionHash:t("服务版本","Server version","服務版本","서버 버전","サーバーバージョン"),
    templateHash:t("系统指令","System prompt","系統指令","시스템 지시문","システム指示"),
    temperature:t("采样温度","Temperature","取樣溫度","온도","温度"),
    maxTokens:t("输出上限","Output limit","輸出上限","출력 한도","出力上限"),
    stopHash:t("停止序列","Stop sequence","停止序列","중지 문자열","停止文字列"),
    topP:"Top P",
    modelHash:t("模型标识","Model ID","模型識別碼","모델 ID","モデル ID"),
    catalog:t("目录摘要","Catalog digest","目錄摘要","목록 해시","一覧のダイジェスト"),
    resident:t("驻留摘要","Loaded digest","載入摘要","로드된 모델 해시","ロード時のダイジェスト"),
    reply:t("回包摘要","Response digest","回應摘要","응답 해시","応答のダイジェスト"),
    quantizationHash:t("量化","Quantization","量化","양자화","量子化"),
    variantHash:t("变体","Variant","變體","변형","バリアント"),
    maxContext:t("声明上限","Declared context limit","宣告上限","명시된 컨텍스트 한도","公称上限"),
    loadedContext:t("加载窗口","Loaded context","載入視窗","로드된 컨텍스트","ロード時の長さ"),
    service:t("服务","Service","服務","서비스","サービス"),
    artifact:t("跨来源摘要","Digest across sources","跨來源摘要","출처 간 해시","異なる取得元のダイジェスト"),
  };
  const states={
    conflict:t("不同","Changed","不同","다름","相違"),
    unknown:t("未知","Unknown","未知","알 수 없음","不明"),
    same:t("相同","Same","相同","같음","一致"),
  };
  const message={
    conflict:t("配置不同。请核对两侧并重新完整测试，本次仅显示初测。","Settings differ. Check both models and run a new full test. Only initial scores are shown.",
      "設定不同。請核對雙方並重新完整測試，目前只顯示初測。","설정이 다릅니다. 양쪽을 확인한 뒤 전체 검사를 다시 실행하세요. 초기 점수만 표시합니다.","設定が異なります。両側を確認して全件再実行してください。初回の結果のみ表示します。"),
    partial:t("资料不全。补测仅供试算，请手动核对设备、模型和缺失项。","Incomplete details. Treat the retry as provisional. Check devices, models and missing fields.",
      "資料不全。補測僅供試算，請手動核對裝置、模型與缺漏欄位。","정보가 부족합니다. 재검사는 참고용입니다. 기기와 모델, 누락 항목을 확인하세요.","情報が不足しています。再試行は参考値です。端末、モデル、不明な項目を確認してください。"),
    consistent:t("记录的字段一致，仍需核对实际设备和模型。","Recorded fields match. Still check the device and model used.",
      "記錄欄位一致，仍需核對實際裝置與模型。","기록된 항목이 같습니다. 실제 기기와 모델도 확인하세요.","記録された項目は一致します。実際の端末とモデルも確認してください。"),
  };
  const independentLabel=t("两份独立报告，仅对照配置，不合并成绩。","Two separate reports. Compare settings only. Scores stay separate.","只對照兩份獨立報告的設定，不合併成績。","독립된 두 보고서의 설정만 비교합니다. 점수는 합치지 않습니다.","独立したレポートの設定のみを比較します。点数は統合しません。");
  const versions=(["A","B"] as const).map(side=>{
    const pair=[original,other].map(file=>file?.schema==="studio.stock-identity.v2"?file[side].serviceVersion:null);
    return {side,pair};
  }).filter(({pair})=>pair.some(Boolean));
  const rows=[...new Set(result.rows.map(row=>row.field))];
  const conflict=rows.find(field=>result.rows.some(v=>v.field===field&&v.state==="conflict"));
  return <div data-identity-result={result.status}>
    <p role="status" aria-atomic="true">{independent?independentLabel:message[result.status]} {states.conflict} · {result.conflicts}　{states.unknown} · {result.unknown}</p>
    {result.rows.some(r=>r.field==="instanceHash"&&r.state==="conflict")&&<p>{t("实例已切换，请重新核对模板和量化。","The instance changed. Check the template and quantization again.","執行個體已切換，請重新核對範本和量化。","인스턴스가 바뀌었습니다. 템플릿과 양자화를 다시 확인하세요.","インスタンスが変更されました。テンプレートと量子化を再確認してください。")}</p>}
    {result.swapped&&<p>{t("A、B 可能对调了，请检查执行顺序与模型。","A and B may be swapped. Check the models and order.","A、B 可能對調，請檢查模型與順序。","A와 B가 바뀌었을 수 있습니다. 모델과 순서를 확인하세요.","A と B が逆の可能性があります。モデルと順序を確認してください。")}</p>}
    {conflict&&<div className={pane.flex}><button className="analysis-action" type="button" data-identity-jump="" ref={jump}
      onClick={()=>first.current?.focus()}>{t("定位首个差异","First difference","定位第一個差異","첫 차이로 이동","最初の差異へ")}</button></div>}
    <table className={css.grid+" "+css.identity}>
      <caption>{independent?t("原报告 → 另一份报告","Original → other report","原報告 → 另一份報告","원본 → 다른 보고서","元のレポート → 別のレポート"):t("初测与补测 · 横线表示不适用","Initial vs retry · Dash means not applicable","初測與補測 · 橫線表示不適用","초기 검사와 재검사 · 대시는 해당 없음","初回と再試行 · 横線は対象外")}</caption>
      <thead><tr><th scope="col">{t("字段","Field","欄位","항목","項目")}</th><th scope="col">A</th><th scope="col">B</th></tr></thead>
      <tbody>{rows.map(field=><Fragment key={field}><tr>
        <th scope="row" ref={field===conflict?first:undefined} tabIndex={field===conflict?-1:undefined}
          data-identity-conflict={field===conflict?"":undefined}>{fields[field]}</th>
        {(["A","B"] as const).map(side=>{
          const row=result.rows.find(r=>r.field===field&&r.side===side);
          const pair=[original,other].map(file=>{
            const lane=file?.[side];
            if(!lane)return null;
            if(field==="maxContext"||field==="loadedContext")return lane[field];
            if(file?.schema!=="studio.stock-identity.v2")return null;
            if(field==="maxTokens"||field==="temperature"||field==="topP")return file[side][field];
            return null;
          });
          return <td key={side}>{!row?"—":row.state==="conflict"?<strong>{states.conflict}</strong>:states[row.state]}
            {pair.some(value=>value!==null)&&<bdi className={css.values} dir="ltr">{pair[0]??"—"}{pair[0]!==pair[1]&&<> → {pair[1]??"—"}</>}</bdi>}
          </td>;
        })}
      </tr>
      {field==="serviceVersionHash"&&versions.length>0&&<tr>
        <td colSpan={3}>
          {versions.map(({side,pair})=><div key={side} className={css.version}>
            <strong>{side}</strong>
            <bdi dir="ltr">{pair[0]??"—"}{pair[0]!==pair[1]&&<> → {pair[1]??"—"}</>}</bdi>
          </div>)}
        </td>
      </tr>}
      </Fragment>)}</tbody>
    </table>
    {conflict&&<button className="analysis-action" type="button" data-identity-back="" onClick={()=>jump.current?.focus()}>
      {t("返回差异摘要","Back to summary","返回差異摘要","요약으로 돌아가기","概要に戻る")}</button>}
  </div>;
}
