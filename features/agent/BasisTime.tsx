"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Labor } from "./basis-types";
import {
  activities,
  begin,
  finish,
  laborFor,
  limit,
  manualSlot,
  type Activity,
  type Slot,
} from "./basis-time";
import { costWords } from "./revision-cost-copy";
import { fmt } from "./crossover-copy";
import css from "./Continuation.module.css";
import panel from "./RevisionCost.module.css";

type Props = { locale: string; value: Labor | undefined; onChange: (v: Labor | undefined) => void };
const now = () => Math.round(performance.now());

export default function BasisTime({ locale, value, onChange }: Props) {
  const c = costWords(locale),
    { t } = c;
  const kinds = {
    search: t("找资料", "Find files", "找資料", "자료 찾기", "資料探し"),
    review: t("核对原件", "Check originals", "核對原件", "원본 확인", "原本の確認"),
    record: t("补录", "Fill gaps", "補錄", "추가 입력", "追記"),
    wait: t("等模型回复", "Wait for the model", "等模型回覆", "모델 응답 대기", "モデルの応答待ち"),
  };
  const [kind, choose] = useState<Activity>("search");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [from, fromChange] = useState(""),
    [to, toChange] = useState("");
  const [invalid, warn] = useState(false);
  const [elapsed, tick] = useState(0);
  const [running, edit] = useState(false);
  const clock = useRef<ReturnType<typeof begin>>(undefined);
  const origin = useRef<number>();
  const timer = useRef<HTMLButtonElement>(null);
  const sec = (n: number) => fmt(n, locale, true);
  const cap = slots.length >= limit;
  const summaryOnly = !!value && !slots.length;
  const save = useCallback(
    (rows: Slot[]) => {
      setSlots(rows);
      warn(false);
      onChange(laborFor(rows));
    },
    [onChange],
  );
  const pause = useCallback(() => {
    const current = clock.current;
    if (!current) return;
    clock.current = undefined;
    edit(false);
    const span = finish(now(), current);
    if (span) save([...slots, span]);
    else {
      save(slots);
      warn(true);
    }
  }, [save, slots]);
  useEffect(() => {
    if (!running) return;
    const hidden = () => {
      if (document.hidden) pause();
    };
    const id = window.setInterval(() => {
      const run = clock.current;
      if (run) tick(now() - run.origin - run.start);
    }, 250);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", pause);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", pause);
    };
  }, [pause, running]);
  function toggle() {
    if (running) {
      pause();
      return;
    }
    const run = begin(slots, kind, now(), origin.current);
    if (!run) {
      warn(true);
      return;
    }
    origin.current = run.origin;
    clock.current = run;
    tick(0);
    warn(false);
    edit(true);
    if (value) onChange(undefined);
  }
  const action = running ? c.pause : origin.current === undefined ? c.start : c.resume;
  function reset() {
    origin.current = undefined;
    fromChange("");
    toChange("");
    save([]);
    requestAnimationFrame(() => timer.current?.focus());
  }
  return (
    <details
      data-basis-time=""
      className={css.box + " " + panel.panel}
      onToggle={(e) => {
        if (!e.currentTarget.open) pause();
      }}
    >
      <summary>
        {t("查证花了多久", "Time spent verifying", "查證花了多久", "확인에 든 시간", "検証にかかった時間")}
        {value ? " · " + sec(value.active + value.wait) : ""}
      </summary>
      <div className={css.study}>
        <small>
          {t(
            "暂停后再换类别。折叠或切到后台会暂停。只保留汇总。",
            "Pause before changing activities. Collapsing or hiding this tab pauses timing. Only totals are kept.",
            "暫停後再換類別。摺疊或切到背景會暫停。只保留彙總。",
            "활동을 바꾸기 전에 멈추세요. 패널을 닫거나 탭을 숨기면 멈춥니다. 합계만 남습니다.",
            "作業を切り替える前に一時停止します。折りたたみやタブの非表示でも停止します。集計値のみ保持します。",
          )}
        </small>
        {summaryOnly && (
          <small>
            {t(
              "当前仅有汇总。重新计时前请先清除。",
              "Only a summary remains. Clear it before recording new intervals.",
              "目前僅有彙總。重新計時前請先清除。",
              "합계만 남아 있습니다. 새로 기록하려면 먼저 지우세요.",
              "集計のみ残っています。再計測するには先に消去してください。",
            )}
          </small>
        )}
        <label>
          {t("活动", "Activity", "活動", "활동", "作業")}
          <select
            data-bt-kind=""
            value={kind}
            disabled={running || cap || summaryOnly}
            onChange={(e) => choose(e.target.value as Activity)}
          >
            {activities.map((x) => (
              <option key={x} value={x}>
                {kinds[x]}
              </option>
            ))}
          </select>
        </label>
        <div className={css.row}>
          <button
            ref={timer}
            type="button"
            className="cc-primary"
            data-bt-start={!running && origin.current === undefined ? "" : undefined}
            data-bt-resume={!running && origin.current !== undefined ? "" : undefined}
            data-bt-pause={running ? "" : undefined}
            disabled={cap || summaryOnly}
            onClick={toggle}
          >
            {action}
          </button>
          {running && (
            <span role="timer" aria-live="off">
              {sec(elapsed / 1000)}
            </span>
          )}
          {!running && (!!slots.length || summaryOnly || origin.current !== undefined) && (
            <button type="button" className="cc-link" data-bt-reset="" onClick={reset}>
              {t("清除计时", "Clear timing", "清除計時", "기록 지우기", "計測を消去")}
            </button>
          )}
        </div>
        {cap && (
          <small role="status">
            {t(
              "已满 128 段，请检查已有记录。",
              "128 intervals reached. Review existing entries.",
              "已滿 128 段，請檢查已有記錄。",
              "최대 128개입니다. 기존 구간을 확인하세요.",
              "上限の128件です。既存の区間を確認してください。",
            )}
          </small>
        )}
        {!summaryOnly && (
          <details data-bt-log="">
            <summary>
              {t("手动补记时间段", "Add an interval", "手動補記時間段", "구간 직접 추가", "区間を手入力")}
            </summary>
            <div className={css.study}>
              <small>
                {t(
                  "从第一次开始算起，使用同一时间轴的秒数。先补记时，计时器从最晚的结束点接续。",
                  "Use seconds from the first start. If you log by hand first, the timer starts at the last end point.",
                  "從第一次開始算起，使用同一時間軸的秒數。先補記時，計時器從最後的結束點接續。",
                  "처음부터의 초 단위로 입력하세요. 먼저 수동으로 기록했다면 마지막 종료 시점부터 측정합니다.",
                  "最初の開始時点からの秒数を指定。先に手入力した場合は最後の終了時点から計測します。",
                )}
              </small>
              <div className={css.columns}>
                {(["from", "to"] as const).map((x) => (
                  <label key={x}>
                    {x === "from"
                      ? t("开始秒数", "Start (s)", "開始秒數", "시작(초)", "開始秒")
                      : t("结束秒数", "End (s)", "結束秒數", "종료(초)", "終了秒")}
                    <input
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      data-bt-from={x === "from" ? "" : undefined}
                      data-bt-to={x === "to" ? "" : undefined}
                      value={x === "from" ? from : to}
                      maxLength={9}
                      disabled={running || cap}
                      onChange={(e) => {
                        (x === "from" ? fromChange : toChange)(e.target.value);
                        warn(false);
                      }}
                    />
                  </label>
                ))}
              </div>
              <button
                type="button"
                className="cc-button"
                data-bt-add=""
                disabled={running || cap}
                onClick={() => {
                  const piece = manualSlot(kind, from, to);
                  if (!piece) {
                    warn(true);
                    return;
                  }
                  save([...slots, piece]);
                  fromChange(to);
                  toChange("");
                }}
              >
                {t("加入记录", "Add interval", "加入記錄", "구간 추가", "区間を追加")}
              </button>
            </div>
          </details>
        )}
        {invalid && (
          <span role="alert">
            {t(
              "时间段无效。请按先后填写 0 到 86400 秒，最多三位小数。",
              "Use an increasing interval between 0 and 86400 seconds with at most three decimal places.",
              "時間段無效。請按先後填寫 0 到 86400 秒，最多三位小數。",
              "0에서 86400초 사이의 값을 오름차순으로 소수 셋째 자리까지 입력하세요.",
              "0～86400秒の範囲で、開始より後の終了を指定してください。小数は3桁までです。",
            )}
          </span>
        )}
        {value && (
          <div role="status" data-bt-total="" className={css.study}>
            <b>
              {t("合计", "Total", "合計", "합계", "合計")} · {sec(value.active + value.wait)}
            </b>
            <span>
              {t("人工", "Human", "人工", "직접 작업", "人の作業")} · {sec(value.active)} ·{" "}
              {t("仅等待", "Wait only", "僅等待", "대기만", "待機のみ")} · {sec(value.wait)}
            </span>
            <small>
              {activities
                .slice(0, 3)
                .map((x) => kinds[x] + " " + sec(value[x]))
                .join(" · ")}
            </small>
            <small>
              {t(
                "分类可重叠，已扣除重复用时",
                "Deducted overlapping time",
                "分類可重疊，已扣除重複用時",
                "중복으로 차감된 시간",
                "重複分を除外済み",
              )}{" "}
              · {sec(value.overlap)}
            </small>
          </div>
        )}
        {!!slots.length && (
          <details>
            <summary>
              {t("核对记录", "Review intervals", "核對記錄", "구간 확인", "区間を確認")} · {slots.length}
            </summary>
            {slots.map((x, i) => (
              <div className={css.row} key={i}>
                <span>
                  {kinds[x.kind]} · {sec(x.start / 1000)} – {sec(x.end / 1000)}
                </span>
                <button
                  type="button"
                  className="cc-link"
                  data-bt-remove={i + 1}
                  disabled={running}
                  onClick={() => {
                    if (slots.length === 1) reset();
                    else save(slots.filter((_, k) => k !== i));
                  }}
                >
                  {t("移除", "Remove", "移除", "삭제", "削除")} #{i + 1}
                </button>
              </div>
            ))}
          </details>
        )}
      </div>
    </details>
  );
}
