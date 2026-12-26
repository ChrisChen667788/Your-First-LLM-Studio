import type { ReactNode } from "react";
import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";

// Used only for known labels and status fields, never for message bodies, identifiers or paths.
const terms = new Map<string, readonly [string, string, string, string]>([
  ["accepted", ["已接收", "已接收", "접수됨", "受理済み"]],
  ["artifact", ["制品", "成品", "결과물", "成果物"]],
  ["attention", ["需留意", "需留意", "주의", "要確認"]],
  ["authorization", ["授权", "授權", "승인", "承認"]],
  ["blocked", ["未放行", "尚未核准", "차단", "未承認"]],
  ["campaigns", ["批次", "批次", "작업 그룹", "検証グループ"]],
  ["candidates", ["候选", "候選", "후보", "候補"]],
  ["chain", ["关联记录", "關聯記錄", "연결 기록", "関連記録"]],
  ["checks", ["检查项", "檢查項目", "검사 항목", "確認項目"]],
  ["cloud", ["云环境", "雲端環境", "클라우드", "クラウド"]],
  ["coverage", ["覆盖范围", "涵蓋範圍", "적용 범위", "対象範囲"]],
  ["decision", ["决定", "決定", "결정", "判断"]],
  ["evidence", ["记录", "記錄", "기록", "記録"]],
  ["external", ["外部", "外部", "외부", "外部"]],
  ["external hold", ["等待外部验收", "等待外部驗收", "외부 검수 대기", "外部検収待ち"]],
  ["external verified", ["外部已验证", "外部已驗證", "외부 검증 완료", "外部検証済み"]],
  ["external-only", ["仅外部", "僅外部", "외부 전용", "外部のみ"]],
  ["fail", ["未通过", "未通過", "실패", "不合格"]],
  ["freshness", ["时效", "時效", "유효 기간", "有効期限"]],
  ["handoffs", ["交接", "交接", "인계", "引き継ぎ"]],
  ["hold", ["暂停", "暫停", "보류", "保留"]],
  ["jobs", ["任务", "工作", "작업", "ジョブ"]],
  ["local", ["本机", "本機", "로컬", "ローカル"]],
  ["local checks", ["本机检查", "本機檢查", "로컬 검사", "ローカル検証"]],
  ["manifests", ["清单", "清單", "목록", "マニフェスト"]],
  ["missing", ["缺失", "缺少", "누락", "不足"]],
  ["mode", ["模式", "模式", "모드", "モード"]],
  ["observations", ["观察记录", "觀察記錄", "관찰 기록", "観測記録"]],
  ["packages", ["归档包", "封存檔", "보관 파일", "アーカイブ"]],
  ["pass", ["通过", "通過", "통과", "合格"]],
  ["production", ["生产环境", "正式環境", "운영", "本番"]],
  ["profiles", ["配置文件", "設定檔", "프로필", "プロファイル"]],
  ["quality ci", ["质量检查", "品質檢查", "품질 검사", "品質チェック"]],
  ["receipts", ["回执", "回執", "수신 기록", "受領記録"]],
  ["relays", ["中转", "中繼", "중계", "中継"]],
  ["required", ["必需", "必要", "필수", "必須"]],
  ["review", ["待复核", "待複核", "검토 대기", "要審査"]],
  ["revision", ["修订", "修訂", "리비전", "版"]],
  ["source", ["源码", "原始碼", "소스", "ソース"]],
  ["trust roots", ["信任根", "信任根", "신뢰 루트", "信頼の起点"]],
  ["verified", ["已核验", "已驗證", "검증됨", "確認済み"]],
  ["witnesses", ["见证", "見證", "참관", "立ち会い"]],
  ["configured", ["已配置", "已設定", "설정됨", "設定済み"]],
  ["unconfigured", ["未配置", "未設定", "미설정", "未設定"]],
  ["complete", ["完成", "完成", "완료", "完了"]],
  ["read-only", ["只读", "唯讀", "읽기 전용", "読み取り専用"]],
  ["evidence-needed", ["待验证", "待驗證", "검증 대기", "未確認"]],
  ["watch", ["需留意", "需留意", "주의", "要確認"]],
  ["active", ["有效", "有效", "유효", "有効"]],
  ["revoked", ["已撤销", "已撤銷", "폐기됨", "失効"]],
  ["unknown", ["未知", "未知", "알 수 없음", "不明"]],
]);
export function diagnosticValue(locale:string, value:string) {
  const row=terms.get(value.toLowerCase());
  if(!row)return value;
  const [zh,tw,ko,ja]=row;
  return interfaceText(preferredLocale(locale, []))(zh,value,tw,ko,ja);
}

export function DiagnosticRecords({locale,children}:{locale:string;children:ReactNode}){
  const ui=interfaceText(preferredLocale(locale, []));
  return <details className="diagnostic-records">
    <summary>{ui("逐项查看原始记录","View original records","逐項檢視原始記錄","원본 기록 자세히 보기","項目ごとの原文を確認")}</summary>
    {children}
  </details>;
}

export function DiagnosticFailure({locale,message}:{locale:string;message:string}){
  const ui=interfaceText(preferredLocale(locale, []));
  return <div className="diagnostic-failure">
    <p role="alert">{ui("未能完成检查。请检查本地服务与访问权限后重试。","Check failed. Verify the local service and access permissions, then retry.","無法完成檢查。請確認本機服務與存取權限後再試。","검사에 실패했습니다. 로컬 서비스와 접근 권한을 확인한 뒤 다시 시도하세요.","確認できません。ローカルサービスと権限を確認して再試行してください。")}</p>
    <details><summary>{ui("原始信息","Original message","原始訊息","원본 메시지","元のメッセージ")}</summary>
    <p dir="auto">{message}</p></details>
  </div>;
}
