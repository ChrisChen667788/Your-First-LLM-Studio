"use client";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import { StudioIcon } from "@/components/layout/StudioIcon";
import React, { useEffect, useState } from "react";
import examples from "./offline-pairs.json";
import { starterReadiness, withinExampleDeadline, type StarterDiagnostics } from "./starter-readiness";

export function UpgradeFirstRun({ locale, onReplay, showExample, refreshKey, isEnglish = false, localCount }: {
  locale?: AppLocale;
  refreshKey?: number;
  showExample?: boolean;
  onReplay: (prompt: string) => void;
  isEnglish?: boolean;
  localCount?: number;
}) {
  const ui = interfaceText(locale ?? (isEnglish ? "en" : "zh-CN"));
  const action = localCount === 0 ? ui("连接本机服务", "Connect a local server", "連線本機服務", "로컬 서비스 연결", "ローカルサービスに接続")
    : localCount === 1 ? ui("添加对照模型", "Add a second model", "添加對照模型", "비교 모델 추가", "比較モデルを追加")
    : ui("用我的模型跑一次", "Choose my models", "用我的模型跑一次", "내 모델로 실행", "自分のモデルで試す");
  // Wait for the catalog to settle before treating the default as an explicit user choice.
  const [selection, setExample] = useState<number | null>();
  const example = selection === undefined ? (showExample || localCount === 0 ? 0 : null) : selection;
  const [retry, setRetry] = useState(0);
  const probeId = [refreshKey, retry].join("/");
  const [response, setResponse] = useState<{ id:string; value:StarterDiagnostics | null }>();
  const host = response?.id === probeId ? response.value : undefined;
  const failed = host === null;
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      controller.abort();
      setResponse({ id:probeId, value:null });
    }, 6_000);
    fetch("/api/desktop/readiness", { cache: "no-store", signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(starterReadiness)
      .catch(() => null)
      .then(value => { if (!controller.signal.aborted) setResponse({ id:probeId, value }); })
      .finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  }, [probeId]);
  const [deadline, setDeadline] = useState("");
  const current = example === null ? null : examples.cases[example];
  const punctual = current && deadline ? withinExampleDeadline(deadline, current.answers.map(row => row.ms)) : null;
  const elapsedChange = current ? current.answers[1].ms - current.answers[0].ms : 0;
  const longestTime = current ? Math.max(...current.answers.map(answer => answer.ms), 1) : 1;
  const check = (id: string) => host?.checks.find((c) => c.id === id)?.status;
  function go() {
    setExample(null);
    const field = document.querySelector<HTMLSelectElement>("#upgrade-plan [data-model-choice]");
    if (localCount !== undefined ? localCount < 2 : !field || field.options.length < 3) {
      const setup = document.querySelector<HTMLDetailsElement>("#upgrade-plan details[data-endpoint]");
      if (setup) {
        setup.open = true;
        setup.querySelector("summary")?.focus();
        setup.scrollIntoView({ block: "center" });
        return;
      }
    }
    field?.focus();
    document.getElementById("upgrade-plan")?.scrollIntoView({ block: "start" });
  }
  return (
    <section
      aria-label={ui("首次比较", "First comparison", "首次比較", "첫 비교", "初回比較")}
      className="intro-panel up-intro"
    >
      <div className="up-start">
        <div className="up-summary-line">
          <p className="up-note" role="status">{localCount === undefined
            ? ui("正在检查本机服务…", "Checking local servers…", "正在檢查本機服務…", "로컬 서비스 확인 중…", "ローカルサービスを確認中…")
            : localCount === 0
              ? ui("暂无本机模型，可先查看已保存的示例。", "No local models yet. Offline examples use recorded answers.", "暫無本機模型，可先檢視已儲存的示例。", "로컬 모델이 없습니다. 저장된 예시를 먼저 확인하세요.", "ローカルモデルがありません。保存済みの例を確認できます。")
              : localCount === 1
                ? ui("已有一份配置，还需一个对照模型。", "One model available. Add another for comparison.", "已有一份設定，還需一個對照模型。", "구성이 하나 있습니다. 비교할 모델을 추가하세요.", "設定が1件あります。比較するモデルを追加してください。")
                : ui(`本机有 ${localCount} 份配置，可用同一组任务对照。`, `${localCount} local configurations available for comparison.`, `本機有 ${localCount} 份設定，可用同一組任務對照。`, `로컬 구성 ${localCount}개를 같은 문제로 비교할 수 있습니다.`, `ローカルの${localCount}件の設定を同じ課題で比較できます。`)}</p>
          <details className="up-environment">
            <summary><StudioIcon name="monitor" size={16}/>{ui("本机环境", "Device details", "本機環境", "기기 정보", "デバイス情報")}<StudioIcon name="down" size={14}/></summary>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
              <span>{host ? [host.host.platform === "darwin" ? "macOS" : host.host.platform,host.host.architecture,
                Math.round(host.host.memoryBytes / 2 ** 30) + " GiB", "Node " + host.host.nodeVersion].join(" · ")
                : failed ? ui("无法读取设备信息，可继续查看示例。", "Device details unavailable. Offline examples still work.", "無法讀取裝置資訊，可繼續檢視示例。", "기기 정보를 읽을 수 없습니다. 예시는 계속 볼 수 있습니다.", "デバイス情報を取得できません。例は引き続き確認できます。") : ui("正在检查本机环境…", "Checking this device…", "正在檢查本機環境…", "기기 확인 중…", "デバイスを確認中…")}</span>
              <button type="button" className="analysis-action" disabled={host === undefined} onClick={() => setRetry(retry + 1)}>
                {ui("重查设备", "Refresh device details", "重查裝置", "기기 정보 갱신", "デバイスを再確認")}
              </button>
              {host?.gateway === "reachable" && <span className="text-emerald-200">{ui("MLX 网关已连接", "MLX gateway connected", "MLX 網關已連線", "MLX 게이트웨이 연결됨", "MLX ゲートウェイに接続済み")}</span>}
              {host?.gateway === "offline" && check("apple-silicon") === "pass" && <span>{ui("MLX 未连接。使用 Ollama 或 LM Studio 无需启动 MLX。", "MLX is offline. Ollama and LM Studio can run independently.", "MLX 未連線。使用 Ollama 或 LM Studio 無需啓動 MLX。", "MLX가 연결되지 않았습니다. Ollama와 LM Studio는 MLX 없이 사용할 수 있습니다.", "MLX は未接続です。Ollama と LM Studio は MLX なしでも使えます。")}</span>}
              {host?.gateway === "unchecked" && <span>{ui("未能确认 MLX 网关状态。", "MLX gateway status unknown.", "未能確認 MLX 網關狀態。", "MLX 상태를 확인하지 못했습니다.", "MLX の状態を確認できません。")}</span>}
              {host?.preview && <span>{ui("预览版", "Preview", "預覽版", "미리보기", "プレビュー版")} {host.preview.version.split("-")[0]} · {ui("构建", "Build", "構建", "빌드", "ビルド")} {host.preview.buildId}</span>}
              <a href="/models" className="text-cyan-200 hover:underline">{ui("管理模型 →", "Manage models →", "管理模型 →", "모델 관리 →", "モデル管理 →")}</a>
            </div>
            {host && check("apple-silicon") === "blocked" && <p className="mt-2 text-sm text-slate-300">{ui("这台设备无法运行 Apple Silicon 版 MLX，可连接已有的本机推理服务。", "Apple Silicon MLX is unavailable here. Connect an existing local inference service.", "這台裝置無法執行 Apple Silicon 版 MLX，可連線已有的本機推理服務。", "이 기기는 Apple Silicon용 MLX를 지원하지 않습니다. 기존 로컬 추론 서비스를 연결하세요.", "このデバイスでは Apple Silicon 版 MLX を実行できません。既存のローカル推論サービスに接続できます。")}</p>}
            {host && check("apple-silicon") === "pass" && host.gateway !== "reachable" && !host.preview && (
              <details className="mt-2 text-sm text-slate-300">
                <summary className="cursor-pointer text-cyan-200">{ui("使用 MLX 网关", "Use the MLX gateway", "使用 MLX 網關", "MLX 게이트웨이 사용", "MLX ゲートウェイを使用")}</summary>
                <p className="mt-2">{ui("在项目目录激活已安装 mlx-lm 的 Python 环境，运行以下命令，再点「重新检查本机」。", "From the project folder, activate a Python environment with mlx-lm. Run this command, then select Check again.", "在項目目錄啟用已安裝 mlx-lm 的 Python 環境，執行以下命令，再點「重新檢查本機」。", "프로젝트 폴더에서 mlx-lm이 설치된 Python 환경을 활성화하고 아래 명령어를 실행한 후 다시 확인을 선택하세요.", "プロジェクト内で mlx-lm を導入した Python 環境を有効にし、次のコマンドを実行してから「再確認」を選択します。")}</p>
                <code className="break-all">python scripts/local_model_gateway_supervisor.py</code>
              </details>
            )}
          </details>
        </div>
        <div className="up-actions">
          <a className="analysis-action" href="#starter-pack" onClick={e => {
            // Repeated activation of an unchanged fragment emits no hashchange.
            if (location.hash !== "#starter-pack" || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            const panel = document.querySelector<HTMLDetailsElement>("#starter-pack");
            if (!panel) return;
            e.preventDefault();
            panel.open = true;
            panel.querySelector("summary")?.focus({preventScroll:true});
            panel.scrollIntoView({block:"start",behavior:"instant"});
          }}>{ui("试用示例题包", "Try starter tasks", "試用範例題組", "예제 문제 사용", "サンプル課題を試す")}</a>
          <button type="button" aria-expanded={!!current} className="up-secondary"
            onClick={() => setExample(example === null ? 0 : null)}>
            <StudioIcon name={current ? "down" : "play"} size={15}/>{current ? ui("收起离线示例", "Hide example", "收起離線示例", "오프라인 예시 접기", "オフライン例を閉じる") : ui("看离线示例", "View offline example", "看離線示例", "오프라인 예시 보기", "オフライン例を見る")}
          </button>
          <button type="button" className="studio-primary" onClick={go}>{action}<StudioIcon name="arrow" size={16}/></button>
        </div>
      </div>
      {host && check("application-storage") === "blocked" && (
        <p role="alert" className="text-amber-200">
          {host.storageConflict
            ? ui("发现两处历史数据。请用 --data-dir 指定要打开的目录后重启。", "Two data folders contain prior work. Choose one with --data-dir and restart.", "發現兩處歷程資料。請用 --data-dir 指定要打開的目錄後重啓。", "이전 기록이 있는 폴더가 두 곳입니다. --data-dir로 열 폴더를 지정하고 다시 시작하세요.", "履歴のあるフォルダーが2つあります。--data-dir で指定して再起動してください。")
            : ui("答卷目录不可用。请接回原盘、核对写入权限，并将数据目录放在公开资源和构建目录之外。", "Answer storage unavailable. Reconnect the drive, check write access and keep data outside public or build folders.", "答卷目錄不可用。請接回原盤、核對寫入權限，並將資料目錄放在公開資源和構建目錄之外。", "답변 폴더를 사용할 수 없습니다. 드라이브를 연결하고 쓰기 권한과 폴더 위치를 확인하세요. 공개 또는 빌드 폴더 밖에 두어야 합니다.", "回答フォルダーを利用できません。ドライブと書き込み権限を確認し、公開用・ビルド用フォルダーの外に配置してください。")}
        </p>
      )}
      {host && check("node-runtime") === "blocked" && <p className="text-amber-200">{ui("请使用 Node 22.13 至 22.x 或预览包内置的运行时。", "Use Node 22.13 through 22.x or the runtime bundled with the preview.", "請使用 Node 22.13 至 22.x 或預覽包內置的執行時。", "Node 22.13~22.x 또는 미리보기 패키지의 런타임을 사용하세요.", "Node 22.13〜22.x またはプレビュー版付属のランタイムを使用してください。")}</p>}
      {host?.gateway === "missing-runtime" && <p role="alert" className="text-amber-200">{ui("无法加载 MLX。请检查 Python 和 mlx-lm 后重启网关。", "MLX failed to load. Check Python and mlx-lm, then restart the gateway.", "無法載入 MLX。請檢查 Python 和 mlx-lm 後重啓網關。", "MLX를 불러오지 못했습니다. Python과 mlx-lm을 확인한 후 게이트웨이를 다시 시작하세요.", "MLX を読み込めません。Python と mlx-lm を確認しゲートウェイを再起動してください。")}</p>}
      {current && (
        <div className="up-example">
          <div className="up-toolbar">
            <div role="group" className="up-switch" aria-label={ui("离线示例", "Offline example", "離線示例", "오프라인 예시", "オフライン例")}>
              {examples.cases.map((item, i) => (
                <button type="button" key={item.title} aria-pressed={i === example} onClick={() => setExample(i)}>
                  {i === 0 ? ui(item.title, "Rescheduled meeting", "群組會議改期", "회의 일정 변경", "会議の日程変更")
                    : i === 1 ? ui(item.title, "Python fix", "程式碼偵錯", "Python 디버깅", "Python の修正") : item.title}
                </button>
              ))}
            </div>
            <span className="up-note up-recorded"><StudioIcon name="history" size={15}/>{ui("历史原答 · 每题各一次", "Original Chinese tasks · One recorded run each", "歷程原答 · 每題各一次", "중국어 원문 · 문제당 1회 기록", "中国語の原文 · 各問1回の記録")} · {examples.date}</span>
          </div>
          <div className="up-pair">
            <div className="up-prompt">
              <span className="up-prompt-label"><StudioIcon name="chat" size={15}/>{ui("原题", "Prompt", "原題", "문제 원문", "元の課題")}</span>
              <p lang="zh-CN" dir="auto">{current.prompt}</p>
            </div>
            <div className="up-answers">
              {current.answers.map((a, i) => (
                <div key={a.model}>
                  <div className="up-meta">
                    <span>{i ? ui("候选", "Candidate", "候選", "후보", "候補") : ui("当前", "Baseline", "當前", "현재", "現在")}</span>
                    <b>{a.model === "local-qwen35-0.8b-4bit" ? "Qwen3.5 0.8B · 4-bit" : a.model === "local-qwen35-4b-4bit" ? "Qwen3.5 4B · 4-bit" : a.model}</b>
                  </div>
                  <pre dir="auto" lang="zh-CN" className={example === 1 ? "up-code" : "up-answer"}>{a.answer}</pre>
                  <div className="up-time">
                    <StudioIcon name="clock" size={14}/>
                    <span>{a.ms} ms</span>
                    <span className="up-time-track" aria-hidden="true"><span style={{width: `${a.ms / longestTime * 100}%`}} /></span>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <details className="up-provenance">
            <summary>{ui("用历史耗时试算等待上限", "Try a time limit on the recorded answers", "用歷史耗時試算等待上限", "저장된 응답 시간으로 제한 시험", "記録済みの所要時間で上限を試す")}</summary>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label>{ui("整题限时", "Time per task", "整題限時", "문제당 제한", "1問の上限")} (ms){" "}
                <input inputMode="numeric" className="w-24 max-w-full rounded-lg border border-[var(--control)] p-2" value={deadline} maxLength={7} onChange={e => setDeadline(e.target.value)}/>
              </label>
              <button type="button" className="analysis-action" onClick={() => setDeadline(String(current.answers[0].ms))}>
                {ui("按当前模型耗时", "Use baseline time", "按目前模型耗時", "기준 모델 시간 사용", "基準モデルの時間を使用")}
              </button>
              <span role="status" className="up-note">{punctual ? punctual.map((ok,i) =>
                (i ? ui("候选", "Candidate", "候選", "후보", "候補") : ui("当前", "Baseline", "目前", "기준", "現在")) +
                " " + (ok ? ui("按时","on time","準時","시간 내","時間内") : ui("超时","late","逾時","시간 초과","超過"))).join(" · ")
                : deadline ? ui("请输入正整数。","Enter a positive integer.","請輸入正整數。","양의 정수를 입력하세요.","正の整数を入力してください。") :
                  ui("只比较耗时，不调用模型。","Timing only. No model calls.","只比較耗時，不呼叫模型。","시간만 비교합니다. 모델을 호출하지 않습니다.","時間のみ比較します。モデルは呼び出しません。")}</span>
            </div>
          </details>
          <div className="up-insight" aria-live="polite">
            <strong>{example === 0 ? ui(current.explanation,
              "The meeting moved to Thursday at 10 am. Only the candidate used the new time.",
              "週會改到週四上午十點。僅候選設定採用最後確認的時間。",
              "회의가 목요일 오전 10시로 변경됐습니다. 후보만 최종 일정을 반영했습니다.",
              "会議は木曜午前10時に変更されました。候補だけが変更後の時刻を回答しました。")
              : example === 1 ? ui(current.explanation,
                "An empty list should return 0. Only the candidate handled it before dividing.",
                "空清單應傳回 0。僅候選設定在除法前處理空清單。",
                "빈 목록이면 0을 반환해야 합니다. 후보만 나누기 전에 이를 처리했습니다.",
                "空のリストでは0を返す必要があります。候補だけが除算前に対応しました。")
                : current.explanation}</strong>
            <span className="up-note">
              {elapsedChange === 0 ? ui("两份回答用时相同。", "Both took the same time. ", "兩份回答用時相同。", "두 답변의 소요 시간이 같습니다. ", "回答時間は同じです。") :
                elapsedChange > 0 ? ui(`候选多用 ${elapsedChange} ms。`, `The candidate took ${elapsedChange} ms longer. `, `候選多用 ${elapsedChange} ms。`, `후보가 ${elapsedChange} ms 더 걸렸습니다. `, `候補は${elapsedChange} ms遅くなりました。`) :
                  ui(`候选少用 ${-elapsedChange} ms。`, `The candidate took ${-elapsedChange} ms less. `, `候選少用 ${-elapsedChange} ms。`, `후보가 ${-elapsedChange} ms 덜 걸렸습니다. `, `候補は${-elapsedChange} ms速くなりました。`)}
              {ui("两次使用的模板不同，单题结果仅供参考。", "Different templates and a single task limit what this comparison can show.", "兩次使用的模板不同，單題結果僅供參考。", "템플릿이 다르며 단일 문제이므로 참고용입니다.", "異なるテンプレートを使用した1問の結果のため参考値です。")}
            </span>
          </div>
          <div className="up-toolbar">
            <button
              type="button"
              onClick={() => { onReplay(current.prompt); go(); }}
              className="up-replay"
            >
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 11a8.5 8.5 0 1 1 2 6M3.5 4.5V11h6.2" /></svg>
              {ui("用我的配置复测这题（计入已见材料）", "Retest this task with my models (counts as seen)", "用我的設定復測這題（計入已見材料）", "내 설정으로 다시 평가(이미 본 문제로 처리)", "自分の設定で再評価（既出扱い）")}
            </button>
            <details className="up-provenance">
              <summary>{ui("设备与模板", "Device and templates", "裝置與模板", "기기 및 템플릿", "デバイスとテンプレート")}</summary>
              <p>{examples.device}</p>
              {current.answers.map(a => <p key={a.model}>{a.model} · {ui("模板", "Template", "模板", "템플릿", "テンプレート")} <code>{a.template.slice(0, 12)}</code></p>)}
            </details>
          </div>
        </div>
      )}
    </section>
  );
}
