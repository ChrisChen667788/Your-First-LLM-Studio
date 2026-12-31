"use client";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { NativeStats } from "./portable-native-stats";
import css from "./PortableReview.module.css";

const reading = (value: number | null, unit = "") => (value === null ? "—" : String(value) + unit);

const duration = (ns: number | null) =>
  ns === null ? (
    "—"
  ) : (
    <>
      <strong>{Number((ns / 1e6).toPrecision(6))} ms</strong>
      <br />
      <small>{ns} ns</small>
    </>
  );
export function PortableNativeStats({ stats: s }: { stats: NativeStats }) {
  const t = useInterfaceText();
  const source = { lm: "LM Studio", chat: "Chat Completions", ollama: "Ollama", unknown: "—" }[s.protocol];
  const prefixes = {
    unknown: t("未报告", "Not reported", "未回報", "보고 없음", "未報告"),
    none: t("未命中", "Miss", "未命中", "미적중", "ヒットなし"),
    full: t("全部命中", "Full hit", "全部命中", "전체 적중", "全件ヒット"),
    partial: t("部分命中", "Partial hit", "部分命中", "일부 적중", "一部ヒット"),
    invalid: t("无法核实", "Unverified", "無法核實", "확인 불가", "確認不可"),
  };
  const lm = s.protocol === "lm";
  const ollama = s.protocol === "ollama";
  const load = t("模型加载", "Model load", "模型載入", "모델 로딩", "モデル読み込み");
  const thinking = t("其中用于推理", "Reasoning subset", "其中用於推理", "추론에 사용", "うち推論");
  return (
    <details className={css.panel} data-native-stats={s.protocol}>
      <summary>
        {t("服务端统计", "Server metrics", "服務端統計", "서버 통계", "サーバー統計")} · {source}
        {s.usageLine !== null && " · L" + s.usageLine}
      </summary>
      {s.invalid && (
        <p className={css.note}>
          {t(
            "记录有冲突或超出范围。已隐藏无法核实的值。",
            "Conflicting or out-of-range readings are hidden.",
            "記錄有衝突或超出範圍。已隱藏無法核實的值。",
            "충돌하거나 범위를 벗어난 값은 표시하지 않습니다.",
            "矛盾や範囲外のある値は非表示です。",
          )}
        </p>
      )}
      <dl className={css.sourceGrid}>
        <div className={css.tile}>
          <dt>{t("总输入", "Total input", "總輸入", "총 입력", "総入力")} · tokens</dt>
          <dd style={{ margin: 0 }} data-native-input="">
            <strong>{reading(s.input)}</strong>
          </dd>
        </div>
        <div className={css.tile}>
          <dt>{t("总输出", "Total output", "總輸出", "총 출력", "総出力")} · tokens</dt>
          <dd style={{ margin: 0 }}>
            <strong>{reading(s.output)}</strong> · {thinking} {reading(s.reasoning)}
          </dd>
        </div>
        {!lm && (
          <>
            <div className={css.tile}>
              <dt>
                {t("前缀缓存", "Prefix cache", "前綴快取", "접두사 캐시", "プレフィックスキャッシュ")} · tokens
              </dt>
              <dd style={{ margin: 0 }} data-native-prefix={s.prefix}>
                <strong>{reading(s.cached)}</strong> · {prefixes[s.prefix]}
              </dd>
            </div>
            <div className={css.tile}>
              <dt>
                {t("新处理输入", "Uncached input", "新處理輸入", "캐시 제외 입력", "未キャッシュ入力")} · tokens
              </dt>
              <dd style={{ margin: 0 }} data-native-fresh="">
                <strong>{s.prefix === "unknown" && s.input !== null ? "0–" + s.input : reading(s.fresh)}</strong>
              </dd>
            </div>
          </>
        )}
        {lm && (
          <>
            <div className={css.tile}>
              <dt>
                {t(
                  "首个生成 token",
                  "First generated token",
                  "首個生成 token",
                  "첫 생성 토큰",
                  "最初の生成トークン",
                )}
              </dt>
              <dd style={{ margin: 0 }} data-native-first-token="">
                <strong>{reading(s.firstTokenSeconds, " s")}</strong>
              </dd>
            </div>
            <div className={css.tile}>
              <dt>{load}</dt>
              <dd style={{ margin: 0 }}>
                <strong>{reading(s.loadSeconds, " s")}</strong>
              </dd>
            </div>
            <div className={css.tile}>
              <dt>
                {t("整体生成速度", "Overall generation rate", "整體生成速度", "전체 생성 속도", "全体の生成速度")}
              </dt>
              <dd style={{ margin: 0 }}>
                <strong>{reading(s.generationRate, " tokens/s")}</strong>
              </dd>
            </div>
          </>
        )}
        {ollama && (
          <>
            <div className={css.tile}>
              <dt>
                {t(
                  "新输入处理速度",
                  "Uncached input rate",
                  "新輸入處理速度",
                  "새 입력 처리 속도",
                  "未キャッシュ入力の処理速度",
                )}
              </dt>
              <dd style={{ margin: 0 }} data-native-rate="">
                <strong>{s.inputRate === null ? "—" : Number(s.inputRate.toPrecision(5)) + " tokens/s"}</strong>
              </dd>
            </div>
            <div className={css.tile}>
              <dt>{load}</dt>
              <dd style={{ margin: 0 }}>{duration(s.loadNs)}</dd>
            </div>
            <div className={css.tile}>
              <dt>
                {t(
                  "新输入处理耗时",
                  "Uncached input time",
                  "新輸入處理耗時",
                  "새 입력 처리 시간",
                  "未キャッシュ入力の処理時間",
                )}
              </dt>
              <dd style={{ margin: 0 }}>{duration(s.promptNs)}</dd>
            </div>
            <div className={css.tile}>
              <dt>{t("生成耗时", "Generation time", "生成耗時", "생성 시간", "生成時間")}</dt>
              <dd style={{ margin: 0 }}>{duration(s.outputNs)}</dd>
            </div>
            <div className={css.tile}>
              <dt>{t("服务总耗时", "Server total", "服務總耗時", "서버 총 시간", "サーバー合計時間")}</dt>
              <dd style={{ margin: 0 }}>{duration(s.totalNs)}</dd>
            </div>
          </>
        )}
      </dl>
      {lm && (
        <p className={css.note}>
          {t(
            "首个 token 可能用于推理。服务计时和客户端首字分别记录。",
            "The first token may be reasoning. Server timing and the first visible text use separate clocks.",
            "首個 token 可能用於推理。服務計時和用戶端首字分開記錄。",
            "첫 토큰은 추론에 쓰일 수 있습니다. 서버 시간과 사용자에게 본문이 처음 보이는 시간은 구분합니다.",
            "最初のトークンは推論に使われる場合があります。サーバー計測と最初の本文表示は別に記録します。",
          )}
        </p>
      )}
      {lm && (s.generations.length > 1 || s.generations[0]?.beforeTool) && (
        <ol>
          {s.generations.map((g) => (
            <li key={g.fromLine} data-native-generation="">
              L{g.fromLine}–L{g.throughLine} ·{" "}
              {t("正文起始行", "First visible line", "正文起始行", "첫 본문 행", "本文の開始行")}{" "}
              {g.firstVisible === null ? "—" : "L" + g.firstVisible}
              {g.beforeTool && " · " + t("转入工具", "Tool handoff", "轉入工具", "도구 호출", "ツール呼び出し")}
            </li>
          ))}
        </ol>
      )}
      {ollama && s.inputRate === null && (
        <p className={css.note}>
          {t(
            "仅在有新输入、缓存计数明确且处理耗时大于零时计算速度。",
            "Rates require uncached input, a known cache count and positive processing time.",
            "只在有新輸入、快取計數明確且處理耗時大於零時計算速度。",
            "캐시 수가 확인되고 새 입력과 처리 시간이 모두 양수일 때만 속도를 계산합니다.",
            "未キャッシュ入力があり、キャッシュ数が判明し、処理時間が正のときに速度を計算します。",
          )}
        </p>
      )}
      {s.protocol === "chat" && (
        <p className={css.note}>
          {t(
            "取最后一次用量快照。服务排队分布不能确定单题等待。",
            "Only the last usage snapshot is shown. Queue histograms cannot time one request.",
            "採用最後一次用量快照。服務排隊分布無法確定單題等待。",
            "마지막 사용량만 표시합니다. 서버의 대기 시간 분포로 개별 대기 시간을 추정하지 않습니다.",
            "最後の使用量を表示します。待機時間の分布から個別の待ち時間は求められません。",
          )}
        </p>
      )}
    </details>
  );
}
