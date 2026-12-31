"use client";
import { useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { PublicReceipt } from "./public-capture";
import { saveObservation } from "./observation-receipt";
import { saveLocal } from "./PortableQueue";
import css from "./PortableReview.module.css";

export function ObservationSave({ receipt }: { receipt: PublicReceipt }) {
  const t = useInterfaceText();
  const [state, set] = useState<{ source: PublicReceipt; raw: string }>(),
    [failed, error] = useState(false);
  const version = useRef(0);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  const raw = state?.source === receipt ? state.raw : undefined;
  async function preview() {
    const now = ++version.current;
    error(false);
    try {
      const text = await saveObservation(receipt);
      if (version.current === now) set({ source: receipt, raw: text });
    } catch {
      if (version.current === now) error(true);
    }
  }
  return (
    <details
      className={css.panel}
      data-observation-save=""
      onToggle={(e) => {
        if (e.currentTarget.open) void preview();
        else {
          version.current++;
          set(undefined);
        }
      }}
    >
      <summary>
        {t(
          "下次继续 · 预览运行回执",
          "Continue later · preview receipt",
          "下次繼續 · 預覽執行回執",
          "이어 보기 · 실행 기록 미리보기",
          "次回に備えて実行記録を確認",
        )}
      </summary>
      <p>
        {t(
          "请同时保留响应和计时文件。回执含模型、配置和本次服务会话的标记，不含正文。仅在选择下载时保存。",
          "Keep the log and timing file too. This optional download includes model, configuration and a server session marker, without answer text.",
          "請同時保留回應和計時檔。回執含模型、設定與本次服務工作階段標記，不含正文。只在選擇下載時儲存。",
          "응답과 시간 파일도 보관하세요. 직접 내려받는 기록에는 모델, 설정, 서버 세션 표시가 포함되며 답변 본문은 없습니다.",
          "応答と計測ファイルも保管してください。手動で保存する記録にはモデル、設定とサーバーセッションの識別子が含まれます。回答本文は含みません。",
        )}
      </p>
      {raw ? (
        <>
          <pre dir="ltr" className={css.logBody} tabIndex={0}>
            {raw}
          </pre>
          <button
            type="button"
            className="analysis-action"
            data-observation-download=""
            onClick={() => {
              try {
                saveLocal(raw, "observation.json");
                error(false);
              } catch {
                error(true);
              }
            }}
          >
            {t("下载回执", "Download receipt", "下載回執", "실행 기록 다운로드", "実行記録を保存")}
          </button>
        </>
      ) : (
        !failed && (
          <button className="analysis-action" type="button" onClick={() => void preview()}>
            {t("刷新预览", "Refresh preview", "重新整理預覽", "미리보기 새로 고침", "プレビューを更新")}
          </button>
        )
      )}
      {failed && (
        <p role="alert">
          {t(
            "回执不可用。请保留原文件。",
            "Receipt unavailable. Keep the original files.",
            "回執無法使用。請保留原檔。",
            "실행 기록을 만들 수 없습니다. 원본을 보관하세요.",
            "実行記録を作成できません。元のファイルを保存してください。",
          )}
        </p>
      )}
    </details>
  );
}
