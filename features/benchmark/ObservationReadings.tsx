"use client";
import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { differences, states, summarizeRows, serviceBreakdown, scenarioCondition } from "./observation-analysis";
import { publicWaitPlan } from "./capture-sample";
import type { ObservationRow } from "./observation-files";
import { waitText } from "./portable-wait-text";
import { ms } from "./PortableClientClock";
import { CaptureTrace } from "./CaptureTrace";
import css from "./PortableReview.module.css";

// Preserve sub-millisecond service counters without suggesting extra client precision.
const serviceMs = (value?: number | null) => (value == null ? "—" : Number(value.toFixed(6)) + " ms");

function language(t: ReturnType<typeof useInterfaceText>) {
  return {
    unknown: t("未知", "Unknown", "未知", "알 수 없음", "不明"),
    resident: t("已驻留", "Resident", "已駐留", "로드됨", "ロード済み"),
    absent: t("未驻留", "Not loaded", "未駐留", "로드 안 됨", "未ロード"),
    changed: t("制品更换", "Artifact changed", "製品變更", "모델 파일 변경", "モデル変更"),
    loaded: t("新载入", "Loaded during this run", "新載入", "실행 중 로드", "実行中にロード"),
    evicted: t("已卸载", "No longer loaded", "已卸載", "로드 해제됨", "ロード解除済み"),
    same: t("未变", "Unchanged", "未變", "유지", "変更なし"),
    different: t("不同", "Different", "不同", "다름", "相違"),
    ready: t("报告就绪", "Report ready", "報告就緒", "보고서 준비", "レポート完了"),
  };
}
export function ObservationReadings({ row }: { row: ObservationRow }) {
  const t = useInterfaceText(),
    c = language(t),
    w = waitText(t);
  const [manual, check] = useState(false),
    [open, view] = useState(false);
  const { timing: a, log, receipt: r } = row,
    state = states(r),
    task = publicWaitPlan().tasks[0];
  const stats = serviceBreakdown(log.stats);
  const first = a?.visible == null ? null : a.visible - a.started;
  const stamp = r
    ? t("从点击开始", "From click", "從點擊開始", "클릭 기준", "クリックから")
    : t("从附件起点开始", "From trace start", "從附件起點開始", "기록 시작 기준", "計測開始から");
  const labels = {
    missing: t("缺计时文件", "Timing file needed", "缺計時檔", "시간 파일 필요", "計測ファイルが必要"),
    clock: t("仅日志与计时", "Log and timing only", "只有記錄與計時", "응답 및 시간만", "応答と計測のみ"),
    verified: t("三份文件一致", "All three files match", "三份檔案一致", "세 파일 일치", "3 ファイルが一致"),
    ambiguous: t(
      "有重复文件，请移除多余副本",
      "Multiple matches. Remove the extra copies.",
      "有重複檔案，請移除多餘副本",
      "중복 파일을 제거하세요",
      "重複ファイルを削除してください",
    ),
    conflict: t(
      "记录冲突，检查附件与回执",
      "Conflict. Check the timing and receipt.",
      "記錄衝突，檢查附件與回執",
      "충돌 발생. 시간 파일과 기록을 확인하세요",
      "不一致です。計測と実行記録を確認してください",
    ),
  };
  const prefix = {
    unknown: c.unknown,
    invalid: c.unknown,
    none: t("未命中", "Miss", "未命中", "미적중", "未ヒット"),
    partial: t("部分命中", "Partial", "部分命中", "부분 적중", "一部ヒット"),
    full: t("全部命中", "Full", "全部命中", "전체 적중", "全てヒット"),
  };
  const fields = [
    [w.text, ms(first), "first"],
    [w.end, ms(a ? a.ended - a.started : null), "end"],
    [t("接收帧", "Received frames", "接收幀", "수신 프레임", "受信フレーム"), log.preview.frames, "frames"],
    [t("绘制机会", "Paint opportunity", "繪製機會", "화면 표시 기회", "描画機会"), ms(r?.rendered), "rendered"],
    [t("判分完成", "Graded", "評分完成", "채점 완료", "採点完了"), ms(r?.graded), "graded"],
    [c.ready, ms(r?.ready), "ready"],
  ];
  return (
    <section className={css.card} data-observed={row.state}>
      <div className={css.title}>
        <strong>
          #{row.key} · <bdi>{log.preview.result.model ?? log.preview.protocol}</bdi>
        </strong>
        <span>{labels[row.state]}</span>
        {row.clockKey != null && (
          <span data-observed-links="">
            {t("计时", "Timing", "計時", "시간", "計測")} #{row.clockKey}
            {row.receiptKey != null && (
              <>
                {" "}
                · {t("回执", "Receipt", "回執", "실행 기록", "実行記録")} #{row.receiptKey}
              </>
            )}
          </span>
        )}
      </div>
      {a && (
        <>
          <p>
            {stamp} · {t("客户端", "Client", "用戶端", "클라이언트", "クライアント")} · 1 ms
          </p>
          <dl className={css.observationPoints}>
            {fields.map(([label, value, key]) => (
              <div key={key} className={css.tile}>
                <dt>{label}</dt>
                <dd style={{ margin: 0 }} data-observed-point={key}>
                  <strong>{value}</strong>
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {r ? (
        <p className={css.note} data-observed-residence={state.before}>
          {t("运行前后", "Before → after", "執行前後", "실행 전후", "実行前後")} · {c[state.before]} →{" "}
          {c[state.after]} · {c[state.change]} · {r.engine} · {r.quant}
          {state.shared === true && (
            <strong>
              {" "}
              ·{" "}
              {t(
                "另有驻留模型，可能共享资源",
                "Other models loaded. Resources may be shared.",
                "另有駐留模型，可能共用資源",
                "다른 모델과 자원을 공유할 수 있습니다",
                "他のモデルがリソースを共有する可能性があります",
              )}
            </strong>
          )}
        </p>
      ) : (
        <p className={css.note}>
          {t(
            "题面、运行前后状态和界面时间未核验。",
            "Prompt, load states and UI timing unverified.",
            "題面、執行前後狀態與介面時間未核驗。",
            "문제, 로드 상태 및 화면 시간이 확인되지 않았습니다.",
            "設問、ロード状態、画面時刻は未確認です。",
          )}
        </p>
      )}
      <p>
        {t("前缀缓存", "Prefix cache", "前綴快取", "접두사 캐시", "接頭辞キャッシュ")} · {prefix[log.stats.prefix]}
      </p>
      {log.preview.protocol === "ollama" && (
        <details className={css.panel} data-observed-server="">
          <summary>
            {t("服务端耗时", "Service time", "伺服器耗時", "서버 시간", "サーバー処理時間")} ·{" "}
            {serviceMs(stats?.total)}
          </summary>
          <p>
            {t(
              "来自服务端纳秒计数，独立换算。剩余耗时包含多个阶段。",
              "Converted from independent server nanosecond counters. The remainder includes multiple stages.",
              "來自服務端奈秒計數，獨立換算。剩餘耗時包含多個階段。",
              "서버의 나노초 수치를 별도로 환산합니다. 나머지 시간에는 여러 단계가 포함됩니다.",
              "サーバーのナノ秒値から別途換算。残り時間には複数の段階が含まれます。",
            )}
          </p>
          <p>
            {t("加载", "Load", "載入", "로드", "ロード")} · {serviceMs(stats?.load)} ·{" "}
            {stats?.share == null
              ? "—"
              : stats.share > 0 && stats.share < 0.1
                ? "<0.1%"
                : stats.share.toFixed(1) + "%"}
            <br />
            {t("加载以外", "Excluding load", "載入以外", "로드 제외", "ロード以外")} · {serviceMs(stats?.other)}
            <br />
            {t("提示处理", "Prompt processing", "提示處理", "프롬프트 처리", "プロンプト処理")} ·{" "}
            {serviceMs(stats?.prompt)} · {t("生成", "Generation", "生成", "생성", "生成")} ·{" "}
            {serviceMs(stats?.output)}
          </p>
        </details>
      )}
      <details className={css.panel} data-observed-answer="" onToggle={(e) => view(e.currentTarget.open)}>
        <summary>
          {t(
            "查看原答与题面",
            "Review response and task",
            "檢視原答與題目",
            "답변과 문제 확인",
            "回答と設問を確認",
          )}
        </summary>
        {open && (
          <>
            <pre dir="auto" tabIndex={0} className={css.logBody}>
              {log.preview.result.text || "—"}
            </pre>
            <div className={css.sourceGrid}>
              <pre lang="zh-CN">{task.prompt}</pre>
              <pre>{task.expected}</pre>
            </div>
            {!r && (
              <label className={css.confirm}>
                <input
                  data-observed-manual=""
                  type="checkbox"
                  checked={manual}
                  onChange={(e) => check(e.target.checked)}
                />
                {t(
                  "手工确认此题，仅本地重判",
                  "Match manually for local scoring only",
                  "手動確認此題，只在本機重評",
                  "수동 확인 후 로컬 재채점만",
                  "手動で照合しローカル採点のみ",
                )}
              </label>
            )}
          </>
        )}
      </details>
      {(r || manual) && (
        <p data-observed-score={r ? "receipt" : "manual"}>
          {!r && t("手工关联 · ", "Manual · ", "手動關聯 · ", "수동 · ", "手動 · ")}
          {row.pass === null
            ? c.unknown
            : row.pass
              ? t("通过", "Pass", "通過", "통과", "合格")
              : t("未通过", "Fail", "未通過", "미통과", "不合格")}
        </p>
      )}
    </section>
  );
}

export function ObservationCompare({ rows }: { rows: ObservationRow[] }) {
  const t = useInterfaceText(),
    c = language(t);
  const [left, selectA] = useState(""),
    [right, selectB] = useState("");
  const chosenA = rows.find((r) => r.key === Number(left));
  const chosenB = rows.find((r) => r.key === Number(right));
  const a = chosenA ?? rows.find((r) => r !== chosenB);
  const b = chosenB && chosenB !== a ? chosenB : rows.find((r) => r !== a);
  const labels = {
    prompt: t("题面摘要", "Prompt digest", "題面摘要", "문제 요약값", "設問のハッシュ"),
    template: t("模板", "Template", "範本", "템플릿", "テンプレート"),
    artifact: t("模型制品", "Model artifact", "模型製品", "모델 파일", "モデルファイル"),
    quant: t("量化", "Quantization", "量化", "양자화", "量子化"),
    bytes: t("文件大小", "File size", "檔案大小", "파일 크기", "サイズ"),
    engine: "Ollama",
    session: t("服务会话", "Server session", "服務工作階段", "서버 세션", "サーバーセッション"),
    context: "num_ctx",
    maxOutput: "num_predict",
    temperature: "temperature",
    think: "think",
    json: "JSON",
    keepAlive: "keep_alive",
    afterContext: t("实际上下文", "Loaded context", "實際上下文", "로드된 문맥", "実際のコンテキスト"),
  };
  if (!a || !b) return null;
  const selectable = rows.filter((r) => r.timing);
  const compared = a.receipt && b.receipt && a !== b ? differences(a.receipt, b.receipt) : [];
  const comparable =
    a.receipt &&
    b.receipt &&
    a !== b &&
    a.pass &&
    b.pass &&
    states(a.receipt).before === states(b.receipt).before &&
    compared.every((f) => f.state === "same") &&
    scenarioCondition(a.receipt) &&
    scenarioCondition(b.receipt);
  const alias =
    a !== b &&
    a.receipt &&
    b.receipt &&
    a.receipt.artifact === b.receipt.artifact &&
    a.receipt.model !== b.receipt.model;
  return (
    <details data-observe-compare="" className={css.panel}>
      <summary>
        {t("并排核对运行条件", "Compare run conditions", "並排核對執行條件", "실행 조건 비교", "実行条件を比較")}
      </summary>
      <div className={css.sourceGrid}>
        {([a, b] as const).map((selected, i) => (
          <label key={i}>
            {i ? "B" : "A"}
            <select
              data-observe-side={i}
              value={selected.key}
              onChange={(e) => {
                const value = e.target.value;
                const other = i ? a : b;
                if (Number(value) === other.key) (i ? selectA : selectB)(String(selected.key));
                (i ? selectB : selectA)(value);
              }}
            >
              {selectable.map((row) => (
                <option value={row.key} key={row.key}>
                  #{row.key} · {row.log.preview.result.model ?? row.log.preview.protocol}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {a !== b && (
        <CaptureTrace
          rows={[a, b].map((row) => ({
            label: "#" + row.key,
            first: row.timing?.visible == null ? null : row.timing.visible - row.timing.started,
            end: row.timing ? row.timing.ended - row.timing.started : undefined,
            ready: row.receipt?.ready ?? undefined,
          }))}
        />
      )}
      {alias && (
        <p>
          {t(
            "同一制品的不同名称",
            "Aliases of one artifact",
            "同一製品的不同名稱",
            "동일 파일의 다른 이름",
            "同一ファイルの別名",
          )}
        </p>
      )}
      {a.receipt && b.receipt && (
        <p data-observe-starts="">
          {t("运行前", "Before running", "執行前", "실행 전", "実行前")} · A {c[states(a.receipt).before]} · B{" "}
          {c[states(b.receipt).before]}
        </p>
      )}
      {comparable && a.timing && b.timing ? (
        <p data-observe-delta="">
          {t("接收耗时差", "Receipt duration difference", "接收耗時差", "수신 시간 차이", "受信時間の差")} · B − A
          · {ms(b.timing.ended - a.timing.ended)}
        </p>
      ) : (
        <p className={css.note}>
          {t(
            "仅比较条件相同且均答对的记录。此处显示原始读数。",
            "A difference requires two correct answers under matching conditions. Showing original readings.",
            "僅比較條件相同且皆答對的記錄。此處顯示原始讀數。",
            "조건이 같고 모두 정답일 때만 비교합니다. 여기에는 원래 측정값을 표시합니다.",
            "同一条件で両方正解のときのみ比較します。ここでは個別の値を表示します。",
          )}
        </p>
      )}
      {compared.map(({ field, state }) => (
        <p data-observe-field={field} key={field}>
          {labels[field]} · {c[state]}{" "}
          {state === "different" && (
            <bdi>
              {String(a.receipt?.[field])} → {String(b.receipt?.[field])}
            </bdi>
          )}
        </p>
      ))}
      {summarizeRows(rows)
        .filter((g) => g.range)
        .map((g) => (
          <p key={g.keys.join("-")}>
            {g.model} · {c[g.state as "resident" | "absent"]} · {g.keys.length} ·{" "}
            {t(
              "最短 / 中位 / 最长",
              "Min / median / max",
              "最短 / 中位 / 最長",
              "최소 / 중앙 / 최대",
              "最短 / 中央 / 最長",
            )}{" "}
            · {g.range?.map((v) => ms(v)).join(" / ")}
          </p>
        ))}
    </details>
  );
}
