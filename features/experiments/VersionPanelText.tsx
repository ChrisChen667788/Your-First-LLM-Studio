"use client";

import type { ReactNode } from "react";
import { interfaceText } from "@/components/layout/workspace-routes";
import { normalizeLocale } from "@/lib/i18n";

type PanelText = ReturnType<typeof interfaceText>;
const names: Record<string, Parameters<PanelText>> = {
  governance: ["治理", "Governance", "治理", "거버넌스", "ガバナンス"],
  workflow: ["工作流", "Workflow", "工作流程", "워크플로", "ワークフロー"],
  evaluation: ["评测", "Evaluation", "評測", "평가", "評価"],
  "foundation ready": ["基础就绪", "Foundation ready", "基礎就緒", "기반 준비 완료", "基礎準備済み"],
  complete: ["已完成", "Complete", "已完成", "완료", "完了"],
  "externally blocked": [
    "等待外部验收",
    "External review pending",
    "等待外部驗收",
    "외부 검증 대기",
    "外部検証待ち",
  ],
  unchecked: ["未检查", "Unchecked", "未檢查", "미확인", "未確認"],
  local: ["本机", "Local", "本機", "로컬", "ローカル"],
  production: ["生产环境", "Production", "生產環境", "운영 환경", "本番環境"],
  hold: ["暂缓", "Hold", "暫緩", "보류", "保留"],
  "production hold": ["生产待验收", "Production hold", "生產待驗收", "운영 검토 대기", "本番は未承認"],
  ready: ["就绪", "Ready", "就緒", "준비 완료", "準備済み"],
  "ready \u00b7": ["项就绪 ·", "Ready ·", "項就緒 ·", "개 준비 완료 ·", "件準備済み ·"],
  pass: ["通过", "Pass", "通過", "통과", "合格"],
  passed: ["已通过", "Passed", "已通過", "통과", "合格"],
  "local pass": ["本机通过", "Local pass", "本機通過", "로컬 통과", "ローカル合格"],
  blocked: ["已阻止", "Blocked", "已阻止", "차단됨", "ブロック中"],
  partial: ["部分完成", "Partial", "部分完成", "일부 완료", "一部完了"],
  "partial-ready": ["部分就绪", "Partial-ready", "部分就緒", "일부 준비", "一部準備済み"],
  "in-progress": ["进行中", "In-progress", "進行中", "진행 중", "進行中"],
  "in progress": ["进行中", "In progress", "進行中", "진행 중", "進行中"],
  running: ["运行中", "Running", "執行中", "실행 중", "実行中"],
  completed: ["完成", "Completed", "完成", "완료", "完了"],
  failed: ["失败", "Failed", "失敗", "실패", "失敗"],
  pending: ["等待中", "Pending", "等待中", "대기 중", "待機中"],
  "not run": ["未运行", "Not run", "未執行", "실행 전", "未実行"],
  "evidence needed": ["证据不足", "Evidence needed", "證據不足", "근거 부족", "根拠不足"],
  promote: ["建议采用", "Promote", "建議採用", "적용 권장", "採用を推奨"],
  reject: ["不建议采用", "Reject", "不建議採用", "적용 비권장", "採用を見送り"],
  average: ["平均", "Average", "平均", "평균", "平均"],
  "rounds \u00b7": ["个版本 ·", "Rounds ·", "個版本 ·", "개 버전 ·", "バージョン ·"],
  "% foundation": ["% 基础进度", "% foundation", "% 基礎進度", "% 기반 진행률", "% 基礎進捗"],
  checks: ["项检查", "Checks", "項檢查", "개 검사", "項目"],
  reliability: ["可靠性", "Reliability", "可靠性", "신뢰성", "信頼性"],
  review: ["验收", "Review", "驗收", "검증", "検証"],
  operations: ["运维", "Operations", "運維", "운영", "運用"],
  "source pass \u00b7 local": [
    "源码通过 · 本机",
    "Source pass · local",
    "源碼通過 · 本機",
    "소스 통과 · 로컬",
    "ソース合格 · ローカル",
  ],
  "\u00b7 external hold": ["· 外部待验收", "· external hold", "· 外部待驗收", "· 외부 검토 대기", "· 外部未承認"],
  "real infrastructure bridges": [
    "基础设施连接",
    "Real infrastructure bridges",
    "基礎設施連線",
    "인프라 연결",
    "インフラ連携",
  ],
  artifact: ["产物", "Artifact", "產物", "결과물", "成果物"],
  "checkpoint sha-256": [
    "检查点 SHA-256",
    "Checkpoint sha-256",
    "檢查點 SHA-256",
    "체크포인트 SHA-256",
    "チェックポイント SHA-256",
  ],
  "package sha-256": [
    "安装包 SHA-256",
    "Package sha-256",
    "安裝包 SHA-256",
    "패키지 SHA-256",
    "パッケージ SHA-256",
  ],
  "evidence digest": ["记录摘要", "Evidence digest", "記錄摘要", "기록 요약값", "記録の要約値"],
  "official score": ["官方成绩", "Official score", "官方成績", "공식 점수", "公式スコア"],
  rows: ["记录数", "Rows", "記錄數", "행 수", "件数"],
  revision: ["版本", "Revision", "版本", "버전", "バージョン"],
  integrity: ["完整性", "Integrity", "完整性", "무결성", "整合性"],
  coverage: ["覆盖范围", "Coverage", "覆蓋範圍", "범위", "対象範囲"],
  "subjects \u00b7": ["个学科 ·", "Subjects ·", "個學科 ·", "개 과목 ·", "科目 ·"],
  levels: ["个难度等级", "Levels", "個難度等級", "개 난이도", "段階"],
  acceptance: ["验收", "Acceptance", "驗收", "검증", "検証"],
  "full math-500": ["完整 MATH-500", "Full math-500", "完整 MATH-500", "전체 MATH-500", "MATH-500 全件"],
  adapter: ["适配器", "Adapter", "適配器", "어댑터", "アダプター"],
  "full run": ["全量运行", "Full run", "全量執行", "전체 실행", "全件実行"],
  "audit readiness": ["审核进度", "Audit readiness", "審核進度", "검토 준비", "確認状況"],
  "% extraction \u00b7": ["% 已提取 ·", "% extraction ·", "% 已提取 ·", "% 추출 ·", "% 抽出済み ·"],
  queued: ["项排队中", "Queued", "項排隊中", "개 대기 중", "件待機中"],
  "candidate promotion": ["候选判断", "Candidate promotion", "候選判斷", "후보 판단", "候補の判定"],
  "distinct complete run id": [
    "个独立完整运行编号",
    "Distinct complete run id",
    "個獨立完整執行編號",
    "개 고유 완료 실행 ID",
    "件の異なる完了済み実行 ID",
  ],
  "candidate binding": [
    "候选模型绑定",
    "Candidate binding",
    "候選模型綁定",
    "후보 모델 연결",
    "候補モデルの紐付け",
  ],
  "official multimodal execution": [
    "官方多模态评测",
    "Official multimodal execution",
    "官方多模態評測",
    "공식 멀티모달 실행",
    "公式マルチモーダル実行",
  ],
  "active blockers": ["项待解决", "Active blockers", "項待解決", "개 미해결 항목", "件未対応"],
  audit: ["审核", "Audit", "審核", "검토", "確認"],
  "auto effects": ["自动执行的操作", "Auto effects", "自動執行的操作", "자동 실행 작업", "自動実行する操作"],
  backend: ["后端", "Backend", "後端", "백엔드", "バックエンド"],
  baseline: ["基线", "Baseline", "基線", "기준", "ベースライン"],
  candidate: ["候选模型", "Candidate", "候選模型", "후보 모델", "候補モデル"],
  executors: ["执行器", "Executors", "執行器", "실행기", "実行器"],
  external: ["外部验收", "External", "外部驗收", "외부 검증", "外部検証"],
  "local gate": ["本机检查", "Local gate", "本機檢查", "로컬 검사", "ローカル検査"],
  metrics: ["指标", "Metrics", "指標", "지표", "指標"],
  "multimodal plan": ["多模态计划", "Multimodal plan", "多模態計劃", "멀티모달 계획", "マルチモーダル計画"],
  multimodal: ["多模态", "Multimodal", "多模態", "멀티모달", "マルチモーダル"],
  package: ["安装包", "Package", "安裝包", "설치 패키지", "パッケージ"],
  pairs: ["配对样本", "Pairs", "配對樣本", "비교 샘플", "ペアサンプル"],
  "power mde": ["最小可检测差异", "Power mde", "最小可檢測差異", "최소 검출 효과", "最小検出効果"],
  quality: ["质量", "Quality", "品質", "품질", "品質"],
  replay: ["重放", "Replay", "重放", "재현", "再現"],
  source: ["源码", "Source", "源碼", "소스", "ソース"],
  seeds: ["个种子", "Seeds", "個種子", "개 시드", "シード"],
  "local ready": ["本机就绪", "Local ready", "本機就緒", "로컬 준비 완료", "ローカル準備済み"],
  verified: ["已核验", "Verified", "已核驗", "확인됨", "検証済み"],
  missing: ["缺失", "Missing", "缺失", "누락", "不足"],
  invalid: ["无效", "Invalid", "無效", "유효하지 않음", "無効"],
  mismatch: ["不匹配", "Mismatch", "不匹配", "불일치", "不一致"],
  loading: ["加载中…", "Loading", "載入中…", "불러오는 중…", "読み込み中…"],
  "release candidate": ["候选版本", "Release candidate", "候選版本", "출시 후보", "リリース候補"],
  "checkpoint present": [
    "检查点存在",
    "Checkpoint present",
    "檢查點存在",
    "체크포인트 존재",
    "チェックポイントあり",
  ],
  "checkpoint checksum": [
    "检查点校验和",
    "Checkpoint checksum",
    "檢查點驗證和",
    "체크포인트 체크섬",
    "チェックポイントのチェックサム",
  ],
  "base revision pinned": [
    "已固定基座版本",
    "Base revision pinned",
    "已固定基座版本",
    "기본 버전 고정",
    "ベースのバージョン固定",
  ],
  "registry read-back": [
    "注册表回读",
    "Registry read-back",
    "註冊表回讀",
    "레지스트리 재확인",
    "登録内容の再読込",
  ],
  "paired batch coverage": [
    "配对批次覆盖",
    "Paired batch coverage",
    "配對批次覆蓋",
    "비교 배치 범위",
    "ペア実行の範囲",
  ],
  "paired sample coverage": [
    "配对样本覆盖",
    "Paired sample coverage",
    "配對樣本覆蓋",
    "비교 샘플 범위",
    "ペアサンプルの範囲",
  ],
  "objective evaluator": ["客观判分器", "Objective evaluator", "客觀判分器", "객관식 채점기", "客観評価器"],
  "regression gate": ["回归检查", "Regression gate", "回歸檢查", "회귀 검사", "回帰検査"],
  "artifact binding": ["产物绑定", "Artifact binding", "產物綁定", "결과물 연결", "成果物の紐付け"],
  "quality claim": ["质量声明", "Quality claim", "品質聲明", "품질 표시", "品質表示"],
  "token accounting": ["词元对账", "Token accounting", "詞元對賬", "토큰 정산", "トークンの照合"],
  "current usage": ["当前用量", "Current usage", "當前用量", "현재 사용량", "現在の使用量"],
  "retry-safe settlement": [
    "结算重试安全性",
    "Retry-safe settlement",
    "結算重試安全性",
    "정산 재시도 안전성",
    "精算再試行の安全性",
  ],
  "local audit archive": [
    "本机审核归档",
    "Local audit archive",
    "本機審核歸檔",
    "로컬 검토 기록",
    "ローカル監査記録",
  ],
  "local signing receipt": [
    "本机签名回执",
    "Local signing receipt",
    "本機簽名回執",
    "로컬 서명 기록",
    "ローカル署名記録",
  ],
  "old primary fenced": [
    "已隔离旧主节点",
    "Old primary fenced",
    "已隔離舊主節點",
    "이전 기본 노드 격리",
    "旧プライマリーの隔離",
  ],
  "standby promoted": [
    "已切换备用节点",
    "Standby promoted",
    "已切換備用節點",
    "대기 노드 전환",
    "待機ノードへの切り替え",
  ],
  "rpo/rto measured": ["已测量 RPO/RTO", "Rpo/rto measured", "已測量 RPO/RTO", "RPO/RTO 측정", "RPO/RTO 計測"],
};

