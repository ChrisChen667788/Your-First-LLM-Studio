import type { useInterfaceText } from "@/components/layout/LocaleProvider";

export function inspectionCopy(t:ReturnType<typeof useInterfaceText>){
  const filters={
    all:t("全部组","All groups","全部群組","모든 그룹","すべての組"),
    fix:t("需修正","Resolve errors","需修正","오류 수정","要修正"),
    copy:t("重复件","Copies","重複檔","중복본","重複"),
    gap:t("缺资料","Missing evidence","缺資料","자료 누락","資料不足"),
    ready:t("可核实","Ready to verify","可核實","확인 가능","照合可能"),
    excluded:t("无需补件","No documents due","無需補件","보완 불필요","追加不要"),
  };
  const problem={
    size:t("请重新导出非空文件，最多 8 KiB。","Export again. Use a nonempty file up to 8 KiB.","請重新匯出非空檔案，最多 8 KiB。","비어 있지 않은 8 KiB 이하 파일을 다시 내보내세요.","空でない 8 KiB 以下のファイルを再出力してください。"),
    json:t("检查文件是否完整，使用未经编辑的 JSON。","Check for a partial file. Use the unedited JSON.","檢查檔案是否完整，使用未編輯的 JSON。","파일이 완전한지 확인하고 원본 JSON을 사용하세요.","欠落を確認し、未編集の JSON を使ってください。"),
    invalid:t("请从首用或复访页重新导出原件。","Export the original again from first use or follow-up.","請從首用或回訪頁重新匯出原件。","첫 사용 또는 재방문 화면에서 원본을 다시 내보내세요.","初回または再訪の画面から原本を再出力してください。"),
    conflict:t("核对首次记录及对应的复访回答。","Match the initial record to its response.","核對首次紀錄及對應的回訪回答。","첫 기록과 재방문 답변을 대조하세요.","初回記録と再訪回答を照合してください。"),
    copy:t("首份在前，副本自动忽略。","First file listed first. Copies are ignored.","首份在前，副本自動略過。","첫 파일 이후 중복본은 제외됩니다.","先頭以外の重複分は除外されます。"),
    kind:t("本人或内部演练","Participant or rehearsal","本人或內部演練","참여자 또는 내부 연습","本人または内部検証"),
    timing:t("首用步骤或用时","First-use steps or timing","首用步驟或用時","첫 사용 단계 또는 시간","初回の手順または時間"),
    help:t("首用时是否求助","First-use assistance","首用時是否求助","첫 사용 중 도움 여부","初回の補助の有無"),
    block:t("首用受阻步骤或原因","First-use blocker or stage","首用受阻步驟或原因","첫 사용 중 막힌 단계 또는 원인","初回につまずいた手順または原因"),
    outcome:t("首次判断","Initial conclusion","首次判斷","첫 판단","初回の判断"),
    reply:t("复访回答","Follow-up response","回訪回答","재방문 답변","再訪回答"),
    feedback:t("补充反馈","Additional feedback","補充意見","추가 의견","追加の意見"),
    cause:t("中断原因","Interruption cause","中斷原因","중단 원인","中断理由"),
    retries:t("重试次数","Retry count","重試次數","재시도 횟수","再試行回数"),
    before:t("首轮运行与配置","Initial run and settings","首輪執行與設定","첫 실행과 설정","初回実行と設定"),
    after:t("新候选运行与配置","New candidate run and settings","新候選執行與設定","새 후보 실행과 설정","新候補の実行と設定"),
    coverage:t("共用题或旧错覆盖","Shared tasks or failure coverage","共用題或舊錯覆蓋","공통 문항 또는 오답 범위","共通課題または誤答範囲"),
    consent:t("最终选择或样本授权","Final choice or sample consent","最終選擇或樣本授權","최종 선택 또는 문항 동의","最終選択または課題の同意"),
    denial:t("运行凭据与未复用、无机会或失访记录矛盾","Runs contradict a non-return, no opportunity or lost contact","執行憑據與未重用、無機會或失聯紀錄矛盾","실행 기록과 미사용·기회 없음·연락 불가 답변이 상충함","実行と未利用・機会なし・連絡不能の回答が矛盾"),
    report:t("跨编号共用报告标识","Report reference shared across IDs","跨編號共用報告識別碼","서로 다른 ID 간 보고서 공유","別 ID で報告識別子を共有"),
    job:t("跨编号共用作业标识","Job reference shared across IDs","跨編號共用作業識別碼","서로 다른 ID 간 작업 공유","別 ID でジョブ識別子を共有"),
    log:t("跨编号共用日志标识","Log reference shared across IDs","跨編號共用日誌識別碼","서로 다른 ID 간 로그 공유","別 ID でログ識別子を共有"),
  };
  const advice={
    unfinished:t("先核对首次比较是否完成。","Check whether the first comparison finished.","先核對首次比較是否完成。","첫 비교가 끝났는지 확인하세요.","初回比較の完了を確認してください。"),
    unanswered:t("缺少回答，不能推断未复用。","No response. Reuse is unknown.","缺少回答，無法推斷未重用。","답변이 없어 재사용 여부를 알 수 없습니다.","回答がなく、再利用の有無は不明です。"),
    noOrigin:t("已有两轮记录，仍需本人说明复用方式。","Two runs found. The participant still needs to describe how they returned.","已有兩輪紀錄，仍需本人說明重用方式。","실행은 두 번이지만 본인의 재사용 방식 답변이 필요합니다.","実行は 2 回。再利用の経緯は本人の回答が必要です。"),
    lost:t("失访。保留未知，不计入机会。","Lost contact. Excluded as unknown.","失聯。保留未知，不計入機會。","연락이 닿지 않아 미확인으로 제외합니다.","連絡不能。未確認として除外します。"),
    none:t("尚无换模机会，无需补交运行凭据。","No switch opportunity yet. No run records needed.","尚無換模機會，無需補交執行憑據。","교체 기회가 없어 실행 기록이 필요 없습니다.","切替機会はまだなく、実行記録は不要です。"),
    assisted:t("他人代跑。可核实机会，不算本人复访。","Proxy run. Verify the opportunity only.","他人代跑。可核實機會，不算本人回訪。","대리 실행입니다. 교체 기회만 확인하세요.","代理実行。切替機会のみ確認します。"),
    declined:t("有机会但未复用。保留这次机会。","Did not reuse. Keep this opportunity in the count.","有機會但未重用。保留這次機會。","재사용하지 않았지만 교체 기회에 포함합니다.","再利用なし。機会の集計には含めます。"),
    noProof:t("只有回答。核实机会时可另核两轮记录。","Response only. Check the opportunity and any separate two-run evidence.","只有回答。核實機會時可另核兩輪紀錄。","답변만 있습니다. 기회와 별도 실행 기록을 확인하세요.","回答のみ。機会と別途保存した実行記録を確認してください。"),
    legacy:t("旧记录缺少复测范围，不能推断覆盖。","Older format. Failure coverage is unknown.","舊紀錄缺少複測範圍，無法推斷覆蓋。","이전 형식이라 오답 재시험 범위를 알 수 없습니다.","旧形式のため誤答の再試験範囲は不明です。"),
    missing:t("待复测旧错","Failures left to retest","待複測舊錯","다시 확인할 오답","再試験が必要な誤答"),
    decision:t("缺少最终选择确认。仅在本人同意后补充。","Final choice not confirmed. Add only with consent.","缺少最終選擇確認。僅在本人同意後補充。","최종 선택 미확인. 본인 동의 후에만 추가하세요.","最終選択が未確認です。本人の同意後にのみ追加してください。"),
    self:t("核对是否主动沿用了题单或旧错。","Check whether tasks or failures were reused voluntarily.","核對是否主動沿用了題組或舊錯。","문항 또는 오답을 자발적으로 재사용했는지 확인하세요.","課題や誤答を自主的に再利用したか確認してください。"),
    reminded:t("核对提醒后的本人复测，与主动复用分列。","Confirm a personal return after a reminder. Keep separate from voluntary reuse.","核對提醒後的本人複測，與主動重用分列。","알림 후 본인이 재시험했는지 확인하고 자발적 재사용과 구분하세요.","通知後の本人の再試験を確認し、自主的再利用と分けます。"),
  };
  return {filters, problem, advice};
}
