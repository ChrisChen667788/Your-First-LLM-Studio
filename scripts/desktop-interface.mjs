// Keep the local launcher usable before the browser or the web translation layer is available.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const languages = ["en", "zh-Hans", "zh-Hant", "ja", "ko"];
const messages = {
  install: ["Drag the app to Applications, eject the disk image and open the installed copy. This keeps the service available after you eject the disk.", "请先将应用拖入「应用程序」，推出磁盘映像后打开安装好的副本，避免服务在推出磁盘时中断。", "請先將應用程式拖入「應用程式」資料夾，退出磁碟映像檔後再開啟已安裝的副本。", "アプリを「アプリケーション」にドラッグし、ディスクイメージを取り出してからインストールしたアプリを開いてください。", "앱을 응용 프로그램 폴더로 드래그하고 디스크 이미지를 추출한 다음 설치된 앱을 여세요."],
  space: ["Free up space on the data drive and try again.", "数据盘空间不足。请清理空间后重试。", "資料磁碟空間不足。請清出空間後重試。", "データ用ドライブの空き容量を増やしてから再試行してください。", "데이터 드라이브에 여유 공간을 확보한 후 다시 시도하세요."],
  previous: ["Another preview is running. Save your work and quit it first. For older builds, check the data folder’s desktop-server.pid in Activity Monitor before stopping the old service. Then retry.", "其他预览版仍在运行。请先保存任务并退出旧版。旧版没有窗口时，用数据目录中的 desktop-server.pid 在「活动监视器」核对旧服务，确认后再停止并重试。", "其他預覽版仍在執行。請儲存工作並結束舊版。若舊版無視窗，請用資料夾內的 desktop-server.pid 在「活動監視器」核對舊服務，停止後再試。", "他のプレビュー版が起動中です。作業を保存して旧版を終了してください。ウインドウのない旧版ではデータフォルダの desktop-server.pid とアクティビティモニタで旧サービスを確認し、停止してから再試行してください。", "다른 미리보기 버전이 실행 중입니다. 작업을 저장하고 이전 버전을 종료하세요. 창이 없다면 데이터 폴더의 desktop-server.pid와 활성 상태 보기를 대조해 기존 서비스를 확인한 뒤 중지하고 다시 시도하세요."],
  finder: ["Show in Finder","在访达中查看","在 Finder 中顯示","Finder で表示","Finder에서 보기"],
  retry: ["Retry","重试","重試","再試行","다시 시도"],
  preview: ["Preview","预览版","預覽版","プレビュー版","미리보기"],
  window: ["Window","窗口","視窗","ウインドウ","윈도우"],
  online: ["Local service ready","本地服务已就绪","本機服務已就緒","ローカルサービスの準備完了","로컬 서비스 준비 완료"],
  offline: ["Service stopped. Reopen the app.","服务已停止，请退出后重开","服務已停止，請結束後再開啟","サービス停止中。再起動してください","서비스가 중지되었습니다. 앱을 다시 여세요"],
  hint: ["Closing this window keeps the service running. Click the Dock icon to return. To upgrade, save your work and quit with ⌘Q first.","关闭此窗口后服务会继续运行。点按程序坞图标即可返回。升级前请先保存任务，按 ⌘Q 退出。","關閉視窗後服務會繼續執行。按一下 Dock 圖示即可返回。升級前請先儲存工作，按 ⌘Q 結束。","ウインドウを閉じてもサービスは動作します。Dock のアイコンで再表示できます。更新前に作業を保存し、⌘Q で終了してください。","창을 닫아도 서비스가 계속 실행됩니다. Dock 아이콘을 클릭하면 돌아옵니다. 업데이트 전에는 작업을 저장하고 ⌘Q로 종료하세요."],
  attached: ["Using an existing service. Quitting this window leaves it running.","正在使用已有服务，退出此窗口不会停止该服务。","正在使用現有服務，結束此視窗不會停止該服務。","既存のサービスに接続中です。アプリを終了してもサービスは動作します。","기존 서비스에 연결했습니다. 앱을 종료해도 서비스가 계속 실행됩니다."],
  data: ["Data folder","数据文件夹","資料夾","データフォルダ","데이터 폴더"],
  open: ["Open workspace","打开工作台","開啟工作台","ワークスペースを開く","작업 공간 열기"],
  restore: ["Restore on this Mac","在本机恢复","在本機復原","この Mac に復元","이 Mac에서 복원"],
  hide: ["Hide Studio","隐藏 Studio","隱藏 Studio","Studio を隠す","Studio 가리기"],
  close: ["Close","关闭","關閉","閉じる","닫기"],
  cancel: ["Cancel","取消","取消","キャンセル","취소"],
  minimize: ["Minimize","最小化","縮到最小","しまう","최소화"],
  show: ["Show service window","显示服务窗口","顯示服務視窗","サービス画面を表示","서비스 창 표시"],
  quit: ["Quit Studio","退出 Studio","結束 Studio","Studio を終了","Studio 종료"],
  stop: ["Stop the local service and quit?","停止本地服务并退出？","停止本機服務並結束？","ローカルサービスを停止して終了しますか？","로컬 서비스를 중지하고 종료할까요?"],
  stopDetail: ["Running tasks may be interrupted. Save your work in the browser first. To keep tasks running, cancel and close the window instead.","正在执行的任务可能中断。请先在浏览器里保存进度。要保留任务，请点「取消」后仅关闭窗口。","執行中的工作可能中斷。請先在瀏覽器儲存進度。若要繼續，請按「取消」後只關閉視窗。","実行中の処理が中断される場合があります。ブラウザで作業を保存してください。続ける場合はキャンセルしてウインドウだけを閉じてください。","진행 중인 작업이 중단될 수 있습니다. 먼저 브라우저에서 작업을 저장하세요. 계속하려면 취소한 뒤 창만 닫으세요."],
  guide: ["Install and upgrade","安装与升级","安裝與升級","インストールと更新","설치 및 업데이트"],
  trust: ["Local preview with an ad hoc signature. Not notarized by Apple. If blocked, verify the source and checksum. Do not disable system protection.","本地预览采用临时签名，未经 Apple 公证。遇到拦截请核对来源与校验值，保留系统安全保护。","本機預覽採用臨時簽署，未經 Apple 公證。若被攔截，請核對來源與校驗值，保留系統安全防護。","ローカル用のアドホック署名で、Apple の公証はありません。ブロックされたら配布元とチェックサムを確認し、システム保護は無効にしないでください。","로컬 임시 서명 버전으로 Apple 공증을 받지 않았습니다. 차단되면 출처와 체크섬을 확인하고 시스템 보호를 유지하세요."],
  connect: ["Node is bundled. Try the offline example or connect to a local Ollama or LM Studio server with your own models. Grant write access only to the data folder. Reconnect any external data drive before launch.","已内置 Node。可先看离线示例，或连接本机 Ollama、LM Studio 上已有的模型。只需确保数据文件夹可写，使用外置盘时请先接好。","已內建 Node。可先看離線範例，或連接本機 Ollama、LM Studio 已有的模型。只需確保資料夾可寫入，使用外接硬碟時請先連接。","Node 同梱。オフラインの例を試すか、手元のモデルで Ollama または LM Studio に接続します。データフォルダへの書き込みを許可し、外付けドライブは起動前に接続します。","Node가 포함되어 있습니다. 오프라인 예제를 보거나 Ollama 또는 LM Studio의 로컬 모델에 연결하세요. 데이터 폴더에만 쓰기 권한을 부여하고 외장 드라이브는 실행 전에 연결하세요."],
  upgrade: ["Before replacing the app, export your private comparison archive and workspace settings. Wait for tasks to finish and quit Studio. Keep the previous disk image. After reopening, check the build number and restore files separately on the new Mac.","替换应用前先导出私有复跑包和工作区设置。等任务完成后退出 Studio，保留旧版磁盘映像。重新打开后核对构建号。换机时请在新机器上分别恢复两个文件。","取代應用程式前，請匯出私人評測封存檔與工作區設定。待工作完成後結束 Studio，保留舊版磁碟映像檔。重新開啟時核對組建編號。換機時請分別復原兩個檔案。","更新前に比較の非公開アーカイブと設定を書き出します。処理の完了後に Studio を終了し、旧版のディスクイメージを保管します。起動時にビルド番号を確認し、新しい Mac では各ファイルを個別に復元します。","업데이트 전 비공개 평가 보관 파일과 작업 공간 설정을 내보내세요. 작업 완료 후 Studio를 종료하고 기존 디스크 이미지를 보관하세요. 다시 열 때 빌드 번호를 확인하고 새 Mac에서는 두 파일을 따로 복원하세요."],

  port: [
    "Choose a port from 1024 to 65535, then open the app again.",
    "请将端口设为 1024 至 65535 之间的整数，再重新打开应用。",
    "請將連接埠設為 1024 至 65535 之間的整數，再重新開啟應用程式。",
    "ポートを 1024～65535 の整数に設定し、アプリを開き直してください。",
    "포트 번호를 1024~65535 사이의 정수로 설정한 후 앱을 다시 여세요.",
  ],
  drive: [
    "Reconnect the external drive containing your data, then open the app again.",
    "找不到保存数据的外置盘。接回原硬盘后重新打开应用。",
    "找不到存放資料的外接硬碟。請重新連接原硬碟並開啟應用程式。",
    "データを保存した外付けドライブを接続し、アプリを開き直してください。",
    "데이터가 있는 외장 드라이브를 연결한 후 앱을 다시 여세요.",
  ],
  folder: [
    "The data folder is not writable. Check its permissions and available space.",
    "无法写入数据目录。请检查文件夹权限和磁盘剩余空间。",
    "無法寫入資料目錄。請檢查資料夾權限與磁碟剩餘空間。",
    "データフォルダに書き込めません。アクセス権と空き容量を確認してください。",
    "데이터 폴더에 쓸 수 없습니다. 접근 권한과 디스크 여유 공간을 확인하세요.",
  ],
  busy: [
    "This port is in use. Close the other service or set FIRST_LLM_STUDIO_PORT to a free port.",
    "端口已占用。请退出占用端口的服务，或将 FIRST_LLM_STUDIO_PORT 设为其他可用端口。",
    "連接埠已被占用。請關閉占用它的服務，或將 FIRST_LLM_STUDIO_PORT 設為其他可用連接埠。",
    "ポートは使用中です。他のサービスを終了するか、FIRST_LLM_STUDIO_PORT を空きポートに設定してください。",
    "사용 중인 포트입니다. 다른 서비스를 종료하거나 FIRST_LLM_STUDIO_PORT에 빈 포트를 지정하세요.",
  ],
  timeout: [
    "The local service did not become ready in time. Wait a moment and retry. If it fails again, check desktop-startup-failure.json in the data folder.",
    "等待本地服务就绪超时。稍后重试，若仍失败，请查看数据目录中的 desktop-startup-failure.json。",
    "等待本機服務就緒逾時。稍後重試，若仍失敗，請查看資料目錄中的 desktop-startup-failure.json。",
    "ローカルサービスの起動がタイムアウトしました。しばらくしてから再試行し、解決しない場合はデータフォルダの desktop-startup-failure.json を確認してください。",
    "로컬 서비스 시작 시간이 초과되었습니다. 잠시 후 다시 시도하세요. 문제가 계속되면 데이터 폴더의 desktop-startup-failure.json을 확인하세요.",
  ],
  service: [
    "The local service did not start. Check desktop-server.log in the data folder, then reopen the app.",
    "本地服务未启动。请查看数据目录中的 desktop-server.log，排查后重新打开应用。",
    "本機服務無法啟動。請查看資料目錄中的 desktop-server.log，排除問題後再開啟應用程式。",
    "ローカルサービスが起動しません。データフォルダの desktop-server.log を確認してください。",
    "로컬 서비스가 시작되지 않았습니다. 데이터 폴더의 desktop-server.log를 확인하세요.",
  ],
  previewService: [
    "The local service did not start. Check desktop-startup-failure.json in the data folder, then reopen the app.",
    "本地服务未启动。请查看数据目录中的 desktop-startup-failure.json，排查后重新打开应用。",
    "本機服務無法啟動。請查看資料目錄中的 desktop-startup-failure.json，排除問題後再開啟應用程式。",
    "ローカルサービスが起動しません。データフォルダの desktop-startup-failure.json を確認してください。",
    "로컬 서비스가 시작되지 않았습니다. 데이터 폴더의 desktop-startup-failure.json를 확인하세요.",
  ],
  browser: [
    "The service is running. Open this address in your browser.",
    "本地服务已启动。请在浏览器中打开以下地址。",
    "本機服務已啟動。請在瀏覽器開啟以下位址。",
    "サービスは起動しています。ブラウザで次のアドレスを開いてください。",
    "서비스가 실행 중입니다. 브라우저에서 아래 주소를 여세요.",
  ],
};

