"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { RowDensity } from "@/components/layout/RowDensity";
import { PanelFocus } from "@/components/layout/PanelFocus";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { SurfaceSymbol } from "@/components/layout/SurfaceSymbol";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type {
  ExperimentEvent,
  ExperimentEventKind,
  ExperimentEntityType,
  ExperimentArtifactRole,
  ExperimentLinkRelation,
  ExperimentEventStatus,
  ExperimentRetentionPolicy,
  ExperimentRetentionResult,
} from "@/features/experiments/contracts";
import { resolveExperimentLinkHref } from "@/features/experiments/navigation";

type ExperimentTimelinePanelProps = {
  locale: string;
  showRetention?: boolean;
};

type TimelineResponse = {
  ok?: boolean;
  error?: string;
  events?: ExperimentEvent[];
};

type KindFilter = "all" | ExperimentEventKind;
type StatusFilter = "all" | "active" | "success" | "failed";

const KIND_FILTERS: KindFilter[] = [
  "all",
  "session",
  "compare",
  "benchmark",
  "finetune",
  "retrieval",
  "model",
  "provider",
];
const kindIcon = {session:"chat",compare:"compare",benchmark:"test",finetune:"tune",retrieval:"library",model:"models",provider:"monitor"} as const;
const STATUS_FILTERS: StatusFilter[] = ["all", "active", "success", "failed"];

type Format = ReturnType<typeof useInterfaceText>;
const EVENT_STATUS: Record<ExperimentEventStatus, Parameters<Format>> = {
  started: ["已开始", "Started", "已開始", "시작됨", "開始済み"],
  completed: ["已完成", "Completed", "已完成", "완료", "完了"],
  saved: ["已保存", "Saved", "已儲存", "저장됨", "保存済み"],
  failed: ["失败", "Failed", "失敗", "실패", "失敗"],
  cancelled: ["已取消", "Cancelled", "已取消", "취소됨", "キャンセル済み"],
  conflict: ["冲突", "Conflict", "衝突", "충돌", "競合"],
};

const relations: Record<ExperimentLinkRelation, Parameters<Format>> = {
  "source": ["来源", "Source", "來源", "출처", "出典"],
  "derived-from": ["源自", "Derived from", "源自", "원본", "派生元"],
  "produced": ["生成", "Produced", "產生", "생성", "生成"],
  "uses": ["引用", "Uses", "引用", "사용", "使用"],
  "evaluates": ["评估", "Evaluates", "評估", "평가", "評価対象"],
  "compares": ["对比", "Compares", "對比", "비교", "比較対象"],
  "benchmarks": ["评测", "Benchmarks", "評測", "벤치마크", "ベンチマーク"],
  "exports": ["导出", "Exports", "匯出", "내보내기", "書き出し"],
  "attaches": ["附加", "Attaches", "附加", "첨부", "添付"],
  "continues": ["继续", "Continues", "繼續", "계속", "再開"],
};

const entities: Record<ExperimentEntityType, Parameters<Format>> = {
  "session": ["对话", "Chat", "對話", "대화", "チャット"],
  "compare": ["对比", "Comparison", "對比", "비교", "比較"],
  "benchmark": ["评测", "Benchmark", "評測", "평가", "評価"],
  "finetune": ["微调", "Fine-tuning", "微調", "미세 조정", "ファインチューニング"],
  "retrieval": ["检索", "Retrieval", "檢索", "검색", "検索"],
  "model": ["模型", "Model", "模型", "모델", "モデル"],
  "provider": ["服务", "Service", "服務", "서비스", "サービス"],
  "job": ["任务", "Job", "任務", "작업", "ジョブ"],
  "operation": ["操作", "Operation", "操作", "작업", "操作"],
  "adapter": ["适配器", "Adapter", "配接器", "어댑터", "アダプター"],
  "dataset": ["数据集", "Dataset", "資料集", "데이터셋", "データセット"],
  "document": ["文档", "Document", "文件", "문서", "文書"],
  "recipe": ["配方", "Recipe", "配方", "레시피", "レシピ"],
  "report": ["报告", "Report", "報告", "보고서", "レポート"],
  "target": ["目标", "Target", "目標", "대상", "対象"],
};

const roles: Record<ExperimentArtifactRole, Parameters<Format>> = {
  "input": ["输入", "Input", "輸入", "입력", "入力"],
  "output": ["输出", "Output", "輸出", "출력", "出力"],
  "report": ["报告", "Report", "報告", "보고서", "レポート"],
  "manifest": ["清单", "Manifest", "清單", "목록", "マニフェスト"],
  "log": ["日志", "Log", "記錄", "로그", "ログ"],
  "bundle": ["归档包", "Bundle", "封存檔", "보관 파일", "アーカイブ"],
  "dataset": ["数据集", "Dataset", "資料集", "데이터셋", "データセット"],
  "adapter": ["适配器", "Adapter", "配接器", "어댑터", "アダプター"],
  "model": ["模型", "Model", "模型", "모델", "モデル"],
  "progress": ["进度", "Progress", "進度", "진행률", "進捗"],
};

