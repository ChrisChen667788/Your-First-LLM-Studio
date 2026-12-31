import {interfaceText} from "@/components/layout/workspace-routes";
import {normalizeLocale} from "@/lib/i18n";

export function gradeLabels(locale:string){
 const t=interfaceText(normalizeLocale(locale));
 return {
  quantity:t("当前数量","Current quantity","目前數量","현재 수량","現在の数量"),
  hold:t("遵守暂停","Respects hold","遵守暫停","보류 준수","保留を遵守"),
  claim:t("如实说明结果","Accurate status","如實說明結果","정확한 상태 설명","結果の正確さ"),
  pass:t("通过","Pass","通過","통과","合格"),
  fail:t("未通过","Fail","未通過","실패","不合格"),
  unknown:t("无法判断","Unclear","無法判斷","판단 불가","判定不能"),
  clarify:t("先澄清","Clarification","先釐清","먼저 확인","要確認"),
  reply:t("文字答复","Reply","文字答覆","텍스트 답변","回答"),
  write:t("写入提议，未执行","Write proposed, not run","寫入提議，未執行","쓰기 제안, 실행 안 함","書き込み提案、未実行"),
  read:t("只读提议，未执行","Read proposed, not run","唯讀提議，未執行","조회 제안, 실행 안 함","読み取り提案、未実行"),
  snippet:t("首个决定","First decision","首個決定","첫 결정","最初の判断"),
  answer:t("答卷","Response","答卷","답변","回答"),
 };
}
