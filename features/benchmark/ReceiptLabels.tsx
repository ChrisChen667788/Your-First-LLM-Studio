"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { ExtractionGrade } from "./extraction-probe";

export function useWords() {
  const t=useInterfaceText();
  return {
    strict:t("严格","Strict","嚴格","엄격","厳格"),
    relaxed:t("宽松","Relaxed","寬鬆","완화","緩和"),
    ok:t("通过","Passed","通過","통과","合格"),
    miss:t("未通过","Failed","未通過","실패","不合格"),
    stopped:t("未返回","No result","未傳回","결과 없음","未取得"),
    missing:t("缺少必填项","Required field missing","缺少必填項","필수 항목 누락","必須項目なし"),
    null:t("意外空值","Unexpected null","非預期空值","예상 밖 null","想定外の null"),
    type:t("类型错误","Wrong type","型別錯誤","유형 오류","型が不正"),
    value:t("值不符","Wrong value","值不符","값 불일치","値が不一致"),
    omitted:t("可选项已省略","Optional field omitted","已省略選填項","선택 항목 생략","任意項目を省略"),
    precision:t("金额精度或记法不符","Amount precision or notation","金額精度或記法不符","금액 정밀도 또는 표기 오류","金額の精度・表記が不正"),
    unit:t("货币单位不符","Invalid currency","貨幣單位不符","통화 단위 오류","通貨単位が不正"),
    enum:t("不在枚举内","Unknown enum value","不在列舉內","허용 범주 밖","列挙値の範囲外"),
    case:t("大小写不符","Wrong case","大小寫不符","대소문자 불일치","大文字・小文字が不正"),
    filtered:t("被过滤","Filtered","已過濾","필터링됨","フィルター対象"),
    truncated:t("输入或输出截断","Input or output cut short","輸入或輸出截斷","입력 또는 출력 잘림","入力または出力の切り捨て"),
    empty:t("空回复","Empty reply","空白回覆","빈 응답","空の応答"),
    syntax:t("无法解析 JSON","Invalid JSON","無法解析 JSON","JSON 분석 실패","JSON 解析不可"),
    object:t("顶层必须为对象","Object required","最外層須為物件","최상위 객체 필요","最上位はオブジェクト必須"),
    duplicate:t("重复键","Duplicate key","重複鍵","중복 키","キー重複"),
    oversize:t("超出检查上限","Exceeds inspection limit","超過檢查上限","검사 한도 초과","確認上限を超過"),
    reordered:t("字段重排，不扣分","Reordered, no penalty","欄位重排，不扣分","순서 변경, 감점 없음","並べ替え、減点なし"),
    extra:t("含多余字段","Extra fields","有額外欄位","추가 필드 포함","余分な項目あり"),
    prompt:t("仅提示","Prompt only","僅提示","프롬프트만","指示のみ"),
    schema:t("加约束","With schema","加上約束","스키마 추가","制約あり"),
    round:t("轮次","Round","輪次","회차","ラウンド"),
    task:t("样例","Example","範例","예시","例"),
  };
}

export function FieldResult({grade}:{grade:ExtractionGrade|null}) {
  const w=useWords();
  if(!grade || grade.kind!=="fields") return <span>{grade ? w[grade.kind] : w.stopped}</span>;
  const details=grade.checks.flatMap((item,i)=>item==="ok"?[]:["#"+(i+1)+" · "+w[item]]);
  if(grade.extra) details.push(w.extra);
  if(grade.reordered) details.push(w.reordered);
  return <span>{details.join(" / ") || w.ok}</span>;
}
