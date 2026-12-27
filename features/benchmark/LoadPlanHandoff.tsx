import { useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import {
  loadCommand,
  maxHandoffBytes,
  parseHandoff,
  safeModel,
  safePort,
  type Handoff,
  type retryPlan,
} from "./load-handoff";
import { CountReadout } from "./LoadCountShare";
import { DiagnosticNotice, LoadBudgetView } from "./LoadHandoffFields";
import css from "./LocalLoadPanel.module.css";
import styles from "./DeviceInsight.module.css";

function CommandCopy({ command }: { command: string }) {
  const t = useInterfaceText();
  const [status, setStatus] = useState<"ready" | "copying" | "done" | "blocked">("ready");
  const code = useRef<HTMLElement>(null);
  async function copy() {
    setStatus("copying");
    try {
      await navigator.clipboard.writeText(command);
      setStatus("done");
    } catch {
      setStatus("blocked");
      code.current?.focus();
    }
  }
  return (
    <div className={css.sheet}>
      <code data-handoff-command="" className={css.command} ref={code} tabIndex={0}>
        {command}
      </code>
      <p>
        {t(
          "请在项目根目录手动执行。命令使用本机模型标识，请勿转发。输出为新报告，勿覆盖原文件。",
          "Run manually in the project root. Do not share the command containing your model ID. Save the output as a new report.",
          "請在專案根目錄手動執行。指令含本機模型識別碼，請勿轉傳。輸出請另存新檔。",
          "프로젝트 루트에서 직접 실행하세요. 로컬 모델 ID가 있어 명령을 공유하지 마세요. 결과는 새 파일에 저장하세요.",
          "プロジェクトのルートで手動実行します。モデル ID を含むため共有せず、出力は新規ファイルに保存してください。",
        )}
      </p>
      <button type="button" data-handoff-copy="" className={css.button} onClick={copy} disabled={status === "copying"}>
        {t("复制执行命令", "Copy run command", "複製執行指令", "실행 명령 복사", "実行コマンドをコピー")}
      </button>
      <p role="status" data-handoff-copy-status="">
        {status === "done"
          ? t(
              "已复制。清空页面不会清除系统剪贴板。",
              "Copied. Clearing the page does not erase the clipboard.",
              "已複製。清空頁面不會清除系統剪貼簿。",
              "복사했습니다. 화면을 지워도 클립보드에는 남습니다.",
              "コピーしました。画面を消去してもクリップボードには残ります。",
            )
          : status === "blocked"
            ? t(
                "无法复制，请手动选择命令。",
                "Copy unavailable. Select the command manually.",
                "無法複製，請手動選取指令。",
                "복사할 수 없습니다. 명령을 직접 선택하세요.",
                "コピーできません。手動で選択してください。",
              )
            : null}
      </p>
    </div>
  );
}

function Target({ file }: { file: ReturnType<typeof retryPlan> }) {
  const t = useInterfaceText();
  const [service, setService] = useState("");
  const [model, setModel] = useState("");
  const [port, setPort] = useState("");
  const [context, setContext] = useState(false);
  const [resources, setResources] = useState(false);
  const reset = () => {
    setContext(false);
    setResources(false);
  };
  const ready = !!service && safeModel(model) && safePort(port);
  const command = ready && context && resources ? loadCommand(file.plan, service, model, port, false) : "";
  return (
    <div className={css.sheet}>
      {file.mode === "diagnostic" && <DiagnosticNotice />}
      <LoadBudgetView plan={file.plan} />
      <div className={styles.box}>
        <label>
          {t("本机服务", "Local service", "本機服務", "로컬 서비스", "ローカルサービス")}
          <select
            data-handoff-service=""
            value={service}
            onChange={(e) => {
              const s = e.target.value;
              setService(s);
              setPort(s === "ollama" ? "11434" : s === "lm-studio" ? "1234" : s === "vllm" ? "8000" : "");
              setModel("");
              reset();
            }}
          >
            <option value="">{t("请选择", "Choose", "請選擇", "선택", "選択")}</option>
            <option value="ollama">Ollama</option>
            <option value="lm-studio">LM Studio</option>
            <option value="vllm">vLLM *</option>
          </select>
        </label>
        <label>
          {t("本机端口", "Loopback port", "本機連接埠", "로컬 포트", "ローカルポート")}
          <input
            data-handoff-port=""
            autoComplete="off"
            disabled={!service}
            value={port}
            maxLength={6}
            inputMode="numeric"
            aria-invalid={!!service && !safePort(port)}
            onChange={(e) => {
              setPort(e.target.value);
              reset();
            }}
          />
        </label>
        <label>
          {t("模型标识", "Model ID", "模型識別碼", "모델 ID", "モデル ID")}
          <input
            data-handoff-model=""
            autoComplete="off"
            disabled={!service}
            value={model}
            spellCheck={false}
            autoCapitalize="off"
            aria-invalid={!!model && !safeModel(model)}
            onChange={(e) => {
              setModel(e.target.value);
              reset();
            }}
          />
        </label>
      </div>
      {service && !safePort(port) && (
        <p role="alert">{t("端口范围", "Port range", "連接埠範圍", "포트 범위", "ポート範囲")} · 1024–65535</p>
      )}
      {model && !safeModel(model) && (
        <p role="alert">
          {t(
            "可用 / 或 ./ 前缀，不含 .. 路径段。最多 1024 字符。可用字符",
            "Optional / or ./ prefix, no .. segments. Maximum 1024 characters. Allowed characters",
            "可用 / 或 ./ 前綴，不含 .. 路徑段。最多 1024 字元。可用字元",
            "/ 또는 ./ 접두사를 사용할 수 있습니다. .. 경로는 제외하세요. 최대 1024자. 허용 문자",
            "先頭に / または ./ を付けられます。.. はパスに含めず、1024 文字以内にします。使用可能な文字",
          )}{" "}
          · A–Z a–z 0–9 _ . : @ + / -
        </p>
      )}
      <label>
        <input
          data-handoff-context=""
          type="checkbox"
          disabled={!ready}
          checked={context}
          onChange={(e) => setContext(e.target.checked)}
        />
        {t(
          "已核对加载模型和实际上下文上限。",
          "I checked the loaded model and its active context limit.",
          "已核對載入模型與實際上下文上限。",
          "로드된 모델과 실제 문맥 한도를 확인했습니다.",
          "読み込まれたモデルと実際のコンテキスト上限を確認しました。",
        )}
      </label>
      <label>
        <input
          data-handoff-resources=""
          type="checkbox"
          disabled={!ready}
          checked={resources}
          onChange={(e) => setResources(e.target.checked)}
        />
        {t(
          "已确认内存充足，上次请求已停止。",
          "I checked available memory and confirmed earlier requests have stopped.",
          "已確認記憶體充足，上次請求已停止。",
          "메모리 여유와 이전 요청 종료를 확인했습니다.",
          "空きメモリと前回のリクエストの終了を確認しました。",
        )}
      </label>
      {command && <CommandCopy key={command} command={command} />}
    </div>
  );
}

function Reader() {
  const t = useInterfaceText();
  const [file, setFile] = useState<{ data: Handoff; key: number }>();
  const [status, setStatus] = useState<"idle" | "reading" | "size" | "rejected">("idle");
  const reader = useRef(0);
  const picker = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(
    () => () => {
      reader.current++;
    },
    [],
  );
  async function read(input: File) {
    const key = ++reader.current;
    if (!input.size || input.size > maxHandoffBytes) {
      setStatus("size");
      return;
    }
    setStatus("reading");
    try {
      const bytes = await input.arrayBuffer();
      if (key !== reader.current) return;
      const data = parseHandoff(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
      setFile({ data, key });
      setStatus("idle");
    } catch {
      if (key === reader.current) setStatus("rejected");
    }
  }
  const label = t(
    "选择配置或计数文件",
    "Choose a plan or count file",
    "選擇設定或計數檔",
    "계획 또는 집계 파일 선택",
    "設定または集計を選択",
  );
  const failed = status === "size" || status === "rejected";
  return (
    <div className={styles.group}>
      <p>
        {t(
          "仅在此页读取，收起即清空。原始报告请在下方导入 A 或 B。",
          "Read locally and clear on close. Use A or B below for original reports.",
          "僅在此頁讀取，收合即清空。原始報告請在下方匯入 A 或 B。",
          "이 페이지에서만 읽고 닫으면 지웁니다. 원본 보고서는 아래 A 또는 B에 넣으세요.",
          "ページ内のみで読み込み、閉じると消去します。元のレポートは下の A または B に読み込んでください。",
        )}
      </p>
      <div className={styles.flex}>
        <button
          type="button"
          ref={trigger}
          data-handoff-open=""
          className={css.button}
          onClick={() => picker.current?.click()}
        >
          {label}
        </button>
        <input
          ref={picker}
          data-handoff-file=""
          hidden
          type="file"
          accept=".json,application/json"
          aria-label={label}
          onChange={(e) => {
            const input = e.target.files?.[0];
            e.target.value = "";
            if (input) void read(input);
          }}
        />
        {(file || status !== "idle") && (
          <button
            type="button"
            className={css.button}
            data-handoff-clear=""
            onClick={() => {
              reader.current++;
              setFile(undefined);
              setStatus("idle");
              trigger.current?.focus();
            }}
          >
            {t("清空导入", "Clear import", "清空匯入", "가져오기 지우기", "読み込みを消去")}
          </button>
        )}
      </div>
      {status === "reading" && <p role="status">{t("正在核对…", "Checking…", "正在核對…", "확인 중…", "確認中…")}</p>}
      {failed && (
        <p role="alert">
          {status === "size"
            ? t(
                "请选择不超过 8 KiB 的非空文件。",
                "Choose a nonempty file up to 8 KiB.",
                "請選擇不超過 8 KiB 的非空檔。",
                "8 KiB 이하의 비어 있지 않은 파일을 선택하세요.",
                "空でない 8 KiB 以下のファイルを選択してください。",
              )
            : t(
                "文件未通过检查，请核对版本、字段和计数。",
                "File rejected. Check the version, fields and counts.",
                "檔案未通過檢查，請核對版本、欄位和計數。",
                "파일의 버전, 필드, 집계를 확인하세요.",
                "ファイルのバージョン、項目、集計を確認してください。",
              )}
          {file &&
            t(
              " 仍保留上次导入。",
              " The last import is retained.",
              " 仍保留上次匯入。",
              " 이전 파일을 유지합니다.",
              " 前の読み込みを保持しています。",
            )}
        </p>
      )}
      {file && (
        <div key={file.key} hidden={status === "reading"}>
          <p role="status">
            <strong>
              {"mode" in file.data
                ? t(
                    "复跑配置已核对",
                    "Retry plan checked",
                    "重跑設定已核對",
                    "재실행 계획 확인됨",
                    "再実行設定を確認しました",
                  )
                : t(
                    "匿名计数已核对",
                    "Anonymous counts checked",
                    "匿名計數已核對",
                    "익명 집계 확인됨",
                    "匿名集計を確認しました",
                  )}
            </strong>
          </p>
          {"mode" in file.data ? <Target file={file.data} /> : <CountReadout file={file.data} />}
        </div>
      )}
    </div>
  );
}
export function LoadPlanHandoff() {
  const [open, setOpen] = useState(false);
  const t = useInterfaceText();
  return (
    <details data-load-handoff="" className={styles.row} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {t(
          "导入复跑配置或匿名计数",
          "Import retry plan or anonymous counts",
          "匯入重跑設定或匿名計數",
          "재실행 계획 또는 익명 집계 가져오기",
          "再実行設定または匿名集計を読み込む",
        )}
      </summary>
      {open && <Reader />}
    </details>
  );
}
