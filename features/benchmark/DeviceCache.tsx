"use client";

import { useMemo, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { cacheWindow, type CacheSide } from "./device-cache";
import { cacheSelection, cacheShare, cacheDelta, slices, type CacheSlice } from "./cache-view";
import type { DeviceRow } from "./device-breakdown";
import { CacheReview } from "./CacheReview";
import type { ReviewProps } from "./cache-review";
import css from "./DeviceCache.module.css";
import pane from "./DeviceInsight.module.css";

function download(summary: string) {
  const url = URL.createObjectURL(new Blob([summary], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "prompt-cache.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function DeviceCache(props: ReviewProps) {
  const t = useInterfaceText();
  const [open, setOpen] = useState(false);
  return (
    <details
      data-cache-window=""
      className={`analysis-pane ${css.cache} ${pane.pane}`}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span className={css.heading}>
          <StudioIcon name="clock" size={16} />
          {t(
            "输入缓存与等待时间",
            "Prompt cache and wait time",
            "輸入快取與等候時間",
            "입력 캐시 및 대기 시간",
            "入力キャッシュと待ち時間",
          )}
        </span>
      </summary>
      {open && <><CacheReport rows={props.logs[props.index]} /><CacheReview {...props} /></>}
    </details>
  );
}

function CacheReport({ rows }: { rows: DeviceRow[] }) {
  const { locale } = useLocale();
  const t = useInterfaceText();
  const [slice, setSlice] = useState<CacheSlice>("all");
  const [length, setLength] = useState("");
  const w = useMemo(() => cacheWindow(rows), [rows]);
  const sel = useMemo(() => cacheSelection(rows, slice), [rows, slice]);
  const group = w.groups.find((g) => String(g.promptTokens) === length) ?? w.groups[0];
  const summary = JSON.stringify(cacheShare(w), null, 2);
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const signed = new Intl.NumberFormat(locale, { maximumFractionDigits: 3, signDisplay: "exceptZero" });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const fmt = (v: number | null) => (v === null ? "—" : number.format(v));
  const ms = (v: number | null, delta = false) => (v === null ? "—" : (delta ? signed : number).format(v) + " ms");
  const names = {
    all: t("全部成功请求", "All successful requests", "所有成功請求", "성공한 모든 요청", "成功した全リクエスト"),
    miss: t("未命中", "Miss", "未命中", "미적중", "ヒットなし"),
    hit: t("有命中", "Any hit", "有命中", "캐시 적중", "一部または完全ヒット"),
    full: t("全部命中", "Full hit", "完全命中", "완전 적중", "完全ヒット"),
    partial: t("部分命中", "Partial hit", "部分命中", "부분 적중", "部分ヒット"),
    unknown: t("未知", "Unknown", "未知", "알 수 없음", "不明"),
  };
  const segments = [
    ["full", w.full, "var(--good)"],
    ["partial", w.partial, "var(--blue)"],
    ["miss", w.miss, "var(--warning)"],
    ["unknown", w.succeeded - w.known, "color-mix(in srgb, var(--body) 43%, var(--rail))"],
  ] as const;
  const onTime = t("按时答对", "Correct on time", "準時答對", "제시간 내 정답", "時間内の正答");
  const first = t("首字", "First text", "首字", "첫 글자", "最初の文字");
  const total = t("总等待", "Total wait", "總等候", "총 대기", "合計待ち時間");
  const reason = [
    [t("缺输入计数", "Missing input count", "缺少輸入計數", "입력 수 없음", "入力数なし"), w.missingInput],
    [t("输入计数无效", "Invalid input count", "輸入計數無效", "잘못된 입력 수", "不正な入力数"), w.invalidInput],
    [t("输入为零", "Zero input", "輸入為零", "입력 0", "入力ゼロ"), w.zeroInput],
    [t("缺缓存计数", "Missing cache count", "缺少快取計數", "캐시 수 없음", "キャッシュ数なし"), w.missingCache],
    [
      t("缓存计数无效", "Invalid cache count", "快取計數無效", "잘못된 캐시 수", "不正なキャッシュ数"),
      w.invalidCache,
    ],
    [
      t("缓存量超过输入量", "Cache exceeds input", "快取量超出輸入量", "입력 초과 캐시 수", "入力数を超過"),
      w.overInput,
    ],
  ] as const;
  function pair(side: CacheSide, label: string) {
    return (
      <div>
        <strong>
          {label} · {side.succeeded}
        </strong>
        <dl>
          <div>
            <dt>{first} P50</dt>
            <dd>
              {ms(side.first.p50)} · n={side.first.count}
            </dd>
          </div>
          <div>
            <dt>{total} P50</dt>
            <dd>
              {ms(side.total.p50)} · n={side.total.count}
            </dd>
          </div>
          <div>
            <dt>{onTime}</dt>
            <dd>
              {side.correctTimely} / {side.succeeded}
            </dd>
          </div>
        </dl>
      </div>
    );
  }
  return (
    <div className={css.details}>
      <p>
        {t(
          "只统计本窗口的成功请求。没有缓存计数时，无法判断是否命中。",
          "Only successful requests in this window are eligible. A missing cache count leaves the result unknown.",
          "僅統計本視窗的成功請求。缺少快取計數時無法判斷是否命中。",
          "이 구간에서 성공한 요청만 집계합니다. 캐시 수가 없으면 적중 여부를 알 수 없습니다.",
          "この区間の成功分のみを集計します。キャッシュ数がなければヒットの有無は不明です。",
        )}
      </p>
      <dl className={css.metrics}>
        <div>
          <dt>{t("计数有效 / 成功", "Known / successful", "有效計數 / 成功", "유효 / 성공", "有効 / 成功")}</dt>
          <dd data-cache-known="">
            {w.known} / {w.succeeded}
          </dd>
        </div>
        <div>
          <dt>{t("计数覆盖率", "Coverage", "計數涵蓋率", "측정 비율", "計測率")}</dt>
          <dd>{w.coverage === null ? "—" : percent.format(w.coverage)}</dd>
        </div>
        <div>
          <dt>
            {t(
              "已知输入中复用的 token",
              "Reused share of known tokens",
              "已知輸入中重用的 token",
              "측정된 입력 토큰 재사용률",
              "計測済み入力の再利用率",
            )}
          </dt>
          <dd>{w.weightedShare === null ? "—" : percent.format(w.weightedShare)}</dd>
        </div>
      </dl>
      {w.succeeded > 0 && (
        <div className={css.stack} data-cache-scale="" aria-hidden="true">
          {segments.map(([id, n, color]) =>
            n > 0 ? <span key={id} style={{ flexGrow: n, backgroundColor: color }} /> : null,
          )}
        </div>
      )}
      <div className={pane.flex}>
        {segments.map(([id, n, color]) => (
          <span key={id} className={css.line}>
            <i style={{ backgroundColor: color }} />
            {names[id]} {n}
          </span>
        ))}
      </div>
      {(w.succeeded !== w.planned || w.known !== w.succeeded) && (
        <div className={pane.flex}>
          {w.planned !== w.succeeded && (
            <p>
              {t(
                "未送达或未成功",
                "Not sent or unsuccessful",
                "未傳送或未成功",
                "미전송 또는 실패",
                "未送信または失敗",
              )}{" "}
              {w.planned - w.succeeded}
            </p>
          )}
          {reason.map(([title, n]) =>
            n > 0 ? (
              <p key={title}>
                {title} {n}
              </p>
            ) : null,
          )}
        </div>
      )}
      {w.succeeded > 0 && (
        <>
          <div className={`${pane.box} ${css.picker}`}>
            <label>
              {t("按命中情况查看", "Inspect by cache use", "依命中狀況檢視", "캐시 상태별 보기", "ヒット状況で確認")}
              <select data-cache-slice="" value={slice} onChange={(e) => setSlice(e.target.value as CacheSlice)}>
                {slices.map((s) => (
                  <option key={s} value={s}>
                    {names[s]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div role="status" className={css.details}>
            <p>
              {t("选中", "Selected", "選取", "선택", "選択")}{" "}
              <strong data-cache-count="">
                {sel.count} / {w.succeeded}
              </strong>{" "}
              · {onTime} {sel.onTime} / {sel.count}
            </p>
            <p>
              {t("可核对的请求", "With valid counts", "可核對的請求", "유효 요청", "有効な記録")} {sel.reported} ·{" "}
              {t("输入", "Input", "輸入", "입력", "入力")} {fmt(sel.input)} ·{" "}
              {t("复用", "Reused", "重用", "재사용", "再利用")} {fmt(sel.cached)} ·{" "}
              {t("未复用", "Uncached", "未重用", "미사용", "未再利用")} {fmt(sel.uncached)} token
            </p>
          </div>
        </>
      )}
      <div className={`${pane.row} ${css.details}`}>
        <strong>
          {t(
            "同长度对照 · 全窗口",
            "Equal input lengths · Entire window",
            "相同長度對照 · 全視窗",
            "동일 길이 비교 · 전체 구간",
            "同じ入力長で比較 · 区間全体",
          )}
        </strong>
        {group ? (
          <>
            <div className={`${pane.box} ${css.picker}`}>
              <label>
                {t("输入长度", "Input length", "輸入長度", "입력 길이", "入力長")} (tokens)
                <select
                  data-cache-length=""
                  value={String(group.promptTokens)}
                  onChange={(e) => setLength(e.target.value)}
                >
                  {w.groups.map((g) => (
                    <option key={g.promptTokens} value={String(g.promptTokens)}>
                      {fmt(g.promptTokens)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className={css.pair}>
              {pair(group.hit, names.hit)}
              {pair(group.miss, names.miss)}
            </div>
            <p role="status" className={css.difference}>
              {t("命中组减未命中组", "Hit minus miss", "命中組減未命中組", "적중 − 미적중", "ヒットあり − なし")} ·{" "}
              {first} {ms(cacheDelta(group, "first"), true)} · {total} {ms(cacheDelta(group, "total"), true)}
            </p>
            <p>
              {t(
                "从计划时刻计时，含排队。首字只计实测流式响应，n 为有效计时数。输入等长不代表前缀相同，差值不能证明缓存带来的提速。",
                "Wait starts at scheduled arrival and includes queuing. First text uses measured streams only. n counts valid timings. Equal length does not imply identical prefixes or prove a cache speedup.",
                "從預定時刻計時，含排隊。首字僅計實測串流，n 為有效計時數。長度相同不代表前綴相同，差值無法證明快取加速。",
                "예약 시점부터 대기열을 포함해 측정합니다. 첫 글자는 실측 스트림만 집계하며 n은 유효 측정 수입니다. 길이가 같아도 접두사는 다를 수 있어 캐시의 속도 효과를 입증할 수 없습니다.",
                "予定時刻からの待ち時間で、キューを含みます。初字は実測ストリームのみ、n は有効な計測数です。入力長が同じでも接頭辞が同じとは限らず、差からキャッシュの効果は断定できません。",
              )}
            </p>
          </>
        ) : (
          <p>
            {t(
              "没有同一输入长度下的命中和未命中记录，无法对照。",
              "No input length has both hits and misses in this window.",
              "沒有相同輸入長度的命中與未命中記錄，無法對照。",
              "같은 입력 길이에서 적중과 미적중이 모두 있는 기록이 없습니다.",
              "同じ入力長でヒットありとなしが揃っていません。",
            )}
          </p>
        )}
      </div>
      <details className={pane.row} data-cache-preview="">
        <summary>
          {t("分享本窗口计数", "Share window counts", "分享本視窗計數", "구간 집계 공유", "区間の件数を共有")}
        </summary>
        <pre>{summary}</pre>
        <button type="button" className="analysis-action" data-export-cache="" onClick={() => download(summary)}>
          {t("下载计数", "Download counts", "下載計數", "집계 다운로드", "件数を保存")} · JSON
        </button>
      </details>
    </div>
  );
}
