"use client";
import { useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { IntakeProps } from "./portable-intake";
import type { PortableSide } from "./portable-types";
import { StreamFault, maxStreamBytes, streamStage, streamSummary, type StreamPreview } from "./portable-stream";
import { recoveryText } from "./portable-recovery-text";
import { portableHistoryText } from "./portable-history-text";
import { intakeText } from "./portable-intake-text";
import { outstanding } from "./portable-scope";
import { saveLocal } from "./PortableQueue";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { PortableNativeStats } from "./PortableNativeStats";
import type { NativeStats } from "./portable-native-stats";
import { PortableClientClock } from "./PortableClientClock";
import {CapturePairs} from "./CapturePairs";
import { PortableWaitReport } from "./PortableWaitReport";
import { timedStream, type TimingFault, type Timing } from "./portable-client-clock";
import type { TimedAttempt } from "./portable-wait-binding";
import css from "./PortableReview.module.css";

const action = "analysis-action";
const protocols = { lm: "LM Studio", chat: "Chat Completions", ollama: "Ollama" };
export function PortableStream(props: IntakeProps) {
  const { active, plan, rows, accept } = props;
  const t = useInterfaceText(),
    c = intakeText(t),
    r = recoveryText(t);
  const [source, show] = useState<{
      key: number;
      preview: StreamPreview;
      stats: NativeStats;
      parse?: (text: string) => Timing;
      unavailable?: TimingFault;
    }>(),
    [runs, update] = useState<TimedAttempt[]>([]),
    [error, fail] = useState<StreamFault>(),
    [busy, wait] = useState(false);
  const [selected, pick] = useState(""),
    [approved, allow] = useState<typeof rows>(),
    [note, report] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const feedback = useRef<HTMLDivElement>(null),
    focus = useFocusAfterAction(feedback),
    version = useRef(0);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  function reset() {
    version.current++;
    pick("");
    allow(undefined);
    show(undefined);
    fail(undefined);
    wait(false);
    report("");
  }
  async function read(file: File) {
    reset();
    wait(true);
    const now = version.current;
    try {
      if (file.size > maxStreamBytes) throw new StreamFault(1, "size");
      const bytes = await file.arrayBuffer();
      if (now !== version.current) return;
      const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      const loaded = await timedStream(raw);
      if (now === version.current) show({ ...loaded, key: now });
    } catch (e) {
      if (now === version.current) fail(e instanceof StreamFault ? e : new StreamFault(1));
    } finally {
      if (now === version.current) {
        wait(false);
        focus();
      }
    }
  }
  const preview = source?.preview;
  const pending = outstanding(plan, active, rows),
    side = selected[0] as PortableSide,
    line = Number(selected.slice(1));
  const attached = preview?.logDigest && runs.find((r) => r.digest === preview.logDigest);
  const mismatch = attached && (attached.side !== side || attached.line !== line);
  const check = preview && selected && !mismatch && streamStage(props, preview, side, line);
  const result = preview?.result;
  const labels = {
    ...portableHistoryText(t).state,
    refused: t("模型拒答", "Refusal", "模型拒答", "응답 거부", "回答拒否"),
    conflict: t("记录不一致", "Inconsistent stream", "記錄不一致", "기록 불일치", "記録の不一致"),
  };
  const hint = t(
    "请核对原始日志与结束原因。只读预览不会触发补测。",
    "Check the original log and stop reason. Previewing never retries.",
    "請核對原始記錄與結束原因。預覽不會補測。",
    "원본 로그와 종료 원인을 확인하세요. 미리보기는 재실행하지 않습니다.",
    "元のログと終了理由を確認してください。プレビューでは再実行しません。",
  );
  const limits = t(
    "单次响应，最多 1 MiB、2,048 帧",
    "One response, up to 1 MiB and 2,048 frames",
    "單次回應，最多 1 MiB、2,048 幀",
    "응답 한 건, 최대 1 MiB 및 2,048프레임",
    "応答 1 件、最大 1 MiB・2,048 フレーム",
  );
  return (
    <details className={css.panel} data-stream="">
      <summary>
        {t(
          "从流式日志找回答案",
          "Recover an answer from a stream",
          "從串流記錄找回答案",
          "스트림 로그에서 응답 복구",
          "ストリームログから回答を復元",
        )}
      </summary>
      <p className={css.note}>LM Studio · Ollama · Chat Completions</p>
      <CapturePairs intake={props} runs={runs} update={update} />
      <p>{limits}</p>
      <div className={css.actions}>
        <button type="button" className={action} data-stream-open="" onClick={() => picker.current?.click()}>
          {t("选择响应日志", "Choose response log", "選取回應記錄", "응답 로그 선택", "応答ログを選択")}
        </button>
        <input
          type="file"
          data-stream-file=""
          hidden
          ref={picker}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void read(file);
          }}
        />
        {(busy || preview || error) && (
          <button
            className={action}
            type="button"
            data-stream-clear=""
            onClick={() => {
              reset();
              focus();
            }}
          >
            {t("清除日志", "Clear log", "清除記錄", "로그 지우기", "ログを消去")}
          </button>
        )}
      </div>
      <div tabIndex={-1} ref={feedback} role="status" aria-busy={busy}>
        {error && (
          <p role="alert" data-stream-invalid="">
            L{error.line} · {error.issue === "size" ? limits : error.issue === "mapping" ? c.request : c.invalid} ·{" "}
            {hint}
          </p>
        )}
        {preview && result && (
          <p data-stream-status={result.status}>
            <strong>
              {protocols[preview.protocol]} · {labels[result.status]}
            </strong>{" "}
            {result.issueLine && "· L" + result.issueLine}
          </p>
        )}
        {note && <p>{note}</p>}
      </div>
      {result && preview && (
        <>
          <div className={css.scores}>
            <div className={css.tile}>
              {t("正文片段", "Answer chunks", "正文片段", "본문 조각", "本文断片")}
              <strong>{result.chunks}</strong>
            </div>
            <div className={css.tile}>
              {t("思考片段", "Reasoning chunks", "思考片段", "추론 조각", "推論断片")}
              <strong>{result.reasoning}</strong>
            </div>
            <div className={css.tile}>
              {t("输入 / 输出", "Input / output", "輸入 / 輸出", "입력 / 출력", "入力 / 出力")} · tokens
              <strong>
                {result.input ?? "—"} / {result.output ?? "—"}
              </strong>
            </div>
          </div>
          {result.model && (
            <p>
              <bdi>{result.model}</bdi>
            </p>
          )}
          {result.text && (
            <pre dir="auto" className={css.logBody} tabIndex={0} data-stream-body="">
              {result.text}
            </pre>
          )}
          {source && <PortableNativeStats stats={source.stats} />}
          <label>
            {c.side} · {c.noInput}
            <select
              data-stream-slot=""
              value={selected}
              onChange={(e) => {
                pick(e.target.value);
                allow(undefined);
                report("");
              }}
            >
              <option value="">—</option>
              {(["A", "B"] as const).flatMap((k) =>
                active[k].map((n) => (
                  <option key={k + n} value={k + n}>
                    {k} · #{n}
                    {!pending[k].includes(n) && " · " + r.received}
                  </option>
                )),
              )}
            </select>
          </label>
        </>
      )}
      {!busy && !error && (
        <PortableClientClock
          key={source?.key ?? "empty"}
          preview={preview}
          parse={source?.parse}
          unavailable={source?.unavailable}
          input={source && !source.stats.invalid ? source.stats.input : null}
          slot={selected}
          intake={props}
          runs={runs}
          add={(run) => update((prev) => [...prev, run])}
        />
      )}
      {result && preview && (
        <>
          {result.status !== "complete" ? (
            <p>{hint}</p>
          ) : (
            <>
              {selected &&
                !check &&
                (pending[side].includes(line) ? <p role="alert">{r.invalid}</p> : <p>{r.received}</p>)}
              {check && (
                <div className={css.card}>
                  <pre dir="auto">{plan.tasks.find((task) => task.line === line)?.prompt}</pre>
                  <p data-stream-trial="">{r[check.row.verdict]}</p>
                  <label className={css.confirm}>
                    <input
                      type="checkbox"
                      data-stream-confirm=""
                      checked={approved === rows}
                      onChange={(e) => allow(e.target.checked ? rows : undefined)}
                    />
                    {t(
                      "已核对题号和侧别，按手工关联入账。",
                      "I checked the task and side. Record a manual match.",
                      "已核對題號和側別，以手動關聯登錄。",
                      "문항과 대상을 확인했습니다. 수동 연결로 기록합니다.",
                      "設問と対象を確認し、手動対応として記録します。",
                    )}
                  </label>
                  <button
                    type="button"
                    className={action}
                    data-stream-accept=""
                    disabled={approved !== rows}
                    onClick={() => {
                      if (approved !== rows) return;
                      if (accept(side, check.stage)) {
                        reset();
                        report(c.done);
                      } else report(r.error);
                      focus();
                    }}
                  >
                    {t("加入答卷", "Add answer", "加入答卷", "응답 추가", "回答を追加")}
                  </button>
                </div>
              )}
            </>
          )}
          <details className={css.panel} data-stream-summary="">
            <summary>{t("只分享计数", "Share counts only", "只分享計數", "수치만 공유", "集計のみ共有")}</summary>
            <pre dir="ltr">{streamSummary(preview)}</pre>
            <button
              className={action}
              type="button"
              onClick={() => {
                try {
                  saveLocal(streamSummary(preview), "stream-counts.json");
                  report(c.saved);
                } catch {
                  report(r.error);
                }
                focus();
              }}
            >
              {t("下载摘要", "Download summary", "下載摘要", "요약 다운로드", "概要を保存")}
            </button>
          </details>
        </>
      )}
      <PortableWaitReport active={active} runs={runs} update={update} />
    </details>
  );
}
