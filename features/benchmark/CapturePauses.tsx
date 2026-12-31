"use client";
import { useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { revealText } from "./portable-client-clock";
import { maxStreamBytes } from "./portable-stream";
import { stageCheck, pauseCounts } from "./capture-pauses";
import { reuseLimits } from "./capture-limits";
import { saveLocal } from "./PortableQueue";
import type { TimedAttempt } from "./portable-wait-binding";
import css from "./PortableReview.module.css";

const action = "analysis-action";
export function CaptureLimits({ values, restore }: { values: number[]; restore: (v: number[]) => void }) {
  const t = useInterfaceText(),
    [message, set] = useState("");
  const labels = {
    save: t(
      "仅保存这三项时限",
      "Save only these limits",
      "只儲存這三項時限",
      "세 기준만 저장",
      "この 3 件の期限のみ保存",
    ),
    restore: t("沿用上次时限", "Reuse saved limits", "沿用上次時限", "저장한 기준 적용", "保存した期限を使用"),
    clear: t("移除已存时限", "Forget saved limits", "清除已存時限", "저장한 기준 삭제", "保存した期限を削除"),
  };
  return (
    <>
      <div className={css.actions}>
        {(["save", "restore", "clear"] as const).map((op) => (
          <button
            key={op}
            type="button"
            className={action}
            data-limits={op}
            onClick={() => {
              const next = reuseLimits(op, values);
              if (op === "restore" && next) restore(next);
              set(
                next
                  ? labels[op] + " · " + t("完成", "Done", "完成", "완료", "完了")
                  : t(
                      "无有效记录或存储不可用",
                      "No valid record or storage unavailable",
                      "無有效記錄或儲存空間無法使用",
                      "기록이 없거나 저장소를 사용할 수 없습니다",
                      "有効な記録がないか保存先を使えません",
                    ),
              );
            }}
          >
            {labels[op]}
          </button>
        ))}
      </div>
      <p role="status">{message}</p>
    </>
  );
}
function values(run: TimedAttempt, first: number, pause: number) {
  return stageCheck(run.visible == null ? null : run.visible - run.started, run.pauses, first, pause);
}
export function PauseReview({ runs, first, pause }: { runs: TimedAttempt[]; first: number; pause: number }) {
  const t = useInterfaceText(),
    [failed, fail] = useState(false);
  const slow = runs.filter((r) => values(r, first, pause).stalled);
  const counts = pauseCounts(runs, first, pause);
  return (
    <>
      <p className={css.note} aria-live="polite" data-stalled={slow.length}>
        {t(
          "首字按时，随后停顿超限",
          "On-time start, then stalled",
          "首字準時，隨後停頓超限",
          "첫 본문 수신 후 지연",
          "開始は期限内、その後に遅延",
        )}{" "}
        · {slow.length} {slow.map((r) => r.side + " #" + r.line).join(" · ")}
      </p>
      <details data-pause-export="">
        <summary>
          {t(
            "停顿复查 · 仅计数",
            "Review stalls · counts only",
            "停頓複查 · 僅計數",
            "지연 확인 · 집계만",
            "遅延確認 · 件数のみ",
          )}
        </summary>
        <pre dir="ltr">{counts}</pre>
        <button
          type="button"
          className={action}
          onClick={() => {
            try {
              saveLocal(counts, "pause-counts.json");
              fail(false);
            } catch {
              fail(true);
            }
          }}
        >
          {t("下载计数", "Download counts", "下載計數", "집계 다운로드", "件数を保存")}
        </button>
        {failed && <p role="alert">{t("保存失败", "Save failed", "儲存失敗", "저장 실패", "保存失敗")}</p>}
      </details>
    </>
  );
}
export function CapturePauses({
  run,
  first = 2000,
  pause = 1000,
}: {
  run: TimedAttempt;
  first?: number;
  pause?: number;
}) {
  const t = useInterfaceText(),
    [shown, expand] = useState(10);
  const [text, show] = useState<string>(),
    [line, select] = useState<number>(),
    ticket = useRef(0);
  useEffect(
    () => () => {
      ticket.current++;
    },
    [],
  );
  const p = run.pauses;
  if (!p?.text && !p?.tools.length && !p?.unpaired) return null;
  const result = values(run, first, pause);
  const state = {
    yes: t("达标", "Met", "達標", "충족", "達成"),
    no: t("超限", "Over", "超限", "초과", "超過"),
    unknown: t("待核", "Unknown", "待核", "미확인", "未確認"),
  };
  const gap = t("正文间隔", "Text gap", "正文間隔", "본문 간격", "本文の間隔");
  const span = t("正文跨度", "Text span", "正文跨度", "본문 수신 구간", "本文の受信範囲");
  const tool = t("工具调用", "Tool call", "工具呼叫", "도구 호출", "ツール呼び出し");
  const timeline = [
    ...[...p.segments].map((g) => ({ ...g, kind: span })),
    ...p.gaps.map((g) => ({ ...g, kind: gap })),
    ...p.tools.map((g) => ({ ...g, kind: tool })),
  ].sort((a, b) => a.from - b.from);
  const lines = Array.from(new Set(p.gaps.concat(p.segments).flatMap((g) => [g.from, g.to]))).sort(
    (a, b) => a - b,
  );
  const peak = p.peak;
  const selected = line ?? peak?.to ?? lines[0];
  function clear() {
    ticket.current++;
    show(undefined);
  }
  return (
    <details
      className={css.panel}
      data-pauses=""
      onToggle={(e) => {
        if (!e.currentTarget.open) clear();
      }}
    >
      <summary>
        {gap} · {peak ? peak.high + " ms · L" + peak.from + " → L" + peak.to : "—"}{" "}
        {p.unknown > 0 && " · " + state.unknown + " " + p.unknown}
      </summary>
      <p>
        {t("首段正文", "First text", "首段正文", "첫 본문", "最初の本文")} ≤ {first} ms · {state[result.text]}
        <br />
        {gap} ≤ {pause} ms · {state[result.gap]}
      </p>
      <p>
        {t(
          "仅统计接收时刻已知的相邻正文。工具耗时单列。",
          "Only adjacent timed text frames count toward the peak. Tools are separate.",
          "僅統計接收時刻已知的相鄰正文。工具耗時另列。",
          "시각을 아는 연속 본문만 집계합니다. 도구는 별도입니다.",
          "受信時刻が分かる隣接本文のみ集計。ツールは別計上です。",
        )}
      </p>
      <p>
        {t("正文帧", "Text frames", "正文幀", "본문 프레임", "本文フレーム")} {p.text} ·{" "}
        {t("同批到达", "Same tick", "同批抵達", "동시 도착", "同時受信")} {p.simultaneous} · {tool} {state.unknown}{" "}
        {p.unpaired}
      </p>
      <ol>
        {timeline.slice(0, shown).map((g, i) => (
          <li key={i}>
            {g.kind} · L{g.from} → L{g.to} · {g.missing ? state.unknown + " " + g.low + "–" + g.high : g.high} ms
          </li>
        ))}
      </ol>
      {shown < timeline.length && (
        <button type="button" className={action} onClick={() => expand((n) => n + 40)}>
          {t("再显示 40 行", "Show 40 more", "再顯示 40 行", "40개 더 보기", "さらに 40 件表示")}
        </button>
      )}
      {!!lines.length && (
        <details
          data-reveal=""
          onToggle={(e) => {
            if (!e.currentTarget.open) clear();
          }}
        >
          <summary>
            {t(
              "核对原文 · 重新选择同一日志",
              "Read original text · reselect the same log",
              "核對原文 · 重新選取同一記錄",
              "원문 확인 · 같은 로그 다시 선택",
              "原文確認 · 同じログを再選択",
            )}
          </summary>
          <label>
            {t("正文行", "Text line", "正文行", "본문 줄", "本文行")}
            <select
              value={selected}
              onChange={(e) => {
                clear();
                select(+e.target.value);
              }}
            >
              {lines.map((n) => (
                <option key={n} value={n}>
                  L{n}
                </option>
              ))}
            </select>
          </label>
          <button
            className={action}
            type="button"
            onClick={(e) => (e.currentTarget.nextElementSibling as HTMLInputElement).click()}
          >
            {t("响应日志", "Response log", "回應記錄", "응답 로그", "応答ログ")}
          </button>
          <input
            hidden
            type="file"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              clear();
              if (!file) return;
              const id = ticket.current;
              try {
                if (file.size > maxStreamBytes) throw Error();
                const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
                  await file.arrayBuffer(),
                );
                const body = await revealText(raw, run.digest, selected);
                if (ticket.current === id) show(body);
              } catch {
                if (ticket.current === id) show("");
              }
            }}
          />
          {text === "" ? (
            <p role="alert">
              {t(
                "日志不匹配或无法读取",
                "Different or unreadable log",
                "記錄不符或無法讀取",
                "다른 로그이거나 읽을 수 없음",
                "ログが異なるか読み取れません",
              )}
            </p>
          ) : (
            text && <pre dir="auto">{text}</pre>
          )}
        </details>
      )}
    </details>
  );
}
