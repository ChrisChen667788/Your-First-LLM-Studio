"use client";

import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {usePersonalJsonText} from "./personal-json-text";
import type {ReplyEvidence} from "./stock-reply-evidence";

export function StockReplyDetail({reply}:{reply:ReplyEvidence}){
  const t=useInterfaceText(),{issue}=usePersonalJsonText();
  const body={
    missing:t("缺少正文字段","Body field absent","缺少正文欄位","본문 필드 없음","本文フィールドなし"),
    null:t("正文为 null","Null body","正文為 null","본문이 null임","本文は null"),
    blank:t("正文为空或仅含空白","Empty or whitespace-only body","正文為空或僅含空白","빈 본문 또는 공백만 있음","本文なし、または空白のみ"),
    text:t("有正文","Text present","有正文","본문 있음","本文あり"),
    unsupported:t("正文类型不受支持","Unsupported body type","不支援此正文類型","지원하지 않는 본문 형식","非対応の本文形式"),
  };
  const finish={
    stop:t("服务报告正常结束","Server reported a normal stop","服務回報正常結束","서비스에서 정상 종료 보고","サーバーは正常終了を報告"),
    length:t("达到输出长度限制","Output limit reached","達到輸出長度限制","출력 길이 한도 도달","出力長の上限に到達"),
    content_filter:t("内容过滤","Content filter","內容篩選","콘텐츠 필터","コンテンツフィルター"),
    tool_calls:t("请求调用工具","Tool calls requested","要求呼叫工具","도구 호출 요청","ツール呼び出しを要求"),
    missing:t("无结束标记","No finish reason","無結束標記","종료 표시 없음","終了理由なし"),
    other:t("无法识别结束标记","Unrecognized finish reason","無法識別結束標記","알 수 없는 종료 사유","終了理由を判別できません"),
  };
  const format={
    ...issue,json:"JSON",empty:"",unsupported:"",
    incomplete:t("JSON 未闭合，引号或括号缺失。","Unclosed quote or bracket in JSON.","JSON 未閉合，缺少引號或括號。","JSON의 따옴표 또는 괄호가 닫히지 않았습니다.","JSON の引用符または括弧が閉じていません。"),
    surrounded:t("JSON 前后包含其他文字。","Extra text around JSON.","JSON 前後包含其他文字。","JSON 앞뒤에 다른 텍스트가 있습니다.","JSON の前後に別のテキストがあります。"),
    multiple:t("检测到多个结构片段。","Multiple structured fragments.","偵測到多個結構片段。","구조화된 조각이 여러 개입니다.","複数の構造化された断片があります。"),
    invalid:t("具体格式原因未知。","Format detail unavailable.","格式原因未知。","형식 오류 세부 정보 없음","形式エラーの詳細は不明です。"),
  };
  return <div data-reply-body={reply.body} data-reply-finish={reply.finish} data-reply-format={reply.format}>
    {body[reply.body]} · {finish[reply.finish]}
    {format[reply.format]&&reply.format!=="json"&&<div><strong>{format[reply.format]}</strong></div>}
  </div>;
}
