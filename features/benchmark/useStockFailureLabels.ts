import {useInterfaceText} from "@/components/layout/LocaleProvider";

export function useStockFailureLabels(){
  const t=useInterfaceText();
  return {
    empty:t("空正文","Empty","空白","빈 응답","空の本文"),
    filtered:t("已过滤","Filtered","已過濾","필터링","フィルター"),
    format:t("格式错误","Invalid format","格式錯誤","형식 오류","形式エラー"),
    truncated:t("截断","Truncated","截斷","잘림","途中終了"),
    incomplete:t("未结束","Incomplete","未結束","미완료","未完了"),
    tool:t("工具调用","Tool call","工具呼叫","도구 호출","ツール呼び出し"),
  };
}
