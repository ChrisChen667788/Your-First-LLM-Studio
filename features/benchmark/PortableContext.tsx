"use client";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { History, HistoryRound, historyBudget } from "./portable-history";
import { savedWait, waitRange } from "./portable-context";
import css from "./SwitchReplayReview.module.css";
import pane from "./PortableReview.module.css";

const ms = (n: number) => Number(n.toFixed(2));
const span = (r: { min: number; max: number }) => ms(r.min) + "–" + ms(r.max) + " ms";

export function ContextReview({ task, selected }: { task: History["tasks"][number]; selected: HistoryRound }) {
  const t = useInterfaceText();
  const sides = ["A", "B"] as const;
  if (!sides.some((s) => selected[s].entries.some((e) => e.observation.reply.context))) return null;
  const status = {
    cycle: t("父响应形成循环", "Parent loop", "父回應形成循環", "상위 응답 순환", "親応答の循環"),
    broken: t(
      "缺少同侧完整父响应",
      "Missing a complete parent on this side",
      "缺少同側完整父回應",
      "같은 쪽의 상위 응답이 불완전함",
      "同じ側の親応答が不足",
    ),
    ambiguous: t(
      "父响应编号不唯一",
      "Ambiguous parent ID",
      "父回應編號不唯一",
      "상위 응답 ID 중복",
      "親応答 ID が重複",
    ),
    inconsistent: t(
      "前文与引用不符",
      "Transcript differs from linked history",
      "前文與引用不符",
      "대화와 참조 불일치",
      "履歴と参照が不一致",
    ),
    different: t(
      "前文首次不同的消息",
      "First different message",
      "前文首次不同的訊息",
      "처음 다른 메시지",
      "最初に異なるメッセージ",
    ),
    aligned: t(
      "已提供的前文一致",
      "Supplied histories agree",
      "已提供的前文一致",
      "제공된 대화 일치",
      "提供された履歴が一致",
    ),
  };
  const clocks = {
    received: t("收到响应起", "From receipt", "收到回應起", "수신 시점부터", "受信から"),
    request: t("发起请求起", "From request start", "發起請求起", "요청 시점부터", "要求開始から"),
    dispatch: t("开始执行起", "From dispatch", "開始執行起", "실행 시작부터", "実行開始から"),
  };
  const c = selected.context;
  const paired = !!(selected.A.answer && selected.B.answer);
  const declared = sides.some((s) => selected[s].path.linked || !!selected[s].answer?.reply.context?.history);
  const affected = task.rounds
    .filter((r) => r.context.status !== "aligned" && (r.context.status !== "different" || !!(r.A.answer && r.B.answer)))
    .map((r) => r.round);
  return (
    <div className={pane.card}>
      <strong>{t("上下文与耗时", "Context and timing", "上下文與耗時", "대화 맥락과 시간", "文脈と所要時間")}</strong>
      {declared && (paired || (c.status !== "different" && c.status !== "aligned")) && (
        <p data-context-status={c.status}>
          {status[c.status]}
          {c.status === "different" ? (
            <>
              {" "}
              · #{c.first}
              <br />
              <span data-context-cost="">
                {t(
                  "从分歧处重跑，含当前题",
                  "Requests from divergence, including this task",
                  "從分歧處重跑，含目前題目",
                  "차이 발생 지점부터 재실행, 현재 문항 포함",
                  "差分から再実行、現在の課題を含む",
                )}{" "}
                · A × {c.A} + B × {c.B}
              </span>
            </>
          ) : (
            c.status !== "aligned" && (
              <>
                {" "}
                ·{" "}
                {t(
                  "无法估算重跑轮次",
                  "Replay size unknown",
                  "無法估算重跑輪次",
                  "재실행 횟수 알 수 없음",
                  "再実行回数は不明",
                )}
              </>
            )
          )}
        </p>
      )}
      {!!affected.length && (
        <p>
          {t("受影响轮次", "Affected rounds", "受影響輪次", "영향받은 회차", "影響のある回")} · {affected.join(", ")}
        </p>
      )}
      <div className={css.rounds}>
        {sides.map((side) => {
          const slot = selected[side],
            r = slot.answer?.reply ?? slot.entries.at(-1)?.observation.reply;
          const d = r?.context;
          const range = waitRange(task, side);
          if (!r) return null;
          return (
            <div key={side} className={css.round} data-context-side={side}>
              <strong>
                {side} ·{" "}
                {slot.path.linked
                  ? t("本地引用", "Local links", "本機引用", "로컬 참조", "ローカル参照")
                  : d?.history
                    ? t("完整前文", "Full transcript", "完整前文", "전체 대화", "全履歴")
                    : t("前文未提供", "No history provided", "未提供前文", "대화 미제공", "履歴なし")}
              </strong>
              {slot.path.issue ? (
                <span>{status[slot.path.issue]}</span>
              ) : (
                (slot.path.linked || d?.history) && (
                  <span>
                    {t("前文消息数", "Prior messages", "前文訊息數", "이전 메시지 수", "先行メッセージ数")} ·{" "}
                    {slot.path.messages.length}
                  </span>
                )
              )}
              <div>
                {t(
                  "输入 / 其中缓存",
                  "Input / cached subset",
                  "輸入 / 其中快取",
                  "입력 / 캐시된 부분",
                  "入力 / うちキャッシュ",
                )}{" "}
                · {d?.input ?? "—"} / {d?.cached ?? "—"}
              </div>
              <div>
                {t(
                  "输出 / 其中推理",
                  "Output / reasoning subset",
                  "輸出 / 其中推理",
                  "출력 / 추론 부분",
                  "出力 / うち推論",
                )}{" "}
                · {d?.output ?? "—"} / {d?.reasoning ?? "—"}
              </div>
              <div>
                {d?.clock
                  ? clocks[d.clock]
                  : t("计时起点未知", "Start unknown", "計時起點未知", "시작 시점 미상", "計測開始点は不明")}{" "}
                · {d?.elapsedMs != null ? ms(d.elapsedMs) + " ms" : "—"}
                {d?.load && (
                  <>
                    {" "}
                    ·{" "}
                    {d.load === "serial"
                      ? t("串行", "Serial", "序列", "순차", "直列")
                      : t("并行", "Parallel", "並行", "병렬", "並列")}
                  </>
                )}
              </div>
              {range && (
                <span data-context-range={side}>
                  {t("同条件复测", "Matching runs", "相同條件複測", "동일 조건 재실행", "同条件で再実行")} ·{" "}
                  {range.count} · {span(range)}
                </span>
              )}
            </div>
          );
        })}
      </div>
      <p>
        {t(
          "缓存输入按 token 计，不代表复用了答案。耗时到响应结束。",
          "Cached input tokens do not imply a reused answer. Durations end at completion.",
          "快取輸入以 token 計，不表示重用了答案。耗時至回應結束。",
          "캐시된 입력 토큰은 답변 재사용과 다릅니다. 응답 완료까지 측정합니다.",
          "入力のキャッシュは回答の再利用を示しません。応答終了までの時間です。",
        )}
      </p>
    </div>
  );
}

export function SavedWait({ history, budget }: { history: History; budget: ReturnType<typeof historyBudget> }) {
  const t = useInterfaceText(),
    saved = savedWait(history, budget);
  return (
    <p data-context-saved={saved.requests}>
      {t(
        "比全部双侧重跑少发",
        "Requests avoided vs. full rerun",
        "比全部雙側重跑少送",
        "전체 재실행 대비 줄어든 요청",
        "全件再実行で省けるリクエスト数",
      )}{" "}
      · {saved.requests}
      {"wait" in saved && saved.wait && (
        <>
          <br />
          {t(
            "预计节约串行等待",
            "Estimated serial time saved",
            "預估節省序列等待時間",
            "예상 순차 대기 절감 시간",
            "直列実行の推定短縮時間",
          )}{" "}
          · {span(saved.wait)}
        </>
      )}
    </p>
  );
}
