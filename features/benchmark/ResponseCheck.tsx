"use client";
import { useMemo, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { compareReplies, readReply, responseExample } from "./response-comparison";
import { RESPONSE_LIMIT_BYTES, type ResponseInspection } from "./response-inspector";
import css from "./ToolReplay.module.css";
import pane from "./DeviceInsight.module.css";
import { RecheckDesk } from "./RecheckDesk";

function Reply({ value: r }: { value: ResponseInspection }) {
  const t = useInterfaceText();
  if (!r.ok)
    return (
      <strong data-ok="false" data-problem={r.problem}>
        {
          {
            invalid: t(
              "检查 JSON 格式",
              "Check JSON syntax",
              "檢查 JSON 格式",
              "JSON 구문 확인",
              "JSON 形式を確認",
            ),
            large: t(
              "响应过大，请只粘贴一次响应",
              "Too large. Paste one reply.",
              "回應過大，請只貼上一次回應",
              "너무 큽니다. 응답 하나만 붙여 넣으세요.",
              "大きすぎます。応答を 1 件だけ貼り付けてください。",
            ),
            duplicate: t(
              "字段重复，无法确认",
              "Duplicate field",
              "欄位重複，無法確認",
              "필드 중복",
              "フィールドの重複",
            ),
            unsupported: t(
              "未识别响应格式",
              "Unrecognized format",
              "無法辨識回應格式",
              "알 수 없는 형식",
              "未対応の形式",
            ),
            ambiguous: t(
              "有多个候选，请只保留一个",
              "Keep one choice only",
              "有多個候選，請只保留一個",
              "후보 하나만 남기세요",
              "候補は 1 件だけ残してください",
            ),
            mixed: t("混入其他响应", "Mixed responses", "混入其他回應", "여러 응답 혼합", "複数の応答が混在"),
            upstream: t("服务返回错误", "Service error", "服務回報錯誤", "서비스 오류", "サービスエラー"),
            incomplete: t(
              "流不完整，请检查结尾",
              "Incomplete stream. Check the end.",
              "串流不完整，請檢查結尾",
              "스트림 끝을 확인하세요",
              "ストリームの末尾を確認してください",
            ),
          }[r.problem]
        }
      </strong>
    );
  const kind = { chat: "Chat Completions", lmstudio: "LM Studio", ollama: "Ollama", sse: "SSE", ndjson: "NDJSON" }[
    r.kind
  ];
  const body = {
    thinking: t("仅有思考内容", "Reasoning only", "只有思考內容", "추론만 있음", "推論のみ"),
    text: t("有最终正文", "Reply present", "有最終正文", "본문 있음", "本文あり"),
    empty: t("正文为空", "Empty reply", "正文為空", "빈 응답", "本文なし"),
    refusal: t("明确拒答", "Explicit refusal", "明確拒答", "명시적 거부", "回答拒否"),
    tool: t("请求调用工具", "Tool requested", "要求呼叫工具", "도구 요청", "ツール要求"),
  }[r.body];
  const finish = {
    stop: t("正常结束", "Normal stop", "正常結束", "정상 종료", "正常終了"),
    length: t("达到长度上限", "Length limit", "達到長度上限", "길이 제한", "長さの上限"),
    filter: t("内容过滤", "Filtered", "內容過濾", "필터링됨", "フィルター"),
    tool: t("等待工具", "Awaiting tool", "等待工具", "도구 대기", "ツール待ち"),
    other: t("未知结束原因", "Unknown stop reason", "未知結束原因", "종료 사유 불명", "終了理由不明"),
    missing: t("缺少结束原因", "No stop reason", "缺少結束原因", "종료 사유 없음", "終了理由なし"),
  }[r.finish];
  return (
    <>
      <strong
        data-ok={
          r.delivered || (r.finish === "missing" || r.finish === "other" || r.body === "tool" ? undefined : false)
        }
        data-body={r.body}
      >
        {body} · {finish}
      </strong>
      <div>
        {kind} ·{" "}
        {r.hasThinking
          ? t("检测到思考字段内容", "Reasoning present", "偵測到思考欄位內容", "추론 내용 있음", "推論の内容あり")
          : t("未发现思考内容", "No reasoning observed", "未發現思考內容", "추론 미확인", "推論未確認")}
      </div>
      <div className={pane.flex} data-usage={r.usage}>
        {r.usage === "invalid" ? (
          t(
            "用量数据异常，无法核实",
            "Invalid token counts",
            "用量資料異常，無法核實",
            "토큰 수 오류",
            "トークン数が不正です",
          )
        ) : r.usage === "missing" ? (
          t("服务未报告用量", "No usage reported", "服務未回報用量", "사용량 미보고", "使用量の報告なし")
        ) : (
          <>
            <span>
              {t("生成", "Output", "生成", "출력", "出力")} <b>{r.outputTokens ?? "—"}</b> tokens
            </span>
            <span>
              {t("思考", "Reasoning", "思考", "추론", "推論")} <b>{r.reasoningTokens ?? "—"}</b> tokens
            </span>
          </>
        )}
      </div>
    </>
  );
}

export default function ResponseCheck() {
  const t = useInterfaceText();
  const [[a, b], setPair] = useState<readonly [string, string]>(["", ""]);
  const [pending, confirm] = useState<"reset" | "example" | null>(null);
  const [tooBig, setTooBig] = useState<number | null>(null);
  const left = useMemo(() => readReply(a), [a]);
  const right = useMemo(() => readReply(b), [b]);
  const change = compareReplies(left, right);
  const update = (values: readonly [string, string]) => {
    confirm(null);
    setTooBig(null);
    setPair(values);
  };
  const oversized = (v: string) =>
    v.length > RESPONSE_LIMIT_BYTES || new TextEncoder().encode(v).length > RESPONSE_LIMIT_BYTES;
  const load = (action: "reset" | "example") => update(action === "reset" ? ["", ""] : responseExample);
  const request = (action: "reset" | "example") => (a || b ? confirm(action) : load(action));
  const note = {
    empty: t(
      "粘贴一个响应即可检查，加入第二个即可对照。",
      "Paste one reply to check or two to compare.",
      "貼上一個回應即可檢查，加入第二個即可對照。",
      "응답 하나를 확인하거나 두 개를 비교하세요.",
      "1 件で確認、2 件で比較できます。",
    ),
    single: t(
      "再加入一个响应即可对照。",
      "Add the other reply to compare.",
      "再加入一個回應即可對照。",
      "비교할 응답을 추가하세요.",
      "もう 1 件追加すると比較できます。",
    ),
    unknown: t(
      "信息不足，无法比较交付情况。",
      "Too little information to compare delivery.",
      "資訊不足，無法比較交付情況。",
      "전달 여부를 비교할 정보가 부족합니다.",
      "情報不足のため比較できません。",
    ),
    tool: t(
      "包含工具请求，请另查工具调用。",
      "Check tool requests separately.",
      "包含工具要求，請另查工具呼叫。",
      "도구 호출은 따로 확인하세요.",
      "ツール呼び出しは別途確認してください。",
    ),
    lost: t(
      "只有 A 正常交付正文",
      "Only A delivered a complete reply",
      "只有 A 正常交付正文",
      "A만 본문 전달 완료",
      "A のみ本文を正常に返しました",
    ),
    fixed: t(
      "只有 B 正常交付正文",
      "Only B delivered a complete reply",
      "只有 B 正常交付正文",
      "B만 본문 전달 완료",
      "B のみ本文を正常に返しました",
    ),
    both: t(
      "两侧均正常交付正文",
      "Both delivered complete replies",
      "兩側均正常交付正文",
      "양쪽 모두 본문 전달 완료",
      "両方とも本文を正常に返しました",
    ),
    neither: t(
      "两侧均未正常交付正文",
      "Neither delivered a complete reply",
      "兩側均未正常交付正文",
      "양쪽 모두 본문 전달 미완료",
      "どちらも本文を正常に返していません",
    ),
  }[change];
  return (
    <div className={css.panel + " " + css.grid}>
      <p>
        {t(
          "仅在本页处理，收起即清除。请先移除密钥和隐私内容。",
          "Processed on this page only. Closing clears both inputs. Remove secrets and personal data first.",
          "僅在本頁處理，收合即清除。請先移除金鑰和個人資料。",
          "이 페이지에서만 처리하며 닫으면 지워집니다. 키와 개인 정보를 먼저 제거하세요.",
          "このページ内で処理し、閉じると消去します。キーや個人情報は先に削除してください。",
        )}
      </p>
      <RecheckDesk />
      <div className={pane.flex}>
        <button className="analysis-action" type="button" data-sample="" onClick={() => request("example")}>
          {t("查看样例", "Try an example", "查看範例", "예시 보기", "例を試す")}
        </button>
        <button
          className="analysis-action"
          type="button"
          data-swap=""
          disabled={!a && !b}
          onClick={() => update([b, a])}
        >
          {t("交换 A 和 B", "Swap A and B", "交換 A 和 B", "A와 B 바꾸기", "A と B を入れ替え")}
        </button>
        <button
          className="analysis-action"
          type="button"
          data-reset=""
          disabled={!a && !b}
          onClick={() => request("reset")}
        >
          {t("全部清空", "Clear both", "全部清除", "모두 지우기", "すべて消去")}
        </button>
      </div>
      {pending && (
        <div className={pane.flex}>
          <span role="alert">
            {t(
              "当前输入将丢失。",
              "Current inputs will be lost.",
              "目前輸入將遺失。",
              "기존 입력이 사라집니다.",
              "現在の入力が消えます。",
            )}
          </span>
          <button type="button" className="analysis-action" data-cancel="" onClick={() => confirm(null)}>
            {t("取消", "Cancel", "取消", "취소", "キャンセル")}
          </button>
          <button type="button" className="analysis-action" data-replace="" onClick={() => load(pending)}>
            {pending === "reset"
              ? t("确认清空", "Clear both", "確認清除", "삭제 확인", "消去する")
              : t("载入样例", "Load example", "載入範例", "예시 불러오기", "例を読み込む")}
          </button>
        </div>
      )}
      <div className={css.sides}>
        {([left, right] as const).map((r, i) => (
          <div key={i} className={css.side}>
            <header>
              <label htmlFor={"raw-response-" + i}>
                <b>
                  {t("原始响应", "Raw response", "原始回應", "원본 응답", "元の応答")} {i ? "B" : "A"}
                </b>
              </label>
              <span>≤ {RESPONSE_LIMIT_BYTES / 1024} KiB</span>
            </header>
            <textarea
              id={"raw-response-" + i}
              dir="auto"
              rows={5}
              placeholder="JSON · SSE · NDJSON"
              spellCheck={false}
              autoCorrect="off"
              autoComplete="off"
              autoCapitalize="none"
              value={i ? b : a}
              onPaste={(e) => {
                const text = e.clipboardData.getData("text/plain");
                const { value, selectionStart, selectionEnd } = e.currentTarget;
                if (
                  oversized(text) ||
                  oversized(value.slice(0, selectionStart) + text + value.slice(selectionEnd))
                ) {
                  e.preventDefault();
                  confirm(null);
                  setTooBig(i);
                }
              }}
              onChange={(e) => {
                if (oversized(e.target.value)) {
                  confirm(null);
                  setTooBig(i);
                  return;
                }
                update(i ? [a, e.target.value] : [e.target.value, b]);
              }}
            />
            {tooBig === i && (
              <p role="alert">
                {t(
                  "超过 128 KiB，已保留原输入。",
                  "Over 128 KiB. Previous input kept.",
                  "超過 128 KiB，已保留原輸入。",
                  "128 KiB 초과로 기존 입력을 유지합니다.",
                  "128 KiB を超えたため元の入力を保持しました。",
                )}
              </p>
            )}
            {r && <Reply value={r} />}
          </div>
        ))}
      </div>
      <div
        role="status"
        className={css.result}
        data-tone={change === "both" ? "good" : change === "neither" ? "bad" : undefined}
        data-delivery={change}
      >
        {note}{" "}
        {change === "tool" && (
          <a
            href="#tool-replay"
            className="underline"
            onClick={(e) => {
              const tools = document.getElementById("tool-replay");
              if (!(tools instanceof HTMLDetailsElement)) return;
              e.preventDefault();
              tools.open = true;
              tools.querySelector("summary")?.focus();
              tools.scrollIntoView({ block: "start", behavior: "instant" });
            }}
          >
            {t("检查工具调用", "Check tool calls", "檢查工具呼叫", "도구 호출 확인", "ツールの呼び出しを確認")}
          </a>
        )}
      </div>
      <p>
        {t(
          "只核对正文和结束信号，不判正误。用量取自服务报告，破折号表示未提供。",
          "Checks delivery, not correctness. Token counts come from the service. A dash means unreported.",
          "只核對正文和結束訊號，不判正誤。用量取自服務回報，破折號表示未提供。",
          "본문과 종료 신호만 확인합니다. 정답 여부는 평가하지 않습니다. 토큰 수는 서비스 기준이며 미보고 값은 대시입니다.",
          "本文と終了情報のみを確認します。正誤は判定しません。使用量はサービスの報告値で、未報告はダッシュです。",
        )}
      </p>
    </div>
  );
}
