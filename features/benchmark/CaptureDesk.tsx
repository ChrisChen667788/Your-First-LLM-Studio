"use client";
import { useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { CaptureTrace } from "./CaptureTrace";
import { ObservationRestore } from "./ObservationRestore";
import { ObservationLoad } from "./ObservationLoad";
import { PublicCapture } from "./PublicCapture";
import { replaySample } from "./capture-replay";
import { PortableWaitReport } from "./PortableWaitReport";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";
export function CaptureDesk() {
  const t = useInterfaceText(),
    [sample, set] = useState<Awaited<ReturnType<typeof replaySample>>>(),
    [pending, wait] = useState(false),
    [failed, fail] = useState(false);
  const [review, invalidate] = useState(0);
  const version = useRef(0),
    notice = useRef<HTMLDivElement>(null),
    focus = useFocusAfterAction(notice);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  async function play() {
    invalidate((v) => v + 1);
    const now = ++version.current;
    wait(true);
    fail(false);
    try {
      const result = await replaySample();
      if (version.current === now) set(result);
    } catch {
      if (version.current === now) fail(true);
    } finally {
      if (version.current === now) {
        wait(false);
        focus();
      }
    }
  }
  return (
    <section className={css.root} data-capture-desk="">
      <div className={css.title}>
        <strong>
          {t(
            "多久能拿到可用答案？",
            "How long until a usable answer?",
            "多久能拿到可用答案？",
            "쓸 수 있는 답변까지 얼마나 걸리나요?",
            "使える回答が届くまで何秒？",
          )}
        </strong>
        <button
          type="button"
          data-replay=""
          className="analysis-action"
          disabled={pending}
          onClick={() => void play()}
        >
          {t("回放示例", "Replay example", "重播範例", "예시 재생", "例を再生")}
        </button>
      </div>
      <div ref={notice} role="status" tabIndex={-1} aria-busy={pending}>
        <p>
          {t(
            "模拟计时 · 无需安装模型，不计入换模记录。",
            "Simulated timings. No model needed. Excluded from switch history.",
            "模擬計時 · 無需安裝模型，不計入換模記錄。",
            "모의 측정입니다. 모델 설치가 필요 없으며 교체 기록에 남지 않습니다.",
            "模擬計測です。モデルの導入は不要で、切り替え履歴に残りません。",
          )}
        </p>
        {failed && (
          <p role="alert">
            {t(
              "示例读取失败，请重试。",
              "Could not open the example. Try again.",
              "範例讀取失敗，請重試。",
              "예시를 다시 열어 주세요.",
              "例をもう一度開いてください。",
            )}
          </p>
        )}
        {sample && (
          <p className={css.note}>
            {t(
              "同一道题，两份答案都正确。A 先出字，中途停了 1.3 秒。把完成上限改为 1 秒，看看差别。",
              "Both answers pass. A starts first but pauses for 1.3 seconds. Try a 1-second completion limit.",
              "同一道題，兩份答案都正確。A 先出字，中途停了 1.3 秒。把完成上限改為 1 秒，看看差別。",
              "둘 다 정답입니다. A가 먼저 시작하지만 1.3초 멈춥니다. 완료 기한을 1초로 바꿔 보세요.",
              "どちらも正解です。A は先に始まり、途中で 1.3 秒止まります。完了期限を 1 秒に変えてみましょう。",
            )}
          </p>
        )}
      </div>
      {sample && (
        <div data-replay-report="" className={css.card}>
          <button
            type="button"
            data-replay-remove=""
            className="analysis-action"
            onClick={() => {
              invalidate((v) => v + 1);
              version.current++;
              wait(false);
              set(undefined);
              focus();
            }}
          >
            {t("移除示例", "Remove example", "移除範例", "예시 삭제", "例を削除")}
          </button>
          <CaptureTrace
            rows={sample.runs.map((r) => ({ label: r.side, first: r.visible, end: r.ended ?? undefined }))}
          />
          <PortableWaitReport
            {...sample}
            update={(runs) => {
              set(runs.length ? { ...sample, runs } : undefined);
              if (!runs.length) focus();
            }}
          />
        </div>
      )}
      <ObservationRestore onReview={() => invalidate((v) => v + 1)} />
      <PublicCapture review={review} />
      <ObservationLoad />
    </section>
  );
}