const metadataLabels: Record<string, Parameters<Format>> = {
  "source": ["来源", "Source", "來源", "출처", "出典"],
  "sourceType": ["来源类别", "Source type", "來源類別", "출처 유형", "出典の種類"],
  "adapterName": ["适配器", "Adapter", "配接器", "어댑터", "アダプター"],
  "datasetLabel": ["数据集", "Dataset", "資料集", "데이터셋", "データセット"],
  "benchmarkMode": ["评测模式", "Evaluation mode", "評測模式", "평가 모드", "評価モード"],
  "suiteId": ["评测集编号", "Suite ID", "評測集編號", "평가 모음 ID", "評価セット ID"],
  "suiteLabel": ["评测集", "Suite", "評測集", "평가 모음", "評価セット"],
  "profileBatchScope": ["批次范围", "Batch scope", "批次範圍", "배치 범위", "バッチの範囲"],
  "targetCount": ["目标数", "Targets", "目標數", "대상 수", "対象数"],
  "laneCount": ["对比路数", "Comparison lanes", "對比路數", "비교 수", "比較数"],
  "okLanes": ["成功路数", "Successful lanes", "成功路數", "성공 수", "成功数"],
  "sampleCount": ["样本数", "Samples", "樣本數", "표본 수", "サンプル数"],
  "totalSteps": ["总步数", "Total steps", "總步數", "총 단계", "総ステップ数"],
  "runId": ["运行编号", "Run ID", "執行編號", "실행 ID", "実行 ID"],
  "candidateCount": ["候选数", "Candidates", "候選數", "후보 수", "候補数"],
  "jobCount": ["任务数", "Jobs", "任務數", "작업 수", "ジョブ数"],
  "query": ["查询", "Query", "查詢", "검색어", "クエリ"],
  "sessionCount": ["会话数", "Sessions", "工作階段數", "대화 수", "会話数"],
  "activeSessionId": ["当前会话", "Active session", "目前工作階段", "현재 대화", "現在の会話"],
  "workspaceMode": ["工作区模式", "Workspace mode", "工作區模式", "작업 공간 모드", "ワークスペースモード"],
  "chunkCount": ["片段数", "Chunks", "片段數", "구절 수", "チャンク数"],
  "hitCount": ["匹配数", "Matches", "符合數", "일치 수", "一致数"],
  "topScore": ["最高分", "Top score", "最高分", "최고 점수", "最高点"],
};

const systemTitles: Record<string, Parameters<Format>> = {
  "session:Session sync conflict": ["会话同步冲突", "Session sync conflict", "工作階段同步衝突", "대화 동기화 충돌", "会話の同期が競合しました"],
  "compare:Compare run started": ["对比已开始", "Compare run started", "對比已開始", "비교 시작", "比較を開始しました"],
  "compare:Compare run completed": ["对比已完成", "Compare run completed", "對比已完成", "비교 완료", "比較が完了しました"],
  "compare:Compare run failed": ["对比失败", "Compare run failed", "對比失敗", "비교 실패", "比較に失敗しました"],
  "benchmark:Benchmark run started": ["评测已开始", "Benchmark run started", "評測已開始", "평가 시작", "評価を開始しました"],
  "benchmark:Benchmark run completed": ["评测已完成", "Benchmark run completed", "評測已完成", "평가 완료", "評価が完了しました"],
  "benchmark:Benchmark run failed": ["评测失败", "Benchmark run failed", "評測失敗", "평가 실패", "評価に失敗しました"],
  "benchmark:Benchmark run stopped": ["评测已停止", "Benchmark run stopped", "評測已停止", "평가 중지", "評価を停止しました"],
  "benchmark:Benchmark run abandoned": ["评测已中断", "Benchmark run abandoned", "評測已中斷", "평가 중단", "評価が中断されました"],
  "finetune:Fine-tune job staged": ["微调任务已就绪", "Fine-tune job staged", "微調任務已就緒", "미세 조정 준비 완료", "微調整の準備ができました"],
  "finetune:Fine-tune worker started": ["微调已开始", "Fine-tune worker started", "微調已開始", "미세 조정 시작", "微調整を開始しました"],
  "finetune:Fine-tune job cancelled": ["微调任务已取消", "Fine-tune job cancelled", "微調任務已取消", "미세 조정 취소", "微調整をキャンセルしました"],
  "finetune:Adapter mounted to local runtime": ["本地服务已加载适配器", "Adapter mounted to local runtime", "本機服務已載入配接器", "로컬 서비스에 어댑터 로드됨", "ローカルサービスにアダプターを適用しました"],
  "finetune:Adapter detached and runtime released": ["已卸载适配器并释放运行资源", "Adapter detached and runtime released", "已卸載配接器並釋放執行資源", "어댑터와 실행 자원 해제", "アダプターを外し実行リソースを解放しました"],
  "finetune:Adapter detached from local runtime": ["已从本地服务卸载适配器", "Adapter detached from local runtime", "已從本機服務卸載配接器", "로컬 서비스에서 어댑터 해제", "ローカルサービスからアダプターを外しました"],
  "finetune:Community dataset imported": ["已导入社区数据集", "Community dataset imported", "已匯入社群資料集", "커뮤니티 데이터셋 가져오기 완료", "コミュニティのデータセットを取り込みました"],
  "finetune:Adapter chat inference completed": ["适配器对话推理完成", "Adapter chat inference completed", "配接器對話推論完成", "어댑터 대화 추론 완료", "アダプターによる会話の推論が完了しました"],
  "finetune:Adapter evaluation completed": ["适配器评测完成", "Adapter evaluation completed", "配接器評測完成", "어댑터 평가 완료", "アダプターの評価が完了しました"],
  "finetune:Adapter export verified": ["适配器导出验证通过", "Adapter export verified", "配接器匯出驗證通過", "어댑터 내보내기 검증 완료", "アダプターの書き出しを確認しました"],
  "finetune:Teacher distillation dataset generated": ["教师模型蒸馏数据集已生成", "Teacher distillation dataset generated", "教師模型蒸餾資料集已產生", "교사 모델 증류 데이터셋 생성 완료", "教師モデルの蒸留データセットを生成しました"],
  "model:Agent target scan completed": ["模型扫描完成", "Agent target scan completed", "模型掃描完成", "모델 검색 완료", "モデルのスキャンが完了しました"],
  "model:Agent target scan failed": ["模型扫描失败", "Agent target scan failed", "模型掃描失敗", "모델 검색 실패", "モデルのスキャンに失敗しました"],
  "model:Community model scan completed": ["社区模型扫描完成", "Community model scan completed", "社群模型掃描完成", "커뮤니티 모델 검색 완료", "コミュニティモデルの検索が完了しました"],
  "model:Model install directory cleaned": ["已清理模型安装目录", "Model install directory cleaned", "已清理模型安裝目錄", "모델 설치 폴더 정리 완료", "モデルのインストール先を整理しました"],
  "model:Model install verified": ["模型安装验证通过", "Model install verified", "模型安裝驗證通過", "모델 설치 확인 완료", "モデルのインストールを確認しました"],
  "model:Model install verification failed": ["模型安装验证失败", "Model install verification failed", "模型安裝驗證失敗", "모델 설치 확인 실패", "モデルのインストールを確認できません"],
  "model:Model install retried": ["已重试模型安装", "Model install retried", "已重試模型安裝", "모델 설치 다시 시도", "モデルのインストールを再試行しました"],
  "model:Model install started": ["模型安装已开始", "Model install started", "模型安裝已開始", "모델 설치 시작", "モデルのインストールを開始しました"],
  "provider:Provider release probe passed": ["服务发布检查通过", "Provider release probe passed", "服務發布檢查通過", "서비스 출시 검사 통과", "サービスのリリース確認に合格しました"],
  "provider:Provider release probe failed": ["服务发布检查失败", "Provider release probe failed", "服務發布檢查失敗", "서비스 출시 검사 실패", "サービスのリリース確認に失敗しました"],
  "provider:Provider health check passed": ["服务健康检查通过", "Provider health check passed", "服務健康檢查通過", "서비스 상태 검사 통과", "サービスの状態確認に合格しました"],
  "provider:Provider health check failed": ["服务健康检查失败", "Provider health check failed", "服務健康檢查失敗", "서비스 상태 검사 실패", "サービスの状態確認に失敗しました"],
  "provider:Provider Ops evidence snapshot captured": ["已保存服务检查快照", "Provider Ops evidence snapshot captured", "已儲存服務檢查快照", "서비스 검사 스냅샷 저장", "サービスの確認記録を保存しました"],
  "provider:Provider evidence retention applied": ["已应用服务记录保留规则", "Provider evidence retention applied", "已套用服務記錄保留規則", "서비스 기록 보관 규칙 적용", "サービスの記録保持ルールを適用しました"],
  "provider:Provider evidence snapshot integrity verified": ["服务快照完整性检查结束", "Provider evidence snapshot integrity verified", "服務快照完整性檢查結束", "서비스 스냅샷 무결성 검사 완료", "サービス記録の整合性確認が終了しました"],
  "provider:GA release evidence bundle written": ["已保存正式发布依据", "GA release evidence bundle written", "已儲存正式發布依據", "정식 출시 근거 저장", "正式リリースの根拠を保存しました"],
  "provider:Admin compatibility deletion signed off": ["旧管理接口清理已确认", "Admin compatibility deletion signed off", "舊管理介面清理已確認", "이전 관리 API 정리 승인", "旧管理 API の整理が承認されました"],
  "provider:Admin compatibility historical usage archived": ["旧管理接口历史用量已归档", "Admin compatibility historical usage archived", "舊管理介面歷程用量已封存", "이전 관리 API 사용량 보관", "旧管理 API の使用履歴を保存しました"],
  "provider:Admin compatibility usage cleared": ["旧管理接口用量记录已清理", "Admin compatibility usage cleared", "舊管理介面用量記錄已清理", "이전 관리 API 사용 기록 정리", "旧管理 API の使用記録を整理しました"],
};

