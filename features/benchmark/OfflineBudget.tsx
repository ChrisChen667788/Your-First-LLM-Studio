"use client";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import Link from "next/link";
import { useState } from "react";
import examples from "./offline-pairs.json";

export function OfflineBudget({ index }: { index: number }) {
  const ui = useInterfaceText();
  const [text, setText] = useState("1200");
  const limit = /^\d{1,6}$/.test(text) && Number(text) > 0 ? Number(text) : null;
  // These two historical records have a fixed answer key. The first answer
  // in each failed. An on-time error must never count as usable.
  const candidate = examples.cases[index].answers[1];
  const delta = limit === null ? null : limit - candidate.ms;
  const inTime = examples.cases.filter((item) => limit !== null && item.answers[1].ms <= limit).length;
  return (
    <div className="home-practice">
      <details>
        <summary>
          {ui("试算等待上限", "Try a deadline", "試算等待上限", "대기 한도 시뮬레이션", "待ち時間の上限を試す")}
        </summary>
        <div className="home-trial">
          <label>
            {ui("整题时限", "Total time limit", "整題時限", "전체 시간 제한", "制限時間")}
            <input
              aria-invalid={limit === null}
              inputMode="numeric"
              maxLength={6}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />{" "}
            ms
          </label>
          <button className="analysis-action" onClick={() => setText(String(candidate.ms))}>
            {ui("刚好赶上本题", "Match this answer", "剛好趕上本題", "현재 답변 시간 적용", "この回答に合わせる")}
          </button>
          <button className="analysis-action" onClick={() => setText("1200")}>
            {ui("重置", "Reset", "重設", "초기화", "リセット")}
          </button>
        </div>
        <div aria-live="polite">
          {delta === null ? (
            ui(
              "请输入正整数，最多六位。",
              "Use a positive integer up to six digits.",
              "請輸入最多六位正整數。",
              "여섯 자리 이하의 양수를 입력하세요.",
              "6 桁以内の正の整数を入力してください。",
            )
          ) : (
            <>
              <strong>
                {delta < 0
                  ? ui("本题 B 迟到", "B missed by", "本題 B 遲到", "B 시간 초과", "B の超過")
                  : ui(
                      "本题 B 余量",
                      "B finished with time left",
                      "本題 B 餘裕",
                      "B 남은 시간",
                      "B の残り時間",
                    )}{" "}
                {Math.abs(delta)} ms
              </strong>
              <p>
                {ui(
                  "两题按时答对",
                  "Correct on time, both tasks",
                  "兩題按時答對",
                  "두 문제 시간 내 정답",
                  "2 問の時間内正解",
                )}
                　A 0/2 · B {inTime}/2
              </p>
            </>
          )}
        </div>
        <p className="analysis-note">
          {ui(
            "仅回放这台 Mac 的两道示例，不调用模型。",
            "Two saved examples on this Mac. No model calls.",
            "僅回放此 Mac 的兩題範例，不呼叫模型。",
            "저장된 Mac 예시 두 개만 재생하며 모델 호출은 없습니다.",
            "Mac での保存例 2 件です。モデル呼び出しはありません。",
          )}
        </p>
      </details>
      <Link href="/benchmarks/upgrade#starter-pack" prefetch={false}>
        {ui(
          "用自己的模型试四道题",
          "Try four tasks with your models",
          "用自己的模型試四題",
          "내 모델로 네 문제 풀기",
          "自分のモデルで 4 問試す",
        )}
        <StudioIcon name="arrow" size={15} />
      </Link>
    </div>
  );
}
