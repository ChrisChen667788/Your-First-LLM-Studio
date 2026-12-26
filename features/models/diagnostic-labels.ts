import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";

/** Localize known state identifiers only. Keep unrecognized keys intact. */
export function diagnosticLabel(locale: AppLocale) {
  const t = interfaceText(locale);
  const labels: Record<string, string> = {
    checking: t("检查中", "Checking", "檢查中", "확인 중", "確認中"),
    hold: t("待核验", "Pending review", "待核驗", "확인 필요", "要確認"),
    pass: t("通过", "Passed", "通過", "통과", "合格"),
    "evidence-needed": t("缺少记录", "Missing records", "缺少記錄", "기록 부족", "記録不足"),
    "baseline-needed": t("缺少基线", "Needs baseline", "缺少基準", "기준 필요", "基準なし"),
    incomplete: t("不完整", "Incomplete", "不完整", "미완료", "未完了"),
    complete: t("完整", "Complete", "完整", "완료", "完了"),
    comparable: t("可比较", "Comparable", "可比較", "비교 가능", "比較可能"),
    cancel: t("取消", "Cancel", "取消", "취소", "取消"),
    resume: t("恢复", "Resume", "復原", "재개", "再開"),
    restart: t("重启", "Restart", "重新啟動", "다시 시작", "再起動"),
    load: t("加载", "Load", "載入", "로드", "読み込み"),
    unload: t("卸载", "Unload", "卸載", "해제", "解放"),
    benchmark: t("评测", "Benchmark", "評測", "평가", "評価"),
    safe: t("可安全重启", "Restart safe", "可安全重新啟動", "안전한 재시작", "再起動可能"),
    "ready-to-resume": t("可恢复", "Ready to resume", "可復原", "재개 가능", "再開可能"),
    resumed: t("已恢复", "Resumed", "已復原", "재개됨", "再開済み"),
    completed: t("已完成", "Completed", "已完成", "완료됨", "完了"),
    cancelled: t("已取消", "Cancelled", "已取消", "취소됨", "取消済み"),
    failed: t("失败", "Failed", "失敗", "실패", "失敗"),
    authenticatedHubReceipt: t("来源认证", "Source authentication", "來源驗證", "출처 인증", "取得元の認証"),
    immutableRevision: t("固定版本", "Pinned revision", "固定版本", "고정 버전", "固定バージョン"),
    multiFileChecksumReceipt: t("逐文件校验", "File checksums", "逐檔驗證", "파일별 검증", "ファイル別検証"),
    physicalMigrationReceipt: t("外置盘写入", "External drive write", "外接磁碟寫入", "외장 드라이브 쓰기", "外部ドライブ書き込み"),
    sourceDestinationBound: t("迁移路径", "Migration path", "移轉路徑", "이동 경로", "移行パス"),
    directoryDigestBound: t("目录摘要", "Directory hash", "目錄摘要", "디렉터리 해시", "ディレクトリハッシュ"),
    fileSetAndChecksumsBound: t("文件清单一致性", "Manifest integrity", "檔案清單一致性", "파일 목록 무결성", "一覧の整合性"),
    ownershipVolumeBound: t("外置盘归属", "Drive ownership", "外接磁碟歸屬", "드라이브 소유권", "ドライブの所有情報"),
    immutableAuthenticatedHubReceipt: t("来源与版本", "Source and revision", "來源與版本", "출처와 버전", "取得元とバージョン"),
    multiFileChecksumsBound: t("多文件校验", "File integrity", "多檔驗證", "파일 검증", "ファイルの整合性"),
    reconciledHubSession: t("下载记录核对", "Download reconciliation", "下載記錄核對", "다운로드 기록 확인", "ダウンロード履歴の照合"),
    sourceManifestRehearsed: t("来源清单", "Source manifest", "來源清單", "출처 목록", "取得元一覧"),
    transferSchedulerRehearsed: t("传输调度", "Transfer scheduling", "傳輸排程", "전송 예약", "転送スケジュール"),
    contentDeduplicationRehearsed: t("文件去重", "Deduplication", "檔案去重", "중복 제거", "重複排除"),
    placementMigrationRehearsed: t("存储迁移", "Storage migration", "儲存移轉", "저장소 이전", "ストレージ移行"),
    compatibilityPreflightRehearsed: t("兼容性预检", "Compatibility check", "相容性預檢", "호환성 검사", "互換性確認"),
    removalLifecycleRehearsed: t("隔离与清理", "Isolation and cleanup", "隔離與清理", "격리 및 정리", "隔離と整理"),
    activationRollbackRehearsed: t("启用与回退", "Activation and rollback", "啟用與回復", "활성화와 롤백", "有効化とロールバック"),
  };
  return (code: string) => (Object.hasOwn(labels, code) ? labels[code] : code);
}