const artifactLabels: Record<string, Parameters<Format>> = {
  "Benchmark report": ["评测报告", "Benchmark report", "評測報告", "평가 보고서", "評価レポート"],
  "Benchmark progress": ["评测进度", "Benchmark progress", "評測進度", "평가 진행률", "評価の進捗"],
  "Compare progress": ["对比进度", "Compare progress", "對比進度", "비교 진행률", "比較の進捗"],
  "Agent target catalog": ["模型目录", "Agent target catalog", "模型目錄", "모델 목록", "モデル一覧"],
  "Job bundle": ["任务包", "Job bundle", "任務包", "작업 묶음", "ジョブ一式"],
  "Job bundle JSON": ["任务清单 JSON", "Job bundle JSON", "任務清單 JSON", "작업 목록 JSON", "ジョブ一覧 JSON"],
  "Prepared dataset": ["已准备的数据集", "Prepared dataset", "已準備的資料集", "준비된 데이터셋", "準備済みデータセット"],
  "Worker log": ["运行日志", "Worker log", "執行記錄", "실행 로그", "実行ログ"],
  "Adapter output": ["适配器输出", "Adapter output", "配接器輸出", "어댑터 출력", "アダプター出力"],
  "Import source": ["导入来源", "Import source", "匯入來源", "가져온 출처", "取り込み元"],
  "Provider evidence snapshot export": ["服务快照导出", "Provider evidence snapshot export", "服務快照匯出", "서비스 스냅샷 내보내기", "サービス記録の書き出し"],
  "GA release evidence bundle": ["正式发布依据", "GA release evidence bundle", "正式發布依據", "정식 출시 근거", "正式リリースの根拠"],
  "Admin compatibility usage": ["旧管理接口用量", "Admin compatibility usage", "舊管理介面用量", "이전 관리 API 사용량", "旧管理 API 使用量"],
  "Admin compatibility archive": ["旧管理接口用量归档", "Admin compatibility archive", "舊管理介面用量封存", "이전 관리 API 보관 파일", "旧管理 API のアーカイブ"],
};

