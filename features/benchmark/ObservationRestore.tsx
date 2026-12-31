"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { canRead } from "./capture-pairs";
import { readInput, observeFiles, type InputFile } from "./observation-files";
import { ObservationReadings, ObservationCompare } from "./ObservationReadings";
import { observationSamples } from "./observation-analysis";
import { ObservationScenario } from "./ObservationScenario";
import { PortableMachine } from "./PortableMachine";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";

const action = "analysis-action";
export function ObservationRestore({ onReview }: { onReview: () => void }) {
  const t = useInterfaceText();
  const [files, show] = useState<InputFile[]>([]),
    [phase, set] = useState<"idle" | "busy" | "limit" | "cancelled" | "done" | "cleared">("idle");
  const serial = useRef(0),
    ticket = useRef(0),
    slot = useRef<number | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null),
    notice = useRef<HTMLDivElement>(null),
    focus = useFocusAfterAction(notice);
  const busy = phase === "busy";
  useEffect(
    () => () => {
      ticket.current++;
    },
    [],
  );
  const { rows, attached } = useMemo(() => observeFiles(files), [files]);
  const samples = useMemo(() => observationSamples(rows), [rows]);
  const matched = rows.filter((r) => r.receipt);
  const title = t("恢复上次实测", "Reopen measurements", "還原上次實測", "이전 측정 불러오기", "前回の計測を開く");
  const labels = {
    busy: t("正在核对文件", "Checking files", "正在核對檔案", "파일 확인 중", "ファイルを照合中"),
    limit: t(
      "文件超限。最多 16 份，每份 1 MiB，总计 4 MiB。",
      "Up to 16 files, 1 MiB each and 4 MiB total.",
      "檔案超限。最多 16 份，每份 1 MiB，共 4 MiB。",
      "최대 16개, 각 1 MiB, 총 4 MiB입니다.",
      "最大16件、各1 MiB、合計4 MiBまでです。",
    ),
    idle: "",
    done: "",
    cancelled: t(
      "已取消，原记录保留",
      "Cancelled. Previous files kept.",
      "已取消，保留原記錄",
      "취소됨. 기존 파일 유지",
      "中止しました。以前の記録を保持します",
    ),
    cleared: t(
      "已移除本页导入",
      "Imported files cleared",
      "已移除本頁匯入",
      "가져온 파일 삭제됨",
      "読み込みを解除しました",
    ),
  };
  function choose(key?: number) {
    const picker = input.current;
    if (!picker) return;
    slot.current = key;
    picker.multiple = key === undefined;
    picker.click();
  }
  function clear(next: InputFile[], cancel = false) {
    ticket.current++;
    show(next);
    set(cancel ? "cancelled" : next.length ? "done" : "cleared");
    focus();
  }
  async function read(batch: File[], key?: number) {
    if (!batch.length) return;
    const id = ++ticket.current;
    if (
      (key !== undefined && (batch.length !== 1 || !files.some((f) => f.key === key))) ||
      !canRead([...files.filter((f) => f.key !== key), ...batch])
    ) {
      set("limit");
      focus();
      return;
    }
    onReview();
    set("busy");
    const next: InputFile[] = [];
    for (const file of batch) {
      const data = await readInput(file, ++serial.current);
      if (ticket.current !== id) return;
      next.push(data);
    }
    show(key === undefined ? [...files, ...next] : files.map((f) => (f.key === key ? next[0] : f)));
    set("done");
    focus();
  }
  const states = {
    log: t("响应", "Response", "回應", "응답", "応答"),
    clock: t("计时", "Timing", "計時", "시간", "計測"),
    receipt: t("回执", "Receipt", "回執", "실행 기록", "実行記録"),
    invalid: t(
      "格式不支持或内容有误",
      "Unsupported or invalid file",
      "不支援的格式或內容有誤",
      "지원되지 않거나 잘못된 파일",
      "形式または内容が無効です",
    ),
    size: t("文件过大", "File too large", "檔案過大", "파일 크기 초과", "ファイルが大きすぎます"),
    faulty: t(
      "回执版本或内容无法核验",
      "Receipt version or contents could not be verified",
      "回執版本或內容無法核驗",
      "실행 기록 버전 또는 내용 확인 불가",
      "実行記録のバージョンまたは内容を確認できません",
    ),
    orphan: t("缺件或冲突", "Unmatched or conflicting", "缺件或衝突", "누락 또는 충돌", "不足または競合"),
  };
  return (
    <details
      className={css.panel}
      data-observe=""
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void read(Array.from(e.dataTransfer.files));
      }}
    >
      <summary>
        <strong>{title}</strong> · {t("零次推理", "Zero model calls", "零次推論", "추론 0회", "推論 0 回")}
      </summary>
      <p>
        {t(
          "先选响应，也可一起拖入计时和回执。按文件内容配对，不改动私人题单。",
          "Start with a response or drop logs, timings and receipts together. Content matching leaves your private tasks untouched.",
          "先選回應，也可一起拖入計時和回執。按檔案內容配對，保留私人題單。",
          "응답 파일만 선택하거나 시간 파일, 실행 기록도 함께 놓으세요. 내용으로 연결하며 개인 문제는 유지합니다.",
          "応答のみ、または計測と実行記録も一緒に選択できます。内容で照合し、個人の設問は保持します。",
        )}
      </p>
      <div className={css.actions}>
        <button type="button" className={action} data-observe-open="" onClick={() => choose()}>
          {t("选择本机文件", "Choose local files", "選取本機檔案", "로컬 파일 선택", "ローカルファイルを選択")}
        </button>
        <input
          type="file"
          hidden
          multiple
          data-observe-files=""
          ref={input}
          onChange={(e) => {
            const batch = Array.from(e.target.files ?? []);
            e.target.value = "";
            const key = slot.current;
            slot.current = undefined;
            e.target.multiple = true;
            void read(batch, key);
          }}
        />
        {busy ? (
          <button type="button" className={action} data-observe-cancel="" onClick={() => clear(files, true)}>
            {t("取消读取", "Cancel reading", "取消讀取", "읽기 취소", "読み込みを中止")}
          </button>
        ) : (
          !!files.length && (
            <button data-observe-clear="" type="button" className={action} onClick={() => clear([])}>
              {t("清空导入", "Clear imports", "清空匯入", "가져오기 지우기", "読み込みを解除")}
            </button>
          )
        )}
      </div>
      <div ref={notice} role="status" tabIndex={-1} aria-busy={busy} data-observe-status={phase}>
        {labels[phase]}
        {!!files.length && (
          <p>
            {states.log} {rows.length} · {states.clock} {rows.filter((r) => r.timing).length} · {states.receipt}{" "}
            {matched.length}
          </p>
        )}
      </div>
      {files.map((file) => {
        const data = file.kind === "piece" ? file.piece.data : undefined;
        const kind =
          file.kind === "invalid"
            ? file.problem === "receipt"
              ? states.faulty
              : file.problem === "size"
                ? states.size
                : states.invalid
            : file.kind === "receipt"
              ? states.receipt
              : states[data!.kind];
        return (
          <div className={css.observationFile} key={file.key} data-observe-item={file.key}>
            <span>
              #{file.key} · {kind} · <bdi>{file.name}</bdi>
              {(file.kind === "receipt" || data?.kind === "clock") &&
                !attached.has(file.key) &&
                " · " + states.orphan}
            </span>
            <button
              type="button"
              className={action}
              data-observe-replace={file.key}
              onClick={() => choose(file.key)}
            >
              {t("更换", "Replace", "更換", "교체", "差し替え")} #{file.key}
            </button>
            <button
              type="button"
              className={action}
              data-observe-remove={file.key}
              onClick={() => clear(files.filter((f) => f.key !== file.key))}
            >
              {t("移除", "Remove", "移除", "제거", "削除")} #{file.key}
            </button>
          </div>
        );
      })}
      {!!matched.length && (
        <p className={css.note}>
          {t(
            "文件一致性只供复查。无法据此核实操作者或独立复现。",
            "File consistency cannot establish who ran a test or prove independent replication.",
            "檔案一致性僅供複查，無法據此確認操作者或獨立重現。",
            "파일 일치만으로 실행자나 독립 재현을 확인할 수 없습니다.",
            "ファイルの整合性だけでは実行者や独立した再現を証明できません。",
          )}
        </p>
      )}
      <ObservationCompare rows={rows.filter((r) => r.timing)} />
      {rows.map((row) => (
        <ObservationReadings key={row.key} row={row} />
      ))}
      <ObservationScenario samples={samples} batchKey={files.map((f) => f.key).join(",")} />
      <PortableMachine />
    </details>
  );
}
