import type { interfaceText } from "@/components/layout/workspace-routes";

const messages: Record<string, Parameters<ReturnType<typeof interfaceText>>> = {
  switched: ["请先切回原题库，再修改此分片。", "Switch back to the original before modifying this file.", "請先切回原題庫，再修改此檔案。", "원래 문제집으로 돌아가 파일을 수정하세요.", "元の問題集に戻ってからファイルを変更してください。"],
  review: ["确认已过期或目标发生变化。请重新核对。", "Approval expired or the destination changed. Review it again.", "確認已過期或目的地已變更。請重新核對。", "확인이 만료되었거나 대상이 변경되었습니다. 다시 확인하세요.", "確認の有効期限が切れたか、対象が変更されました。再確認してください。"],
  unknown: ["结果未知，请检查上次操作和本地文件。系统不会自动重试。", "Unknown outcome. Check the operation and local files. No automatic retry.", "結果不明，請檢查上次操作與本機檔案。不會自動重試。", "결과를 알 수 없습니다. 직전 작업과 로컬 파일을 확인하세요. 자동 재시도는 하지 않습니다.", "結果を確認できません。前回の操作とローカルファイルを確認してください。自動再試行は行いません。"],
  unauthorized: ["需要本机操作权限。请从本机打开工作台。", "Open the studio locally with operator access.", "需要本機操作權限。請從本機開啟工作台。", "로컬 기기에서 작업 공간을 열고 권한을 확인하세요.", "この端末でワークスペースを開き、操作権限を確認してください。"],
  not_installed: ["本地文件已移除，请重新下载。", "The file was removed. Download it again.", "本機檔案已移除，請重新下載。", "로컬 파일이 삭제되었습니다. 다시 다운로드하세요.", "ローカルファイルが削除されました。再ダウンロードしてください。"],
  busy: ["文件正在使用，请稍后刷新。", "File in use. Refresh in a moment.", "檔案使用中，請稍後重新整理。", "파일이 사용 중입니다. 잠시 후 새로고침하세요.", "ファイルは使用中です。しばらくしてから更新してください。"],
  no_space: ["空间不足。请先释放磁盘空间再重试。", "Free some disk space and retry.", "空間不足。釋放磁碟空間後再試。", "디스크 공간을 확보하고 다시 시도하세요.", "ディスクの空き容量を確保してから再試行してください。"],
  storage_unavailable: ["检查题库目录的读写权限和外置盘连接。", "Check the drive and read/write permissions.", "請檢查題庫目錄的讀寫權限與外接磁碟連線。", "문제집 폴더의 읽기 및 쓰기 권한과 외장 드라이브 연결을 확인하세요.", "問題集フォルダの読み書き権限と外付けドライブの接続を確認してください。"],
  damaged: ["校验失败，请重新下载或导入原文件。", "Verification failed. Download again or import the original.", "驗證失敗，請重新下載或匯入原始檔案。", "파일 검증에 실패했습니다. 다시 다운로드하거나 원본을 가져오세요.", "検証に失敗しました。再ダウンロードするか元のファイルを読み込んでください。"],
  denied: ["来源拒绝访问。请检查许可或导入已获授权的文件。", "Access denied. Check the source terms or import an authorized copy.", "來源拒絕存取。請檢查授權或匯入已獲授權的檔案。", "접근이 거부되었습니다. 이용 조건을 확인하거나 허가된 파일을 가져오세요.", "アクセスが拒否されました。利用条件を確認するか、許可されたファイルを読み込んでください。"],
  rate_limited: ["来源暂时限流，请稍后重试。", "Rate limited. Retry later.", "來源暫時限制請求，請稍後重試。", "요청이 제한되었습니다. 잠시 후 다시 시도하세요.", "リクエストが制限されています。しばらくしてから再試行してください。"],
  timeout: ["请求超时。请重试或从本机导入。", "Request timed out. Retry or import a local copy.", "請求逾時。請重試或從本機匯入。", "요청 시간이 초과되었습니다. 재시도하거나 로컬 파일을 가져오세요.", "タイムアウトしました。再試行するかローカルから読み込んでください。"],
  upstream: ["无法连接来源。你可以继续使用已安装题库。", "Source unavailable. Installed packs still work.", "無法連線至來源，仍可使用已安裝的題庫。", "원본 서버에 연결할 수 없습니다. 설치된 문제집은 사용할 수 있습니다.", "配布元に接続できません。インストール済みの問題集は使えます。"],
  metadata_mismatch: ["来源信息与目录不符，请核实修订。", "Source metadata differs. Check the revision.", "來源資訊與目錄不符，請核對版本。", "원본 정보가 목록과 다릅니다. 버전을 확인하세요.", "配布元の情報が一覧と異なります。版を確認してください。"],
  integrity: ["文件与所选版本不匹配。请从来源下载对应原件。", "File mismatch. Use the exact revision shown.", "檔案與所選版本不符，請下載對應的原始檔案。", "선택한 버전과 파일이 다릅니다. 해당 버전의 원본을 다운로드하세요.", "ファイルが選択した版と異なります。該当する版をダウンロードしてください。"],
  resume_mismatch: ["上游未返回正确分段，请重新下载。", "The server returned a different range. Retry the download.", "來源回傳的區段不符，請重新下載。", "서버에서 다른 범위를 반환했습니다. 다시 다운로드하세요.", "取得した範囲が一致しません。再ダウンロードしてください。"],
  draw_changed: ["抽题结果与预览不符。请重新预览，当前题单已保留。", "The draw changed. Preview again. Your worksheet was kept.", "抽題結果與預覽不符。請重新預覽，已保留目前題單。", "추출 결과가 달라졌습니다. 다시 미리 보세요. 기존 목록은 유지됩니다.", "抽出内容が変わりました。再度プレビューしてください。現在の問題一覧は保持しています。"],
  bad_sample: ["可用题数不足、题包过大或格式不符。请减少题数、清除学科筛选或检查文件。", "Too few eligible tasks, invalid file or oversized sample. Reduce the count, clear the subject or verify the file.", "可用題數不足、題包過大或格式不符。請減少題數、清除學科篩選或檢查檔案。", "문제가 부족하거나 파일 크기 또는 형식이 맞지 않습니다. 문제 수를 줄이거나 분야 필터와 파일을 확인하세요.", "問題数が不足しているか、サイズまたは形式が不適切です。問題数を減らすか、分野やファイルを確認してください。"],
};

export function publicPackIssue(code: string, ui: ReturnType<typeof interfaceText>) {
  return Object.hasOwn(messages, code)
    ? ui(...messages[code])
    : ui("操作未完成，请刷新重试。", "Could not complete. Refresh and retry.", "操作未完成，請重新整理重試。", "완료하지 못했습니다. 새로고침 후 다시 시도하세요.", "操作が完了しませんでした。更新して再試行してください。");
}