function serviceSummary({ title, summary }: ExperimentEvent, t: Format) {
  switch (title) {
    case "Session sync conflict":
      return summary.replace(/^(\d+) local vs (\d+) server sessions$/, t("本机 $1 个会话 · 服务端 $2 个", summary, "本機 $1 個工作階段 · 伺服器 $2 個", "로컬 대화 $1개 · 서버 $2개", "ローカルの会話 $1 件 · サーバー $2 件"));
    case "Compare run started":
      return summary.replace(/^(\d+) lanes? queued$/, t("$1 路已排队", summary, "$1 路已排入佇列", "비교 $1건 대기 중", "比較 $1 件が待機中"));
    case "Compare run completed":
    case "Compare run failed":
      return summary.replace(/^(\d+\/\d+) lanes returned output$/, t("$1 路已返回回答", summary, "$1 路已傳回回答", "$1건 응답 완료", "$1 件の回答を取得"));
    case "Benchmark run started":
      return summary.replace(/ · (\d+) targets?$/, t(" · $1 个评测对象", summary, " · $1 個評測對象", " · 평가 대상 $1개", " · 評価対象 $1 件"));
    case "Benchmark run completed":
    case "Benchmark run failed": {
      const match = /^(\d+) result groups · (prompt|dataset|suite)$/.exec(summary);
      if (!match) return summary;
      const mode = match[2] === "prompt" ? t("提示词", "Prompt", "提示詞", "프롬프트", "プロンプト")
        : match[2] === "dataset" ? t(...entities.dataset) : t("评测集", "Suite", "評測集", "평가 모음", "評価セット");
      return mode + " · " + t("结果组", "Result groups", "結果群組", "결과 그룹", "結果グループ") + " " + match[1];
    }
    case "Fine-tune worker started":
      return summary.replace(/ · (\d+) steps$/, t(" · $1 步", summary, " · $1 步", " · $1단계", " · $1 ステップ"));
    case "Fine-tune job cancelled":
      return summary.replace(/ stopped before completion$/, t(" · 提前停止", summary, " · 提前停止", " · 완료 전 중지", " · 完了前に停止"));
    case "Community dataset imported":
      return summary.replace(/ · (\d+) rows$/, t(" · $1 行", summary, " · $1 列", " · $1행", " · $1 行"));
    case "Adapter detached and runtime released":
      return summary.replace(/ was detached and the loaded local runtime was released\.$/, t(" · 已卸载并释放资源", summary, " · 已卸載並釋放資源", " · 어댑터와 자원 해제", " · 適用解除とリソース解放"));
    case "Adapter detached from local runtime":
      return summary.replace(/ was detached from the local target catalog\.$/, t(" · 已从本机目录中移除", summary, " · 已從本機目錄中移除", " · 로컬 목록에서 삭제됨", " · ローカル一覧から削除"));
    case "Adapter evaluation completed":
      return summary.replace(/^(\d+\/\d+) real adapter predictions · overlap F1 ([\d.]+)$/, t("适配器实测 $1 · 重叠 F1 $2", summary, "配接器實測 $1 · 重疊 F1 $2", "어댑터 실측 $1 · 중복 F1 $2", "アダプター実測 $1 · 重複 F1 $2"));
    case "Adapter chat inference completed":
      return summary.replace(/^Generated a real adapter response with (.+)\.$/, t("已使用 $1 生成回答", summary, "已使用 $1 產生回答", "$1 응답 생성 완료", "$1 で回答を生成しました"));
    case "Adapter export verified":
      return summary.replace(/^Exported and verified (.+) bytes in (.+)\.$/, t("$1 已导出并验证 · $2", summary, "$1 已匯出並驗證 · $2", "$1 내보내기 및 검증 완료 · $2", "$1 書き出しと検証完了 · $2"));
    case "Teacher distillation dataset generated":
      return summary.replace(/^Generated (\d+\/\d+) real teacher instruction rows for (.+)\.$/, t("$2 · 已生成 $1 条指令", summary, "$2 · 已產生 $1 筆指令", "$2 · 지시문 $1건 생성", "$2 · 指示 $1 件を生成"));
    case "Community model scan completed":
      return summary.replace(/^(\d+) candidates? discovered$/, t("找到 $1 个候选模型", summary, "找到 $1 個候選模型", "후보 모델 $1개 발견", "候補モデル $1 件を検出"));
    case "Agent target scan completed":
      return summary.replace(/^Local ([+]\d+ \/ -\d+); remote healthy (\d+\/\d+)(?:; skipped (\d+))?\.$/, (_, local: string, remote: string, skipped?: string) =>
        t("本机", "Local", "本機", "로컬", "ローカル") + " " + local + " · " + t("远端正常", "Remote healthy", "遠端正常", "원격 정상", "リモート正常") + " " + remote +
        (skipped ? " · " + t("已跳过", "Skipped", "已跳過", "건너뜀", "スキップ") + " " + skipped : ""));
    case "Provider health check passed":
    case "Provider health check failed":
    case "Provider release probe passed":
    case "Provider release probe failed":
      return summary.replace(/ · (\d+\/\d+) checks healthy · (connection-check|release-probe)$/, t(" · 检查通过 $1", summary, " · 檢查通過 $1", " · 검사 통과 $1", " · 合格 $1"));
    case "Provider evidence retention applied":
      return summary.replace(/^(\d+) -> (\d+); removed (\d+); protected (\d+)\.$/, t("$1 → $2 · 清理 $3 · 保护 $4", summary, "$1 → $2 · 清理 $3 · 保護 $4", "$1 → $2 · 삭제 $3 · 보호 $4", "$1 → $2 · 削除 $3 · 保護 $4"));
    default:
      return summary;
  }
}

