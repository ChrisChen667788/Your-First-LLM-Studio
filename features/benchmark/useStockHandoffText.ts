import {useInterfaceText} from "@/components/layout/LocaleProvider";
import {useStockFailureLabels} from "./useStockFailureLabels";

export function useStockStageLabels(){
  const t=useInterfaceText();
  return {
    "budget-check":t("检查时限","Time check","檢查時限","제한 시간 확인","制限時間の確認"),
    catalog:t("目录预检","Catalog preflight","目錄預檢","모델 목록 사전 확인","一覧の事前確認"),
    "before-request":t("请求前核对","Pre-request check","請求前核對","요청 전 확인","リクエスト前の確認"),
    transport:t("连接与传输","Connection and transfer","連線與傳輸","연결 및 전송","接続と送信"),
    response:t("读取与核验响应","Response processing","讀取與核對回應","응답 읽기 및 확인","応答の読み取りと検証"),
    "after-response":t("响应后复核","Post-response check","回應後複核","응답 후 재확인","応答後の再確認"),
    unknown:t("阶段未知","Unknown stage","階段未知","단계 미확인","段階不明"),
  };
}

export function useStockHandoffText(){
  const t=useInterfaceText();
  const stages=useStockStageLabels();
  const statuses={...useStockFailureLabels(),
    complete:t("JSON 已解析","JSON parsed","JSON 已解析","JSON 파싱 완료","JSON 解析済み"),
  };
  return {
    title:t("诊断交接","Diagnostic handoff","診斷交接","진단 인계","診断の引き継ぎ"),
    open:t("导入诊断计数","Import diagnostic counts","匯入診斷計數","진단 집계 가져오기","診断件数を読み込む"),
    exportCounts:t("导出阶段计数","Export stage counts","匯出階段計數","단계별 집계 내보내기","段階別件数を書き出す"),
    undo:t("撤销导入","Undo import","復原匯入","가져오기 취소","読み込みを取り消す"),
    reading:t("正在读取文件…","Reading file…","正在讀取檔案…","파일을 읽는 중…","ファイルを読み込み中…"),
    invalid:t("文件无效或含有不允许的字段。请检查后重试。","Invalid file or unexpected fields. Check the file and try again.",
      "檔案無效或含有不允許的欄位。請檢查後重試。","파일이 잘못되었거나 허용되지 않은 필드가 있습니다. 파일을 확인하고 다시 시도하세요.",
      "ファイルが無効か、許可されていない項目があります。内容を確認して再試行してください。"),
    exportError:t("无法导出计数，请重试。","Could not export counts. Try again.","無法匯出計數，請重試。","집계를 내보낼 수 없습니다. 다시 시도하세요.","件数を書き出せません。再試行してください。"),
    saved:t("已请求下载，请检查浏览器的下载记录。","Download requested. Check your browser’s downloads.",
      "已要求下載，請檢查瀏覽器的下載紀錄。","다운로드를 요청했습니다. 브라우저의 다운로드 목록을 확인하세요.","ダウンロードを要求しました。ブラウザーのダウンロード履歴をご確認ください。"),
    privacy:t("仅在本机处理。只导出计数，不含答题正文、模型信息或标识符。",
      "Processed locally. Exports contain only counts and exclude answers, model details and identifiers.",
      "僅在本機處理。只匯出計數，不含作答內容、模型資訊或識別碼。",
      "이 기기에서만 처리합니다. 집계만 내보내며 답변, 모델 정보, 식별자는 제외합니다.",
      "この端末内で処理します。書き出すのは件数のみで、回答本文、モデル情報、識別子は含みません。"),
    readOnly:t("导入的计数仅供查看，不改变题单或成绩。","Imported counts are read-only. Your tasks and scores stay unchanged.",
      "匯入的計數僅供查看，不會變更題單或成績。","가져온 집계는 읽기 전용입니다. 문항 목록과 점수는 바뀌지 않습니다.",
      "読み込んだ件数は閲覧専用です。問題一覧とスコアは変わりません。"),
    legacy:t("旧诊断已在本机转为计数，未提供操作者信息。","Legacy diagnostic converted to counts locally. Operator details are unavailable.",
      "舊診斷已在本機轉為計數，未提供操作者資訊。","이 기기에서 이전 진단을 집계로 변환했습니다. 실행자 정보가 없습니다.",
      "旧形式の診断をこの端末で集計しました。実行者の情報はありません。"),
    missing:t("未记录中断阶段。","The interruption stage was not recorded.","未記錄中斷階段。","중단 단계가 기록되지 않았습니다.","中断した段階は記録されていません。"),
    operator:t("本机核对","Local verification","本機核對","로컬 확인","この端末での確認"),
    otherOperator:t("已确认由另一位操作者独立重跑。","I confirmed that a different operator reran the test independently.",
      "已確認由另一位操作者獨立重跑。","다른 사람이 독립적으로 다시 실행한 것을 확인했습니다.","別の担当者が独立して再実行したことを確認しました。"),
    sameRunbook:t("已核对两次使用的题单和配置相同。","I verified that both runs used the same tasks and settings.",
      "已核對兩次使用的題單與設定相同。","두 실행의 문항 목록과 설정이 같은지 확인했습니다.","両方の実行で問題一覧と設定が同じことを確認しました。"),
    blocked:t("证据不足，无法认定独立复现。","Insufficient evidence to confirm independent reproduction.",
      "證據不足，無法認定獨立重現。","근거가 부족해 독립 재현을 확인할 수 없습니다.","証拠が不足しているため、独立した再現は確認できません。"),
    review:t("可交由人工复核。仅凭计数无法认定独立复现。","Ready for manual review. Counts alone cannot establish independent reproduction.",
      "可交由人工複核。僅憑計數無法認定獨立重現。","수동 검토가 가능합니다. 집계만으로는 독립 재현을 확인할 수 없습니다.",
      "手動で照合できます。件数だけでは独立した再現を確認できません。"),
    source:t("本次运行","Current run","本次執行","이번 실행","今回の実行"),
    received:t("导入记录","Imported record","匯入紀錄","가져온 기록","読み込んだ記録"),
    planned:t("计划","Planned","計畫","계획","予定"),
    recorded:t("已记录","Recorded","已記錄","기록됨","記録済み"),
    unrecorded:t("未记录","Unrecorded","未記錄","미기록","未記録"),
    interrupted:t("中断","Interruptions","中斷","중단","中断"),
    breakdown:t("查看计数明细","View count breakdown","查看計數明細","세부 집계 보기","件数の内訳を表示"),
    stages,statuses,
  };
}
