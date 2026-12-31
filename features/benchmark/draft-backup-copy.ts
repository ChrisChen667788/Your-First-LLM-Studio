import type { Ui } from "./task-input";

export function backupCopy(t:Ui) {
  return {
    title:t("备份与恢复草稿","Back up or restore a draft","備份與還原草稿","초안 백업 및 복원","下書きの保存と復元"),
    choose:t("打开草稿","Open draft","開啟草稿","초안 열기","下書きを開く"),
    reading:t("正在检查文件…","Checking file…","正在檢查檔案…","파일 확인 중…","ファイルを確認中…"),
    privacy:t("包含原文和正确值，不含试填及删除记录。请保存到不同步的目录。","Includes source text and answer keys. Excludes practice answers and deleted tasks. Save to a folder that does not sync.","含原文和正確值，不含試填及刪除記錄。請存到不會同步的目錄。","원문과 정답이 포함되며 연습 답변과 삭제 기록은 제외됩니다. 동기화하지 않는 폴더에 저장하세요.","原文と正解を含みます。試しに入力した回答や削除履歴は含みません。同期しないフォルダに保存してください。"),
    consent:t("允许本次下载明文草稿","Allow this unencrypted download","允許本次下載明文草稿","이번에만 암호화 없이 다운로드 허용","今回のみ暗号化せずに保存する"),
    download:t("下载草稿","Download draft","下載草稿","초안 다운로드","下書きを保存"),
    requested:t("下载已请求，请检查下载目录。","Download requested. Check your downloads.","已要求下載，請檢查下載目錄。","다운로드를 요청했습니다. 다운로드 폴더를 확인하세요.","保存をリクエストしました。ダウンロード先を確認してください。"),
    error:t("文件操作失败，草稿仍保留在本页。","File operation failed. Your draft is still on this page.","檔案操作失敗，草稿仍保留在本頁。","파일 작업에 실패했습니다. 초안은 이 페이지에 남아 있습니다.","ファイル操作に失敗しました。下書きはこのページに残っています。"),
    preview:t("文件预览","File preview","檔案預覽","파일 미리 보기","ファイルの確認"),
    pending:t("未保存修改","Unsaved edit","未儲存的修改","저장하지 않은 변경","未保存の編集"),
    pendingNew:t("未加入的新题","Unfinished new task","未加入的新題","추가 전 새 문제","追加前の課題"),
    language:t("恢复后按当前语言生成指令，原文不变。","Instructions will use the current language. Your text stays unchanged.","還原後依目前語言產生指令，原文不變。","지시문은 현재 언어로 작성되며 원문은 유지됩니다.","指示文は現在の言語で作成されます。原文は変わりません。"),
    local:t("本页","On page","本頁","현재 페이지","このページ"),
    file:t("文件","File","檔案","파일","ファイル"),
    same:t("一致，合并时跳过","Identical, skipped on merge","一致，合併時略過","동일하여 병합 시 생략","同一のため結合時に除外"),
    conflict:t("同题有差异","Task differs","同題有差異","같은 문제에 차이 있음","同じ課題に差異あり"),
    blocked:{
      scenario:t("场景不同或名称为空，无法合并。","Merge requires matching, nonempty names.","場景不同或名稱空白，無法合併。","시나리오 이름을 입력하고 일치시켜야 병합할 수 있습니다.","結合には同じ利用場面の名前が必要です。"),
      editing:t("有未完成的编辑，无法合并。","Finish pending edits before merging.","有未完成的編輯，無法合併。","편집을 완료한 후 병합하세요.","編集を完了してから結合してください。"),
      unchanged:t("没有可追加的新题。","No new tasks to append.","沒有可加入的新題。","추가할 새 문제가 없습니다.","追加できる課題はありません。"),
      size:t("合并后超过 12 题。","Merge would exceed 12 tasks.","合併後超過 12 題。","병합하면 12문제를 초과합니다.","結合すると12問を超えます。"),
      conflict:t("同题存在差异，无法合并。请先核对原文、来源与规则。","Cannot merge differing tasks. Check text, sources and rules.","同題有差異，無法合併。請先核對原文、來源與規則。","다른 버전의 문제는 병합할 수 없습니다. 원문, 출처, 규칙을 확인하세요.","同じ課題に差異があり結合できません。原文、出典、ルールを確認してください。"),
    },
    merge:t("追加新题","Append new tasks","加入新題","새 문제 추가","新しい課題を追加"),
    after:t("合并后双侧调用量","Calls for both models after merge","合併後雙側呼叫量","병합 후 두 모델 호출 수","結合後の両モデルの呼び出し数"),
    replace:t("替换本页草稿","Replace page draft","替換本頁草稿","현재 초안 교체","下書きを置き換える"),
    allow:t("允许覆盖本页全部编辑","Allow replacing all edits on this page","允許覆蓋本頁全部編輯","현재 페이지의 모든 편집 내용 덮어쓰기 허용","このページの編集内容の上書きを許可"),
    restore:t("恢复到编辑器","Restore in editor","還原至編輯器","편집기에서 복원","エディタで復元"),
    loaded:t("草稿已载入。下次编辑前可以撤销。","Draft loaded. Undo before your next edit.","已載入草稿。下次編輯前可復原。","초안을 불러왔습니다. 다음 편집 전까지 되돌릴 수 있습니다.","下書きを読み込みました。次の編集まで取り消せます。"),
    undo:t("撤销载入","Undo load","復原載入","불러오기 취소","読み込みを取り消す"),
  };
}