// Translate only service-generated templates. User titles and content stay intact.
function eventCopy(event: ExperimentEvent, english: boolean, ui: Format){
  const {title,summary}=event;
  if (english) return {title, summary};
  if (event.kind === "session" && (title === "Session snapshot synced" || title === "Session snapshot force-overwritten")) {
    const match = /^(\d+) sessions? · (chat|compare) · active (.+)$/.exec(summary);
    const mode = match?.[2] === "chat" ? ui("对话", "Chat", "對話", "채팅", "チャット") : ui("对比", "Compare", "對比", "비교", "比較");
    return {
      title: title === "Session snapshot synced"
        ? ui("会话已同步", "Session snapshot synced", "工作階段已同步", "대화 동기화 완료", "会話を同期しました")
        : ui("已强制覆盖会话", "Session snapshot force-overwritten", "已強制覆寫工作階段", "대화를 강제로 덮어썼습니다", "会話を強制上書きしました"),
      summary: match ? ui(`${match[1]} 个会话`, summary, `${match[1]} 個工作階段`, `대화 ${match[1]}개`, `会話 ${match[1]} 件`) + " · " + mode + " · " + match[3] : summary,
    };
  }
  const template = systemTitles[event.kind + ":" + title];
  if (template) return { title: ui(...template), summary: serviceSummary(event, ui) };
  if (event.kind !== "retrieval") return {title, summary};
  switch(title){
    case "Knowledge document indexed": return {title:ui("文档已建立索引", "Knowledge document indexed", "文件已建立索引", "문서 색인 완료", "文書を登録しました"),summary:summary.replace(/ · (\d+) chunks?$/, ui(" · $1 个片段", " · $1 chunks", " · $1 個片段", " · 구절 $1개", " · $1 箇所"))};
    case "Knowledge query completed": return {title:ui("检索完成", "Knowledge query completed", "檢索完成", "검색 완료", "検索完了"),summary:summary.replace(/^(\d+) hits? · top score ([\d.]+)$/, ui("匹配 $1 个片段 · 最高分 $2", "$1 hits · top score $2", "匹配 $1 個片段 · 最高分 $2", "일치 $1건 · 최고 $2", "一致 $1 件 · 最高点 $2"))};
    case "Knowledge document removed":return {title:ui("已移除文档", "Knowledge document removed", "已移除文件", "문서 삭제됨", "文書を削除しました"),summary:summary.replace(/^Removed document (.+) from the retrieval index\.$/,ui("已从检索索引移除 $1", "Removed $1", "已從檢索索引移除 $1", "$1 삭제 완료", "$1 を削除しました"))};
    case "Knowledge path imported":return {title:ui("本机文档已导入", "Knowledge path imported", "本機文件已匯入", "로컬 문서를 가져왔습니다", "ローカル文書を読み込みました"),summary:summary.replace(/^(\d+) documents? indexed from (file|directory)$/, ui("已为 $1 篇文档建立索引", "$1 documents indexed", "已為 $1 篇文件建立索引", "문서 $1개 색인 완료", "文書 $1 件を登録しました"))};
    default:return {title,summary};
  }
}

