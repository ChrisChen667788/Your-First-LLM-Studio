"use client";

import { useMemo, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { cachePairs, dispatchReview, pairedTiming, referenceWindows, type ReviewProps } from "./cache-review";
import css from "./DeviceCache.module.css";
import pane from "./DeviceInsight.module.css";

export function CacheReview(props: ReviewProps) {
  const [open, setOpen] = useState(false);
  const t = useInterfaceText();
  return (
    <details data-cache-review="" className={pane.row} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {t(
          "按发出顺序和重复窗口复核",
          "Review dispatch order and repeated windows",
          "依發送順序與重複視窗複核",
          "전송 순서와 반복 구간 검토",
          "送信順と反復区間を確認",
        )}
      </summary>
      {open && <ReviewBody {...props} />}
    </details>
  );
}

function ReviewBody({ report, logs, index }: ReviewProps) {
  const t = useInterfaceText();
  const { locale } = useLocale();
  const [reference, setReference] = useState(-1);
  const [filter, setFilter] = useState("all");
  const seq = useMemo(() => dispatchReview(logs[index], report.recipe.deadlineMs), [logs, index, report]);
  const refs = referenceWindows({ report, logs, index });
  const pairs = useMemo(
    () => (reference < 0 ? null : cachePairs({ report, logs, index }, reference)),
    [report, logs, index, reference],
  );
  const signed = new Intl.NumberFormat(locale, { maximumFractionDigits: 3, signDisplay: "exceptZero" });
  const ms = (n: number | null) => (n == null ? "—" : signed.format(n) + " ms");
  const labels = {
    all: t("全部", "All", "全部", "전체", "すべて"),
    missingInput: t("缺输入计数", "Input count missing", "缺輸入計數", "입력 수 누락", "入力数なし"),
    missingCache: t("缺缓存计数", "Cache count missing", "缺快取計數", "캐시 수 누락", "キャッシュ数なし"),
    invalid: t("计数无效", "Invalid counts", "計數無效", "잘못된 수치", "無効な数値"),
    failed: t("未成功", "Unsuccessful", "未成功", "실패", "失敗"),
    miss: t("未命中", "Miss", "未命中", "미적중", "ミス"),
    partial: t("部分命中", "Partial hit", "部分命中", "부분 적중", "一部ヒット"),
    full: t("全部命中", "Full hit", "全部命中", "모두 적중", "全ヒット"),
    changed: t("相邻类别变化", "Adjacent class changes", "相鄰類別變化", "연속 유형 전환", "隣接する分類の変化"),
    tied: t("同时发出", "Tied dispatches", "同時發送", "동시 전송", "同時送信"),
    queue: t("排队超期", "Late in queue", "排隊逾期", "대기 중 지연", "待ち行列で超過"),
    first: t("首字超期", "Late first text", "首字逾期", "첫 글자 지연", "初字で超過"),
    tail: t("首字后超期", "Late after first text", "首字後逾期", "첫 글자 후 지연", "初字の後で超過"),
    service: t(
      "服务超期，缺首字",
      "Late service, no first text timing",
      "服務逾期，缺首字",
      "서비스 지연, 첫 글자 미측정",
      "処理超過、初字未計測",
    ),
    corrected: t("错转对", "Corrected", "錯轉對", "오답 → 정답", "誤答 → 正答"),
    regressed: t("对转错", "New errors", "對轉錯", "정답 → 오답", "正答 → 誤答"),
    late: t("由准时转迟到", "New delays", "由準時轉遲到", "새 지연", "新たな遅延"),
    recovered: t("恢复准时", "Back on time", "恢復準時", "지연 해소", "期限内に回復"),
    lost: t("输入计数消失", "Input count lost", "輸入計數消失", "입력 수 사라짐", "入力数の欠落"),
    restored: t("输入计数恢复", "Input count restored", "輸入計數恢復", "입력 수 복구", "入力数の復帰"),
    bothMissing: t(
      "两次均缺输入计数",
      "Input missing twice",
      "兩次皆缺輸入計數",
      "두 번 모두 입력 수 누락",
      "両方とも入力数なし",
    ),
    length: t("输入长度变化", "Input length changed", "輸入長度變化", "입력 길이 변경", "入力長の変化"),
    unknown: t("无法比较计数", "Counts incomparable", "無法比較計數", "수치 비교 불가", "数値の比較不可"),
    more: t("等长，命中增加", "More hits at equal length", "等長，命中增加", "같은 길이, 적중 증가", "同じ長さでヒット増"),
    less: t("等长，命中减少", "Fewer hits at equal length", "等長，命中減少", "같은 길이, 적중 감소", "同じ長さでヒット減"),
    same: t(
      "等长，命中数相同",
      "Same length and hit count",
      "等長，命中數相同",
      "길이와 적중 수 동일",
      "長さとヒット数が同じ",
    ),
    fixed: t(
      "等长、等命中、等并发",
      "Same length, hits and concurrency",
      "等長、等命中、等並行",
      "길이·적중 수·동시성 동일",
      "長さ・ヒット数・同時実行数が同じ",
    ),
    load: t(
      "发出时并发未对齐",
      "Dispatch concurrency unmatched",
      "發送時並行未對齊",
      "전송 시 동시성 미일치",
      "送信時の同時実行数が不一致",
    ),
  };
  type Item = (typeof seq.items)[number];
  type Key = keyof typeof labels;
  function kind(r: Item): Key {
    return (
      r.known?.kind ??
      (r.reason === "missingInput" || r.reason === "missingCache" || r.reason === "failed" ? r.reason : "invalid")
    );
  }
  function reading(r: Item) {
    return labels[kind(r)] + (r.known ? " " + r.known.cached + "/" + r.known.prompt : r.prompt ? " —/" + r.prompt : "");
  }
  const rank = (r: Item) => r.rank + (r.tied ? " (" + labels.tied + ")" : "");
  const choice: Key[] = pairs
    ? [
        "all",
        "fixed",
        "load",
        "same",
        "more",
        "less",
        "length",
        "lost",
        "restored",
        "bothMissing",
        "unknown",
        "corrected",
        "regressed",
        "late",
        "recovered",
      ]
    : ["all", "changed", "tied", "miss", "partial", "full", "missingInput", "missingCache", "invalid", "failed"];
  function match(r: NonNullable<typeof pairs>[number], key: Key) {
    return (
      key === "all" ||
      key === r.state ||
      (key === "load" && !r.sameLoad) ||
      ((key === "fixed" || key === "regressed" || key === "corrected" || key === "late" || key === "recovered") && r[key])
    );
  }
  const subset = (key: Key) =>
    seq.items.filter((r) => key === "all" || key === kind(r) || ((key === "changed" || key === "tied") && r[key]));
  const selected = filter as Key;
  const compared = pairs?.filter((r) => match(r, selected)) ?? [];
  const single = subset(selected);
  const title = t(
    "题号 · 发出顺位 · 命中数 / 输入数",
    "Task · Dispatch rank · Cached / input tokens",
    "題號 · 發送順位 · 命中數 / 輸入數",
    "문항 · 전송 순서 · 적중 / 입력 토큰",
    "設問 · 送信順 · ヒット数 / 入力数",
  );
  const first = t("首字", "First text", "首字", "첫 글자", "初字");
  const total = t("完成", "Completion", "完成", "완료", "完了");
  const queue = t("排队", "Queue", "排隊", "대기", "待機");
  const load = t("并发", "In flight", "並行", "동시 요청", "実行中");
  return (
    <div className={pane.group}>
      <div className={pane.box}>
        <label>
          {t("对照窗口", "Reference window", "對照視窗", "기준 구간", "比較元区間")}
          <select
            data-cache-reference=""
            value={reference}
            onChange={(e) => {
              setReference(Number(e.target.value));
              setFilter("all");
            }}
          >
            <option value="-1">
              {t("仅当前窗口", "Current window only", "僅目前視窗", "현재 구간만", "現在の区間のみ")} ·{" "}
              {report.stages[index].window}
            </option>
            {refs.map((i) => (
              <option key={i} value={i}>
                {report.stages[i].window} → {report.stages[index].window}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("筛选题目", "Filter tasks", "篩選題目", "문항 필터", "設問を絞り込む")}
          <select data-cache-focus="" value={filter} onChange={(e) => setFilter(e.target.value)}>
            {choice.map((key) => (
              <option key={key} value={key}>
                {labels[key]} ({pairs ? pairs.filter((r) => match(r, key)).length : subset(key).length})
              </option>
            ))}
          </select>
        </label>
      </div>
      {!refs.length && (
        <p>
          {t(
            "需选择同负载下较晚的完整窗口。模型标识异常或预热失败时无法配对。",
            "Select a later complete window at the same load. Identity errors or a failed warmup prevent pairing.",
            "請選同負載下較晚的完整視窗。模型識別異常或預熱失敗時無法配對。",
            "동일한 부하의 이후 완료 구간을 선택하세요. 모델 식별 오류나 예열 실패 시 비교할 수 없습니다.",
            "同じ負荷で後の完了区間を選んでください。モデル識別エラーや予熱失敗時は比較できません。",
          )}
        </p>
      )}
      {reference >= 0 && !pairs ? (
        <p role="alert">
          {t(
            "题号或输入大小不一致，已停止配对。",
            "Task IDs or input sizes differ. Pairing stopped.",
            "題號或輸入大小不一致，已停止配對。",
            "문항 또는 입력 크기 불일치로 비교를 중지했습니다.",
            "設問番号または入力サイズが一致しないため比較を停止しました。",
          )}
        </p>
      ) : (
        <>
          {pairs ? (
            <>
              <p>
                {t(
                  "仅比较两次均成功的同题。差值为当前减对照，从计划时刻起算，首字仅计实测流。并发按发出瞬间的在途数计算。不能据此推断缓存加速。",
                  "Only tasks completed in both windows count. Deltas are current minus reference, from scheduled arrival. First text requires measured streams. In-flight counts are taken at dispatch. Differences do not prove cache effects.",
                  "僅比較兩次均成功的同題。差值為目前減對照，從預定時刻起算，首字僅計實測串流。並行按發送瞬間的在途數計算。無法據此推斷快取加速。",
                  "두 번 모두 성공한 문항만 비교합니다. 차이는 예약 시점 기준 현재 값에서 기준 값을 뺀 값입니다. 첫 글자는 실측 스트림만, 동시 요청은 전송 시점에 셉니다. 캐시 효과를 입증하지 않습니다.",
                  "両方成功した同一設問のみ。差は予定時刻から測った現在値から比較元を引きます。初字は実測ストリームのみ、同時実行数は送信時点です。キャッシュの効果は断定できません。",
                )}
              </p>
              {report.artifact?.status !== "catalog-match" && (
                <p>
                  {t(
                    "未核实模型制品。",
                    "Model artifact unverified.",
                    "未核實模型成品。",
                    "모델 파일 미확인.",
                    "モデルファイル未確認。",
                  )}
                </p>
              )}
              <dl className={css.metrics}>
                {(
                  [
                    ["queue", queue],
                    ["first", first],
                    ["total", total],
                  ] as const
                ).map(([key, label]) => {
                  const value = pairedTiming(compared, key);
                  return (
                    <div key={key}>
                      <dt>
                        {label} Δ P50 · n={value.n}
                      </dt>
                      <dd>{ms(value.median)}</dd>
                    </div>
                  );
                })}
              </dl>
            </>
          ) : (
            <>
              <p>
                {t(
                  "同时发出、失败或缺计数会中断相邻比较。缺失不计为未命中。",
                  "Ties, failures and unknown counts break adjacent comparisons. Missing counts never imply a miss.",
                  "同時發送、失敗或缺計數會中斷相鄰比較。缺失不計為未命中。",
                  "동시 전송·실패·수치 누락 시 연속 비교가 중단됩니다. 누락을 미적중으로 세지 않습니다.",
                  "同時送信、失敗、数値の欠落で隣接比較を区切ります。欠落はミスに含めません。",
                )}
              </p>
              <dl className={css.metrics}>
                <div>
                  <dt>{labels.changed}</dt>
                  <dd>
                    {seq.switches} / {seq.comparisons}
                  </dd>
                </div>
                <div>
                  <dt>
                    {t(
                      "连续计数不明最长段",
                      "Longest unknown streak",
                      "連續計數不明最長段",
                      "최장 수치 불명 연속 횟수",
                      "連続不明の最長件数",
                    )}
                  </dt>
                  <dd>{seq.longestGap}</dd>
                </div>
                <div>
                  <dt>{t("未发出", "Not sent", "未發送", "미전송", "未送信")}</dt>
                  <dd>{seq.unsent}</dd>
                </div>
              </dl>
              {seq.mixed && (
                <p>
                  {t(
                    "本窗口有多种缓存状态。",
                    "This window contains mixed cache states.",
                    "此視窗有多種快取狀態。",
                    "여러 캐시 상태가 섞인 구간입니다.",
                    "この区間には複数のキャッシュ状態があります。",
                  )}
                </p>
              )}
            </>
          )}
          <p role="status" data-cache-match="">
            {labels[selected]} · {pairs ? compared.length + " / " + pairs.length : single.length + " / " + seq.items.length}{" "}
            · {t("计划", "Planned", "預定", "계획", "予定")} {report.recipe.requests}
          </p>
          <strong>{title}</strong>
          <ul className={css.reviewList} key={reference + "/" + selected} aria-label={title} tabIndex={0}>
            {pairs
              ? compared.map((r) => (
                  <li key={r.after.index}>
                    <strong>
                      #{r.after.index + 1} · {rank(r.before)} → {rank(r.after)}
                    </strong>
                    <span>
                      {reading(r.before)} → {reading(r.after)}
                      <br />
                      {load} {r.before.load ?? "—"} → {r.after.load ?? "—"}
                    </span>
                    <span>
                      {first} {ms(r.first)} · {total} {ms(r.total)}
                      <br />
                      {(["corrected", "regressed", "late", "recovered"] as const)
                        .filter((key) => r[key])
                        .map((key) => labels[key])
                        .join(" · ")}
                      {r.after.late && " · " + labels[r.after.late]}
                    </span>
                  </li>
                ))
              : single.map((r) => (
                  <li key={r.index}>
                    <strong>
                      #{r.index + 1} · {rank(r)}
                    </strong>
                    <span>{reading(r)}</span>
                    <span>
                      {load} {r.load ?? "—"}
                      {r.changed && " · " + labels.changed}
                      {r.late && " · " + labels[r.late]}
                    </span>
                  </li>
                ))}
          </ul>
        </>
      )}
    </div>
  );
}