export function versionText(locale: string) {
  const tr = interfaceText(normalizeLocale(locale));
  function term(value: string) {
    const key = value.toLowerCase().replace(/-/g, " ");
    const row = Object.hasOwn(names, key)
      ? names[key]
      : Object.hasOwn(names, value.toLowerCase())
        ? names[value.toLowerCase()]
        : null;
    return row ? tr(...row) : value;
  }
  return { tr, term };
}

export function VersionSource({
  locale,
  children,
  problem,
  blocker,
}: {
  locale: string;
  children: ReactNode;
  problem?: boolean;
  blocker?: boolean;
}) {
  const { tr } = versionText(locale);
  if (!children) return null;
  return (
    <div className="mt-2 min-w-0 text-xs leading-5 text-slate-400">
      {problem && (
        <p role="alert" className="text-rose-200">
          {tr(
            "请求未完成。请检查本机服务后重试。",
            "Request failed. Check the local service and retry.",
            "請求未完成。請檢查本機服務後重試。",
            "요청에 실패했습니다. 로컬 서비스를 확인 후 다시 시도하세요.",
            "リクエストに失敗しました。ローカルサービスを確認して再試行してください。",
          )}
        </p>
      )}
      <details>
        <summary className="cursor-pointer py-1 text-cyan-200">
          {blocker
            ? tr("待处理原因", "Blocker details", "待處理原因", "차단 사유", "保留の理由")
            : problem
              ? tr("错误详情", "Error details", "錯誤詳情", "오류 세부 정보", "エラーの詳細")
              : tr("查看原始记录", "View source record", "檢視原始記錄", "원본 기록 보기", "元の記録を表示")}
        </summary>
        <div dir="auto" className="break-words whitespace-pre-wrap">
          {children}
        </div>
      </details>
    </div>
  );
}