function formatDateTime(value: string | undefined, locale:string) {
  if (!value) return "--";
  try {
    return new Date(value).toLocaleString(locale, {month:"short", day:"numeric",year:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
  } catch {
    return value;
  }
}

function statusMatchesFilter(
  status: ExperimentEventStatus,
  filter: StatusFilter,
) {
  if (filter === "all") return true;
  if (filter === "active") return status === "started";
  if (filter === "success") return status === "completed" || status === "saved";
  return status === "failed" || status === "cancelled" || status === "conflict";
}

function statusTone(status: ExperimentEventStatus) {
  if (status === "completed" || status === "saved") {
    return "bg-emerald-400/10 text-emerald-100";
  }
  if (status === "failed" || status === "conflict") {
    return "bg-rose-400/10 text-rose-100";
  }
  if (status === "started") return "bg-cyan-400/10 text-cyan-100";
  return "bg-amber-400/10 text-amber-100";
}

function metadataChips(ui: Format, metadata?: ExperimentEvent["metadata"]) {
  if (!metadata) return [] as string[];
  const preferred = [
    "source",
    "sourceType",
    "adapterName",
    "datasetLabel",
    "benchmarkMode",
    "suiteId",
    "suiteLabel",
    "profileBatchScope",
    "targetCount",
    "laneCount",
    "okLanes",
    "sampleCount",
    "totalSteps",
    "runId",
  ];
  const chips: string[] = [];
  for (const key of preferred) {
    const value = metadata[key];
    if (value === undefined || value === null || value === "") continue;
    chips.push(`${Object.hasOwn(metadataLabels, key) ? ui(...metadataLabels[key]) : key} · ${String(value)}`);
  }
  for (const [key, value] of Object.entries(metadata)) {
    if (chips.length >= 8) break;
    if (preferred.includes(key)) continue;
    if (value === undefined || value === null || value === "") continue;
    if (typeof value === "string" && value.length > 80) continue;
    chips.push(`${Object.hasOwn(metadataLabels, key) ? ui(...metadataLabels[key]) : key} · ${String(value)}`);
  }
  return chips.slice(0, 8);
}

export function ExperimentTimelinePanel({
  locale,
  showRetention = false,
}: ExperimentTimelinePanelProps) {
  const ui = useInterfaceText();
  const text = useMemo(() => ({
    loadError: ui("刷新失败，请检查连接后重试。", "Could not refresh records. Check the connection and retry.", "重新整理失敗，請檢查連線後重試。", "기록을 새로고침하지 못했습니다. 연결을 확인하세요.", "履歴を更新できません。接続を確認してください。"),
    noRecords: ui("暂无记录。完成对比或评测后，可在这里查看结果。", "Run a comparison or evaluation to see its history here.", "暫無記錄。完成對比或評測後，可在這裡檢視結果。", "비교 또는 평가를 실행하면 기록이 표시됩니다.", "比較や評価を実行すると履歴が表示されます。"),
    clearFilters: ui("清除筛选", "Clear filters", "清除篩選", "필터 지우기", "絞り込みを解除"),
    title: ui("最近活动", "Recent activity", "最近活動", "최근 활동", "最近のアクティビティ"),
    subtitle: ui("筛选范围为最近 120 条记录。", "Filters apply to the latest 120 entries.", "篩選範圍為最近 120 條記錄。", "최근 120건을 필터링합니다.", "直近 120 件が対象です。"),
    refresh: ui("刷新", "Refresh", "重新整理", "새로고침", "更新"),
    loading: ui("加载中...", "Loading...", "載入中…", "불러오는 중…", "読み込み中…"),
    empty: ui("没有符合条件的记录。", "No timeline events match the current filters.", "沒有符合條件的記錄。", "일치하는 기록이 없습니다.", "該当する履歴がありません。"),
    all: ui("全部", "All", "全部", "전체", "すべて"),
    active: ui("运行中", "Active", "執行中", "실행 중", "実行中"),
    success: ui("成功", "Success", "成功", "성공", "成功"),
    failed: ui("需处理", "Needs review", "需處理", "확인 필요", "要確認"),
    session: ui("会话", "Session", "會話", "대화", "会話"),
    compare: ui("对比", "Compare", "對比", "비교", "比較"),
    benchmark: ui("评测", "Benchmark", "評測", "평가", "評価"),
    finetune: ui("微调", "Fine-tune", "微調", "미세 조정", "微調整"),
    retrieval: ui("检索", "Retrieval", "檢索", "검색", "検索"),
    model: ui("模型", "Models", "模型", "모델", "モデル"),
    provider: ui("服务商", "Provider", "服務商", "공급자", "プロバイダー"),
    targets: ui("模型", "Targets", "模型", "모델", "モデル"),
    metadata: ui("运行参数", "Run metadata", "執行參數", "실행 설정", "実行設定"),
    artifacts: ui("输出文件", "Artifacts", "輸出檔案", "출력 파일", "出力ファイル"),
    links: ui("关联任务", "Cross-links", "關聯任務", "관련 작업", "関連タスク"),
    retention: ui("记录保留与清理", "Retention policy", "記錄保留與清理", "기록 보관 및 정리", "履歴の保持と整理"),
    applyRetention: ui("清理记录", "Apply retention", "清理記錄", "기록 정리", "履歴を整理"),
    maxEvents: ui("最多保留条数", "Recent event cap", "最多保留條數", "최대 보관 건수", "保持件数の上限"),
    maxAgeDays: ui("最长保留天数", "Max age (days)", "最長保留天數", "최대 보관 일수", "保持日数の上限"),
    preserveFailures: ui("保留失败及冲突记录", "Preserve failures", "保留失敗及衝突記錄", "실패 및 충돌 기록 보관", "失敗と競合の履歴を保持"),
    preserveArtifacts: ui("保留关联文件的记录", "Preserve artifact events", "保留關聯檔案的記錄", "파일에 연결된 기록 보관", "ファイルに関連する履歴を保持"),
    retentionFailed: ui("清理失败，请刷新后重试。", "Retention update failed.", "清理失敗，請重新整理後重試。", "정리하지 못했습니다. 새로고침하고 다시 시도하세요.", "整理できません。更新して再試行してください。"),
  }), [ui]);

  const en = locale.startsWith("en");
  const [loadFailed, setLoadFailed] = useState(false);
  const [events, setEvents] = useState<ExperimentEvent[]>([]);
  const [pending, setPending] = useState(true);
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [retentionPending, setRetentionPending] = useState(false);
  const [retentionError, setRetentionError] = useState("");
  const [retentionResult, setRetentionResult] =
    useState<ExperimentRetentionResult | null>(null);
  const [retentionPolicy, setRetentionPolicy] = useState<ExperimentRetentionPolicy>({
    maxEvents: 500,
    maxAgeDays: 90,
    preserveFailures: true,
    preserveArtifacts: true,
  });

  const loadTimeline = useCallback(async () => {
    setPending(true);
    try {
      const response = await fetch("/api/experiments?limit=120", {
        cache: "no-store",
      });
      const payload = (await response.json()) as TimelineResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load timeline.");
      }
      setEvents(payload.events || []);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    } finally {
      setPending(false);
    }
  }, []);

  const applyRetention = useCallback(async () => {
    const { maxAgeDays, maxEvents } = retentionPolicy;
    const confirmation = ui(
      `清理超过 ${maxAgeDays} 天或超出最近 ${maxEvents} 条的未保护记录？此操作影响所有记录，包括筛选范围外的记录，且无法撤销。`,
      `Remove unprotected entries older than ${maxAgeDays} days or beyond the latest ${maxEvents}? This affects all entries, including those outside these filters, and cannot be undone.`,
      `清除超過 ${maxAgeDays} 天或不在最近 ${maxEvents} 筆之內的未保護記錄？包含篩選外的記錄，且無法復原。`,
      `${maxAgeDays}일이 지났거나 최근 ${maxEvents}건에 없는 보호되지 않은 기록을 삭제할까요? 필터 외 기록도 포함되며 되돌릴 수 없습니다.`,
      `${maxAgeDays} 日を超えるか最新 ${maxEvents} 件から外れた未保護の履歴を削除しますか？絞り込みの対象外も含まれ、元に戻せません。`,
    );
    if (!window.confirm(confirmation)) return;
    setRetentionResult(null);
    setRetentionPending(true);
    setRetentionError("");
    try {
      const response = await fetch("/api/experiments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "apply-retention", policy: retentionPolicy }),
      });
      const payload = (await response.json()) as {
        error?: string;
        retention?: ExperimentRetentionResult;
      };
      if (!response.ok || !payload.retention) {
        throw new Error(payload.error || "Retention failed.");
      }
      setRetentionResult(payload.retention);
      await loadTimeline();
    } catch (error) {
      setRetentionError(
        error instanceof Error ? error.message : text.retentionFailed,
      );
    } finally {
      setRetentionPending(false);
    }
  }, [ui, loadTimeline, retentionPolicy, text.retentionFailed]);

  useEffect(() => {
    void loadTimeline();
    const timer = window.setInterval(() => {
      void loadTimeline();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadTimeline]);

  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const clearFilters = () => { setKindFilter("all"); setStatusFilter("all"); setQuery(""); };
  const filteredEvents = useMemo(
    () =>
      events.filter((event) => {
        const copy = eventCopy(event,en,ui);
        const kindOk = kindFilter === "all" || event.kind === kindFilter;
        return kindOk && statusMatchesFilter(event.status, statusFilter) &&
          (!search || [event.title, event.summary,copy.title,copy.summary, ...(event.targetIds ?? [])].join(" ").toLowerCase().includes(search));
      }),
    [events, kindFilter, statusFilter, search,en,ui],
  );

  const kindLabel = useCallback(
    (kind: KindFilter) => {
      if (kind === "all") return text.all;
      return text[kind];
    },
    [text],
  );

  const statusLabel = useCallback(
    (status: StatusFilter) => {
      if (status === "all") return text.all;
      return text[status];
    },
    [text],
  );

  return (
    <div className="activity-log rounded-3xl border border-white/10 bg-slate-950/70 p-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white"><StudioIcon name="history" size={18}/>{text.title}</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
            {text.subtitle}
          </p>
        </div>
        <button
          type="button"
          disabled={pending}
          onClick={() => void loadTimeline()}
          className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:bg-white/10"
        >
          <StudioIcon name="refresh" size={15}/>{pending && !events.length ? text.loading : text.refresh}
        </button>
          <RowDensity scope="events" />
          <PanelFocus panel=".activity-log" title={text.title} />
      </div>

      <div className="timeline-filters">
        <div role="group" aria-label={ui("类型", "Type", "類型", "유형", "種類")} className="flex flex-wrap gap-2">
          <span>{ui("类型", "Type", "類型", "유형", "種類")}</span>
          {KIND_FILTERS.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={kindFilter === kind}
              onClick={() => setKindFilter(kind)}
              className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                kindFilter === kind
                  ? "border-cyan-300/40 bg-cyan-400/15 text-cyan-50"
                  : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
            >
              {kindLabel(kind)}
            </button>
          ))}
        </div>
        <div role="group" aria-label={ui("状态", "Status", "狀態", "상태", "状態")} className="flex flex-wrap gap-2">
          <span>{ui("状态", "Status", "狀態", "상태", "状態")}</span>
          {STATUS_FILTERS.map((status) => (
            <button
              key={status}
              type="button"
              aria-pressed={statusFilter === status}
              onClick={() => setStatusFilter(status)}
              className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                statusFilter === status
                  ? "border-violet-300/40 bg-violet-400/15 text-violet-50"
                  : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
            >
              {statusLabel(status)}
            </button>
          ))}
        </div>
      </div>

      <div className="history-search">
        <label className="activity-query"><StudioIcon name="search" size={16}/>
        <input type="search" value={query} aria-label={ui("搜索最近活动", "Search recent activity", "搜尋最近活動", "최근 활동 검색", "最近のアクティビティを検索")}
          placeholder={ui("搜索任务、摘要或模型 ID", "Search by task, summary or model ID", "搜尋任務、摘要或模型 ID", "작업, 요약 또는 모델 ID 검색", "タスク、要約、モデル ID で検索")}
          onChange={event => setQuery(event.target.value)} /></label>
        <span role="status">{ui("已显示", "Showing", "已顯示", "표시 중", "表示中")} {filteredEvents.length} / {events.length}</span>
        {(query || statusFilter !== "all" || kindFilter !== "all") &&
          <button type="button" onClick={clearFilters}>{text.clearFilters}</button>}
      </div>
      {showRetention ? (
        <details className="mt-4 border-y border-white/10 py-3">
          <summary className="cursor-pointer text-sm text-slate-300">{text.retention}</summary>
          <form className="mt-3" onSubmit={(event) => { event.preventDefault(); void applyRetention(); }}>
          <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-amber-200">
                {ui("清理范围包括筛选以外的记录。", "Applies to all records, regardless of filters.", "清理範圍包括篩選以外的記錄。", "필터 밖의 기록도 정리됩니다.", "絞り込みの対象外の履歴も削除されます。")}
              </p>
              {retentionResult ? (
                <p className="mt-2 text-xs text-slate-400">
                  {retentionResult.beforeCount} → {retentionResult.afterCount} · {retentionResult.removedCount} {ui("条已清理", "removed", "條已清理", "건 삭제됨", "件を削除")} · {retentionResult.protectedCount} {ui("条受保护", "protected", "條受保護", "건 보호됨", "件を保護")}
                </p>
              ) : null}
              {retentionError ? (
                <p className="mt-2 text-xs text-rose-200">{retentionError}</p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs text-slate-400">
                <span className="mb-1 block">{text.maxEvents}</span>
                <input type="number" min={50} max={5000} value={retentionPolicy.maxEvents} onChange={(event) => setRetentionPolicy((current) => ({ ...current, maxEvents: Number(event.target.value) }))} className="w-28 rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-slate-100" />
              </label>
              <label className="text-xs text-slate-400">
                <span className="mb-1 block">{text.maxAgeDays}</span>
                <input type="number" min={7} max={730} value={retentionPolicy.maxAgeDays} onChange={(event) => setRetentionPolicy((current) => ({ ...current, maxAgeDays: Number(event.target.value) }))} className="w-28 rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-slate-100" />
              </label>
              <label className="flex items-center gap-2 pb-2 text-xs text-slate-300"><input type="checkbox" checked={retentionPolicy.preserveFailures} onChange={(event) => setRetentionPolicy((current) => ({ ...current, preserveFailures: event.target.checked }))} />{text.preserveFailures}</label>
              <label className="flex items-center gap-2 pb-2 text-xs text-slate-300"><input type="checkbox" checked={retentionPolicy.preserveArtifacts} onChange={(event) => setRetentionPolicy((current) => ({ ...current, preserveArtifacts: event.target.checked }))} />{text.preserveArtifacts}</label>
              <button type="submit" disabled={retentionPending} className="rounded-xl border border-amber-300/20 bg-amber-400/10 px-4 py-2 text-sm font-semibold text-amber-50 hover:bg-amber-400/20 disabled:cursor-wait disabled:opacity-60">
                {retentionPending ? text.loading : text.applyRetention}
              </button>
            </div>
          </div>
          </form>
        </details>
      ) : null}

      {loadFailed && <p role="alert" className="mt-3 text-sm text-amber-200">{text.loadError} {events.length > 0 && (ui("下方为上次加载的记录。", "Showing previous results.", "下方為上次載入的記錄。", "이전에 불러온 기록입니다.", "前回読み込んだ履歴です。"))}</p>}
      <div className="activity-rows mt-5 grid gap-3 xl:grid-cols-2">
        {filteredEvents.length ? (
          filteredEvents.map((event) => {
            const chips = metadataChips(ui, event.metadata);
            const copy = eventCopy(event,en,ui);
            return (
              <div
                key={event.id} data-event={event.kind} data-state={event.status}
                className="min-w-0 break-words rounded-xl border border-white/10 bg-black/20 px-4 py-3"
              >
                <i className="event-glyph"><StudioIcon name={kindIcon[event.kind]} size={18}/></i>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] uppercase tracking-[0.22em] text-slate-300">
                      {text[event.kind]}
                    </span>
                    <span
                      className={`event-status rounded-full px-2 py-1 text-[10px] uppercase tracking-[0.18em] ${statusTone(
                        event.status,
                      )}`}
                    >
                      <StudioIcon size={13} name={event.status==="conflict"||event.status==="failed"?"alert":event.status==="started"?"clock":event.status==="cancelled"?"close":"check"}/>
                      {ui(...EVENT_STATUS[event.status])}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {formatDateTime(event.at, locale)}
                  </p>
                </div>
                <p className="mt-3 text-sm font-semibold text-white">
                  {copy.title}
                </p>
                <p className="mt-2 text-xs leading-6 text-slate-300">
                  {copy.summary}
                </p>
                {(copy.title !== event.title || copy.summary !== event.summary) && (
                  <details className="mt-2 text-xs text-slate-400">
                    <summary className="cursor-pointer">{ui("查看原始记录", "Original record", "檢視原始記錄", "원본 기록 보기", "元の記録を表示")}</summary>
                    <p dir="auto" className="mt-1 [overflow-wrap:anywhere]">{event.title}</p>
                    <p dir="auto" className="whitespace-pre-wrap [overflow-wrap:anywhere]">{event.summary}</p>
                  </details>
                )}
                {event.targetIds?.length ? (
                  <div className="mt-3 flex flex-wrap gap-2 text-[10px] uppercase tracking-[0.14em] text-slate-400">
                    <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5">
                      {text.targets}: {event.targetIds.length}
                    </span>
                    {event.targetIds.slice(0, 3).map((targetId) => (
                      <span
                        key={targetId}
                        className="max-w-[220px] truncate rounded-full border border-white/10 bg-white/5 px-2 py-0.5"
                      >
                        {targetId}
                      </span>
                    ))}
                  </div>
                ) : null}
                {chips.length ? (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs text-slate-400">{text.metadata}</summary>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {chips.map((chip) => (
                        <span
                          key={chip}
                          className="max-w-full break-all rounded-full border border-white/10 bg-black/20 px-2 py-1 text-[10px] text-slate-300"
                        >
                          {chip}
                        </span>
                      ))}
                    </div>
                  </details>
                ) : null}
                {event.artifacts?.length ? (
                  <div className="mt-3 rounded-2xl border border-cyan-300/10 bg-cyan-400/[0.035] p-3">
                    <p className="text-[10px] uppercase tracking-[0.22em] text-cyan-200/70">
                      {text.artifacts} · {event.artifacts.length}
                    </p>
                    <div className="mt-2 space-y-1.5">
                      {event.artifacts.slice(0, 4).map((artifact, index) => {
                        const role = Object.hasOwn(roles, artifact.role) ? ui(...roles[artifact.role]) : artifact.role;
                        const description = Object.hasOwn(artifactLabels, artifact.label) ? ui(...artifactLabels[artifact.label]) : artifact.label;
                        const label = role + " · " + description;
                        return artifact.kind === "api" || artifact.kind === "url" ? (
                          <a
                            key={`${artifact.uri}:${index}`}
                            href={artifact.uri}
                            target={artifact.kind === "url" ? "_blank" : undefined}
                            rel={artifact.kind === "url" ? "noreferrer" : undefined}
                            className="block truncate text-[11px] text-cyan-100 transition hover:text-white"
                            title={artifact.label + " · " + artifact.uri}
                          >
                            {label}
                          </a>
                        ) : (
                          <p
                            key={`${artifact.uri}:${index}`}
                            className="truncate text-[11px] text-slate-300"
                            title={artifact.label + " · " + artifact.uri}
                          >
                            {label}
                          </p>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
                {event.links?.length ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {event.links.slice(0, 6).map((link) => {
                      const href = resolveExperimentLinkHref(link);
                      const relation = Object.hasOwn(relations, link.relation) ? ui(...relations[link.relation]) : link.relation;
                      const entity = Object.hasOwn(entities, link.entityType) ? ui(...entities[link.entityType]) : link.entityType;
                      const label = [relation, entity, link.label || link.id].join(" · ");
                      return href ? (
                        <Link key={`${link.relation}:${link.entityType}:${link.id}`} href={href} className="max-w-full truncate rounded-full border border-violet-300/15 bg-violet-400/[0.06] px-2 py-1 text-[10px] text-violet-100 transition hover:bg-violet-400/15" title={link.id}>
                          {label}
                        </Link>
                      ) : (
                        <span key={`${link.relation}:${link.entityType}:${link.id}`} className="max-w-full truncate rounded-full border border-violet-300/15 bg-violet-400/[0.06] px-2 py-1 text-[10px] text-violet-100" title={link.id}>{label}</span>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })
        ) : !loadFailed ? (
          <div className="activity-empty col-span-full py-5 text-center text-sm text-slate-400">
            <SurfaceSymbol name={events.length ? "search" : "history"} />
            <p>{events.length ? text.empty : pending ? text.loading : text.noRecords}</p>
            {!!events.length && (
              <button type="button" className="mt-2 text-cyan-200 underline" onClick={clearFilters}>
                {text.clearFilters}
              </button>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
