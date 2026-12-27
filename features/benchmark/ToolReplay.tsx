"use client";

import React, { useState, useMemo } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { emptyInput, examples, toolExample, toolReplay, shareReplay, type ReplayInput } from "./tool-replay";
import css from "./ToolReplay.module.css";
import pane from "./DeviceInsight.module.css";

function download(json: string) {
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const link = document.createElement("a");
  link.download = "proposed-tools.json";
  link.href = url;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
export default function ToolReplay() {
  const t = useInterfaceText();
  const [input, setInput] = useState<ReplayInput>(emptyInput);
  const [example, setExample] = useState<(typeof examples)[number] | null>(null);
  const [reveal, setReveal] = useState(false);
  const [onlyIssues, setOnly] = useState(false);
  const [pending, setPending] = useState<(typeof examples)[number] | null>(null);
  const dirty = !!(input.a || input.b || input.name || input.args !== "{}" || input.count !== "1" || !input.exact);
  function update(patch: Partial<ReplayInput>) {
    setInput({ ...input, ...patch });
    setPending(null);
    setExample(null);
    setReveal(false);
  }
  function load(key: (typeof examples)[number]) {
    setInput(toolExample(key));
    setPending(null);
    setExample(key);
    setReveal(false);
    setOnly(false);
  }
  const result = useMemo(() => toolReplay(input), [input]);
  const summary = JSON.stringify(shareReplay(result), null, 2);
  const labels = {
    meeting: t("日程改期", "Rescheduled meeting", "會議改期", "일정 변경", "予定の変更"),
    none: t("不应调用", "No tool needed", "無需呼叫", "도구 불필요", "ツール不要"),
    protocol: t(
      "跨接口同一请求",
      "Same call, different APIs",
      "跨介面相同請求",
      "다른 API, 같은 호출",
      "異なる API で同じ呼び出し",
    ),
  };
  const problem = {
    invalid: t("JSON 无法读取", "Invalid JSON", "JSON 無法讀取", "잘못된 JSON", "無効な JSON"),
    large: t(
      "超出大小、层数或调用限制",
      "Input, nesting or call limit exceeded",
      "超過大小、層數或呼叫限制",
      "크기, 깊이 또는 호출 수 초과",
      "サイズ、階層、呼び出し数が上限超過",
    ),
    incomplete: t("响应未完整结束", "Incomplete reply", "回應未完整結束", "응답 미완료", "応答が未完了"),
    duplicate: t(
      "字段或调用标识重复",
      "Repeated key or call identifier",
      "欄位或呼叫識別碼重複",
      "키 또는 호출 ID 중복",
      "キーまたは呼び出し ID が重複",
    ),
    unsupported: t(
      "未识别的接口格式",
      "Unrecognized response format",
      "無法辨識的介面格式",
      "지원하지 않는 응답",
      "未対応の応答形式",
    ),
    ambiguous: t("无法确定唯一响应", "Ambiguous reply", "無法確定唯一回應", "응답 구분 불가", "応答を特定できません"),
    mixed: t("混有其他响应的数据", "Mixed reply streams", "混有其他回應資料", "다른 응답 혼합", "別の応答が混在"),
    upstream: t("服务返回错误", "Server returned an error", "服務回傳錯誤", "서버 오류", "サーバーエラー"),
    arguments: t(
      "调用名或参数无效",
      "Invalid name or arguments",
      "名稱或參數無效",
      "이름 또는 인수 오류",
      "名前または引数が無効",
    ),
    expectation: t("请检查期望值", "Check the expected call", "請檢查期望值", "예상 호출 확인", "期待値を確認"),
  };
  const diff = {
    missing: t("缺字段", "Missing", "缺欄位", "누락", "不足"),
    extra: t("多字段", "Extra", "多欄位", "추가", "余分"),
    type: t("类型不符", "Type mismatch", "類型不符", "유형 불일치", "型の不一致"),
    value: t("值不符", "Value mismatch", "值不符", "값 불일치", "値の不一致"),
    length: t("数组长度", "Array length", "陣列長度", "배열 길이", "配列長"),
  };
  const change = {
    single: t("单侧检查", "Single reply", "單側檢查", "단일 응답", "片側の確認"),
    unknown: t(
      "证据不足，无法比较",
      "Insufficient data to compare",
      "證據不足，無法比較",
      "비교할 자료 부족",
      "比較に必要な情報が不足",
    ),
    lost: t("仅 A 符合预期", "Only A matches", "僅 A 符合預期", "A만 일치", "A のみ一致"),
    fixed: t("仅 B 符合预期", "Only B matches", "僅 B 符合預期", "B만 일치", "B のみ一致"),
    both: t("两侧都符合预期", "Both match", "兩側都符合預期", "양쪽 모두 일치", "両方一致"),
    neither: t("两侧都不符合预期", "Neither matches", "兩側都不符合預期", "양쪽 모두 불일치", "両方不一致"),
  };
  const matches = t("符合", "Matches", "符合", "일치", "一致");
  const failed = t("不符", "Mismatch", "不符", "불일치", "不一致");
  const clear = t("清空", "Clear", "清空", "지우기", "消去");
  const haveInputs = !!(input.a.trim() || input.b.trim());
  return (
    <div className={`${css.grid} ${css.panel} ${pane.pane}`} data-tool-replay="">
      <p>
        {t(
          "粘贴保存的模型响应，核对它打算调用什么。只在本页检查，不会执行工具。请先去掉密钥和私密数据。关闭此面板会清空输入。",
          "Paste saved model replies to check proposed calls. Nothing runs. Remove secrets and private data first. Closing this panel clears its inputs.",
          "貼上已儲存的模型回應，核對擬呼叫的工具。只在本頁檢查，不會執行工具。請先移除金鑰和私人資料。關閉面板會清空輸入。",
          "저장한 응답에서 제안된 호출을 확인합니다. 도구는 실행되지 않습니다. 키와 개인 정보를 지우세요. 닫으면 입력이 사라집니다.",
          "保存した応答で呼び出し案を確認します。ツールは実行しません。鍵や個人情報を除いてください。閉じると入力が消えます。",
        )}
      </p>
      <div className={pane.flex}>
        {examples.map((key) => (
          <button
            className="analysis-action"
            type="button"
            data-example={key}
            aria-pressed={example === key}
            key={key}
            onClick={() => {
              if (!example && dirty) setPending(key);
              else load(key);
            }}
          >
            {labels[key]}
          </button>
        ))}
        <button
          type="button"
          className="analysis-action"
          onClick={() => {
            update(emptyInput);
            setOnly(false);
          }}
        >
          {t("重置全部", "Reset all", "全部重設", "모두 초기화", "すべてリセット")}
        </button>
      </div>
      {pending && (
        <div className={pane.flex}>
          <span>
            {t(
              "用示例替换当前输入？",
              "Replace current inputs with the example?",
              "以範例取代目前輸入？",
              "예시로 바꿀까요?",
              "例に置き換えますか？",
            )}
          </span>
          <button className="analysis-action" type="button" data-accept-example="" onClick={() => load(pending)}>
            {labels[pending]}
          </button>
          <button className="analysis-action" type="button" onClick={() => setPending(null)}>
            {t("保留输入", "Keep inputs", "保留輸入", "입력 유지", "入力を保持")}
          </button>
        </div>
      )}
      {example && (
        <span>
          {t("模拟示例", "Sample data", "模擬範例", "예시 데이터", "サンプル")} · {labels[example]}
        </span>
      )}
      <div className={css.entry}>
        <div className={pane.box}>
          <label>
            {t(
              "预期调用次数（0–32）",
              "Expected calls (0–32)",
              "預期呼叫次數（0–32）",
              "예상 호출 수 (0–32)",
              "期待する回数（0–32）",
            )}
            <input
              inputMode="numeric"
              value={input.count}
              maxLength={3}
              data-expected-count=""
              onChange={(e) => update({ count: e.target.value })}
            />
          </label>
          {input.count !== "0" && (
            <label>
              {t("工具名", "Tool name", "工具名稱", "도구 이름", "ツール名")}
              <input
                autoComplete="off"
                placeholder="calendar_lookup"
                spellCheck={false}
                value={input.name}
                onChange={(e) => update({ name: e.target.value })}
              />
            </label>
          )}
        </div>
        {input.count !== "0" && (
          <>
            <label>
              {t(
                "每次调用都应包含的参数（JSON 对象）",
                "Arguments expected in every call (JSON object)",
                "每次呼叫都應包含的參數（JSON 物件）",
                "매번 필요한 인수 (JSON 객체)",
                "各呼び出しに必要な引数（JSON オブジェクト）",
              )}
              <textarea
                rows={2}
                dir="auto"
                spellCheck={false}
                autoComplete="off"
                data-tool-args=""
                value={input.args}
                onChange={(e) => update({ args: e.target.value })}
              />
            </label>
            <label>
              <input type="checkbox" checked={input.exact} onChange={(e) => update({ exact: e.target.checked })} />
              {t("拒绝多余字段", "Reject extra fields", "拒絕多餘欄位", "추가 필드 거부", "余分な項目を拒否")}
            </label>
          </>
        )}
      </div>
      {!result.valid && dirty && (
        <p role="alert">
          {problem.expectation} ·{" "}
          {!/^(?:[0-9]|[12][0-9]|3[012])$/.test(input.count)
            ? "0 – 32"
            : t(
                "工具名限 1–128 个字母、数字或 . _ -，参数需为唯一键对象。",
                "Use 1–128 ASCII letters, digits or . _ - for the name and unique JSON keys.",
                "工具名限 1–128 個英數字或 . _ -，參數需為唯一鍵物件。",
                "이름은 영문, 숫자, . _ - 1~128자입니다. JSON 키는 고유해야 합니다.",
                "名前は半角英数字か . _ - の1〜128文字。JSON キーは重複できません。",
              )}
        </p>
      )}
      <div className={pane.flex}>
        <button
          type="button"
          data-swap=""
          disabled={!haveInputs}
          className="analysis-action"
          onClick={() => update({ a: input.b, b: input.a })}
        >
          {t("交换两侧", "Swap sides", "交換兩側", "양쪽 바꾸기", "左右を交換")}
        </button>
        <label>
          <input type="checkbox" checked={onlyIssues} onChange={(e) => setOnly(e.target.checked)} />
          {t("只看异常调用", "Only flagged calls", "只看異常呼叫", "문제 호출만 표시", "問題のある呼び出しのみ")}
        </label>
        <label>
          <input
            type="checkbox"
            data-tool-reveal=""
            disabled={!haveInputs}
            checked={reveal}
            onChange={(e) => setReveal(e.target.checked)}
          />
          {t(
            "显示解析后的参数",
            "Show parsed arguments",
            "顯示剖析後的參數",
            "분석한 인수 표시",
            "解析した引数を表示",
          )}
        </label>
      </div>
      <p>Chat Completions · SSE · Ollama JSON / NDJSON · ≤ 128 KiB</p>
      <div className={css.sides}>
        {(["a", "b"] as const).map((side) => {
          const rec = result[side],
            check = rec?.check,
            trace = rec?.trace;
          const calls = check?.eligible ? check.calls.filter((c) => !onlyIssues || !c.passed || c.duplicate) : [];
          return (
            <section key={side} className={css.side} data-trace={side}>
              <header>
                <strong>{side.toUpperCase()}</strong>
                <button
                  className="analysis-action"
                  type="button"
                  disabled={!input[side]}
                  onClick={() => update({ [side]: "" })}
                >
                  {clear} {side.toUpperCase()}
                </button>
              </header>
              <label>
                {t("原始响应", "Raw reply", "原始回應", "원본 응답", "元の応答")} {side.toUpperCase()}
                <textarea
                  value={input[side]}
                  autoComplete="off"
                  rows={4}
                  dir="auto"
                  spellCheck={false}
                  onChange={(e) => update({ [side]: e.target.value })}
                />
              </label>
              {trace?.ok && (
                <p>
                  {{ chat: "Chat Completions", ollama: "Ollama", sse: "SSE", ndjson: "Ollama NDJSON" }[trace.kind]} ·{" "}
                  {t("调用", "Calls", "呼叫", "호출", "呼び出し")} {trace.calls.length} ·{" "}
                  {t("正文", "Text", "正文", "본문", "本文")}{" "}
                  {trace.text ? t("有", "Present", "有", "있음", "あり") : t("无", "None", "無", "없음", "なし")}
                </p>
              )}
              {check &&
                (!check.eligible ? (
                  <p role="alert">{problem[check.problem]}</p>
                ) : (
                  <>
                    <strong data-ok={check.passed}>
                      {check.passed ? matches : failed}
                      {!check.countMatch
                        ? " · " +
                          t("调用次数不符", "Wrong call count", "呼叫次數不符", "호출 수 불일치", "回数不一致")
                        : ""}
                    </strong>
                    {calls.length > 0 ? (
                      <ul>
                        {calls.map((c) => (
                          <li key={c.index}>
                            #{c.index + 1} · {c.passed ? matches : failed}
                            {!c.nameMatch && input.count !== "0"
                              ? " · " + t("名称不符", "Wrong name", "名稱不符", "이름 불일치", "名前の不一致")
                              : ""}
                            {c.duplicate ? " · " + t("重复调用", "Duplicate", "重複呼叫", "중복 호출", "重複") : ""}
                            {(Object.keys(diff) as (keyof typeof diff)[]).map(
                              (k) =>
                                c.diff[k] > 0 && (
                                  <span key={k}>
                                    {" "}
                                    · {diff[k]} {c.diff[k]}
                                  </span>
                                ),
                            )}
                            {reveal && trace?.ok && (
                              <pre dir="auto">{JSON.stringify(trace.calls[c.index], null, 2)}</pre>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : onlyIssues && check.calls.length > 0 ? (
                      <p>
                        {t("没有标记的调用", "No flagged calls", "沒有標記的呼叫", "표시된 호출 없음", "該当なし")}
                      </p>
                    ) : null}
                  </>
                ))}
            </section>
          );
        })}
      </div>
      {result.valid && haveInputs && (
        <>
          <p
            role="status"
            className={css.result}
            data-tool-change={result.change}
            data-tone={
              result.change === "fixed" || result.change === "both"
                ? "good"
                : result.change === "lost" || result.change === "neither"
                  ? "bad"
                  : undefined
            }
          >
            {change[result.change]} ·{" "}
            {t(
              "只核对调用请求，未验证执行结果",
              "Proposals only. Execution not verified.",
              "僅核對呼叫請求，未驗證執行結果",
              "호출 요청만 확인하며 실행은 검증하지 않습니다",
              "呼び出し案のみ。実行結果は未確認",
            )}
          </p>
          <details className={css.entry} data-tool-share="">
            <summary>
              {t(
                "查看仅含计数的摘要",
                "Preview counts only",
                "查看僅含計數的摘要",
                "집계만 미리 보기",
                "集計だけを確認",
              )}
            </summary>
            <pre>{summary}</pre>
            <button className="analysis-action" type="button" onClick={() => download(summary)}>
              {t("下载摘要", "Download summary", "下載摘要", "요약 다운로드", "集計を保存")}
            </button>
          </details>
        </>
      )}
    </div>
  );
}