export function writeDesktopInterface(resources) {
  for (const [index, language] of languages.entries()) {
    const target = path.join(resources, language + ".lproj");
    mkdirSync(target, { recursive: true });
    const strings = Object.entries(messages).map(([key, translations]) => {
      if (!translations[index]) throw new Error("Missing desktop string " + key + " for " + language);
      return JSON.stringify(key) + " = " + JSON.stringify(translations[index]) + ";";
    });
    writeFileSync(path.join(target, "Localizable.strings"), strings.join("\n") + "\n");
  }
  // Render each size from the vector original. Let the optical margins grow with the icon.
  const temp = mkdtempSync(path.join(tmpdir(), "studio-icon-"));
  try {
    const source = readFileSync(new URL("../app/icon.svg", import.meta.url), "utf8");
    const set = path.join(temp, "Studio.iconset");
    const svg = path.join(temp, "icon.svg");
    mkdirSync(set);
    for (const size of [16, 32, 128, 256, 512]) {
      const box = size <= 32 ? "-2 -2 44 44" : "-4 -4 48 48";
      writeFileSync(svg, source.replace('viewBox="0 0 40 40"', 'viewBox="' + box + '"'));
      for (const scale of [1, 2]) {
        const pixels = String(size * scale);
        const name = `icon_${size}x${size}${scale > 1 ? "@2x" : ""}.png`;
        execFileSync("/usr/bin/sips", [
          "-s",
          "format",
          "png",
          "-z",
          pixels,
          pixels,
          svg,
          "--out",
          path.join(set, name),
        ]);
      }
    }
    execFileSync("/usr/bin/iconutil", ["-c", "icns", set, "-o", path.join(resources, "Studio.icns")]);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

// Self-contained and readable without network access, scripts or a running service.
export function writeInstallGuide(stage, id) {
  const labels = ["English", "简体中文", "繁體中文", "日本語", "한국어"];
  const nav = languages.map((lang, i) => `<a lang="${lang}" href="#${lang}">${labels[i]}</a>`).join(" ");
  const guide = languages.map((lang, i) => `<section id="${lang}" lang="${lang}"><h1>${messages.guide[i]}</h1>
    <p>${messages.trust[i]}</p><ol>${["install","connect","upgrade"].map(key=>`<li>${messages[key][i]}</li>`).join("")}</ol></section>`);
  writeFileSync(path.join(stage, "Start Here.html"), `<!doctype html><html lang="en"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>First LLM Studio · ${id}</title>
    <style>:root{color-scheme:light dark;font:17px/1.65 system-ui}body{max-width:38rem;margin:8vh auto;padding:0 6%}nav{display:flex;flex-wrap:wrap;gap:1rem;margin:2rem 0}a{color:LinkText}
    section:not(:target){display:none}body:not(:has(:target)) #en{display:block}li{padding:.5em 0 .5em .4em}li::marker{font-weight:700}p{padding:1rem;background:#9992;border-radius:12px}</style>
    <body><strong>First LLM Studio</strong> · Apple Silicon · <code>${id}</code><nav>${nav}</nav>${guide.join("")}</body></html>`);
}

// A signed .app must stay immutable even on a writable volume. The standalone
// server embeds its own config, including for --skip-next-build. Only transform
// the staged copy, never the development or web distribution's server.
export function desktopServerSource(source) {
  const lines = [...source.matchAll(/^const nextConfig = (\{.*\});?\r?$/gm)];
  if (lines.length !== 1) throw new Error("Cannot locate the standalone server configuration.");
  const [line, serialized] = lines[0];
  const config = JSON.parse(serialized);
  if (typeof config.experimental?.isrFlushToDisk !== "boolean" || typeof config.images?.unoptimized !== "boolean") {
    throw new Error("Check Next.js desktop cache settings before signing this build.");
  }
  config.experimental.isrFlushToDisk = false;
  config.images.unoptimized = true;
  return source.replace(line, () => "const nextConfig = " + JSON.stringify(config));
}
