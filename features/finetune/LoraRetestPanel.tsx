"use client";

import { LoraPairCheck } from "./LoraPairCheck";
import { LoraSignals } from "./LoraSignals";
import { trainingText } from "@/features/finetune/localized-copy";
import { useEffect, useRef, useState } from "react";
import type { AgentFineTuneJob } from "@/lib/agent/types";
import { useLocale } from "@/components/layout/LocaleProvider";
import { retestFailure, retestMessage } from "./lora-retest-copy";
import { readLoraJson, inspectLoraRetest, loraCases, type LoraRetest } from "./lora-retest";

const button =
  "rounded-lg border border-cyan-300/30 bg-cyan-300/10 px-3 py-2 text-cyan-100 hover:bg-cyan-300/20 disabled:opacity-50";
const field = "block w-full min-w-0 rounded-lg border border-white/20 bg-slate-950 p-2 text-sm";
const ms = (n: number | null) => (n === null ? "—" : n.toFixed(1) + " ms");
const mib = (n: number | null) => (n === null ? "—" : (n / 1048576).toFixed(1) + " MiB");

function save(report: LoraRetest) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report.data, null, 2)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.download = "lora-" + report.data.adapterSha256.slice(0, 10) + ".json";
  anchor.href = url;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function LoraRetestResult({
  report,
  imported,
  locale,
}: {
  report: LoraRetest;
  imported: boolean;
  locale: string;
}) {
  const { data, planned, sources, verified, expected, restored, gaps, roundTrip, rollback } = report;
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      planned.findIndex(
        (r, i) =>
          !r.complete ||
          !r.verified ||
          !r.independent ||
          (roundTrip && (!rollback[i].stable || !rollback[i].sameValue)) ||
          r.baseline?.strict !== r.candidate?.strict,
      ),
    ),
  );
  const answerPicker = useRef<HTMLSelectElement>(null);
  const current = planned[index] ?? planned[0];
  const check = rollback[index] ?? rollback[0];
  const t = trainingText(locale);
  const labels = {
    unverified: t("证据不足，暂不建议更换", "More evidence needed before switching", "證據不足，暫不建議更換", "근거가 부족합니다. 변경을 보류하세요", "判断材料が不足しています。変更は保留してください"),
    regression: t("部分回答变差，请核对原答", "Some answers regressed. Review the originals.", "部分回答變差，請核對原答", "일부 답변이 나빠졌습니다. 원래 답변을 확인하세요", "一部の回答が悪化しました。元の回答を確認してください"),
    observed: t("本组有改善，建议增加独立样本后再决定", "Gains observed. Check more independent samples before switching.", "本組有改善，建議增加獨立樣本後再決定", "개선이 관찰됩니다. 별도 샘플로 확인한 후 결정하세요", "改善が見られます。別のサンプルでも確認してから判断してください"),
    "no-gain": t("未观察到任务质量提升", "No observed gain in task quality", "未觀察到任務品質提升", "작업 품질 향상이 관찰되지 않습니다", "タスク品質の向上は見られません"),
  };
  const sides = {
    baseline: t("基座", "Base", "基座", "기본", "ベース"),
    candidate: t("挂载后", "With LoRA", "掛載後", "적용 후", "適用後"),
    rollback: t("卸载后", "After unload", "卸載後", "해제 후", "解除後"),
  };
  const unknown = t("未核实", "Unverified", "未核實", "미확인", "未確認");
  const finish = {
    stop: t("已完成", "Complete", "已完成", "완료", "完了"),
    length: t("达到长度上限", "Length limit reached", "達到長度上限", "길이 한도 도달", "長さの上限に到達"),
    error: t("生成失败", "Generation failed", "產生失敗", "생성 실패", "生成に失敗"),
  };
  const identity = {
    baseRevision: t("基座版本", "Base revision", "基座版本", "기본 모델 버전", "ベースのバージョン"),
    baseSha256: t("基座权重", "Base weights", "基座權重", "기본 모델 가중치", "ベースの重み"),
    checkpointSha256: t("检查点", "Checkpoint", "檢查點", "체크포인트", "チェックポイント"),
    adapterSha256: t("适配器", "Adapter", "轉接器", "어댑터", "アダプター"),
    templateSha256: t("对话模板", "Chat template", "對話範本", "대화 템플릿", "チャットテンプレート"),
  };
  const tokens = t("词元", "tokens", "詞元", "토큰", "トークン");
  const columns: Array<keyof typeof sides> = roundTrip
    ? ["baseline", "candidate", "rollback"]
    : ["baseline", "candidate"];
  return (
    <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="text-lg font-semibold text-white">{labels[report.verdict]}</h4>
          {data.model && (
            <p className="mt-1 break-all text-slate-300">
              {data.model} · {data.checkpoint}
            </p>
          )}
          <p className="mt-1 text-cyan-100">
            {verified}/{expected} {t("对已核实", "pairs verified", "對已核實", "쌍 확인 완료", "組を確認済み")} · {sources}{" "}
            {t("个去重且未发现重合的来源", "distinct sources without detected overlap", "個去重且未發現重合的來源", "개의 독립 출처", "件の独立した出典")}
          </p>
          <p className="mt-1 text-sm text-slate-300">
            {t("按来源看整题通过情况", "Strict outcomes by source", "按來源看整題通過情況", "출처별 과제 통과 여부", "出典別のタスク合否")} · {t("只改善", "Improved", "只改善", "개선만", "改善のみ")}{" "}
            {report.bySource.improved} · {t("只退步", "Regressed", "只退步", "하락만", "悪化のみ")} {report.bySource.regressed} ·{" "}
            {t("有好有坏", "Mixed", "有好有壞", "혼재", "両方")} {report.bySource.mixed}
          </p>
          {verified > 0 && verified === report.unchanged && (
            <p className="mt-1 text-sm">
              {t("已核实的原答逐字相同。可换一批独立任务再试。", "All verified pairs were identical. Try another independent set.", "已核實的原答逐字相同。可換一批獨立任務再試。", "확인한 답변이 완전히 일치합니다. 다른 과제로 다시 테스트하세요.", "確認した回答は完全に一致しました。別のタスクでもお試しください。")}
            </p>
          )}
          <p className="mt-1 text-xs text-slate-400">
            {imported
              ? t("本地复算导入记录，未核实设备或文件来源", "Recomputed locally. Device and file origin not verified.", "本機復算匯入記錄，未核實設備或檔案來源", "가져온 기록을 로컬에서 다시 계산함. 기기 및 파일 출처 미확인", "読み込んだ記録をローカルで再計算。端末とファイルの出所は未確認")
              : t("本机隔离进程实测", "Local isolated process", "本機隔離程序實測", "이 기기의 격리 프로세스에서 측정", "この端末の隔離プロセスで計測")}{" "}
            · {t("换种子不增加独立题量", "Seeds do not add independent tasks", "換種子不增加獨立題量", "시드를 바꿔도 독립 과제 수는 늘지 않습니다", "シードを変えても独立タスク数は増えません")}
          </p>
        </div>
        <button type="button" className={button} onClick={() => save(report)}>
          {t("导出含题目和原答的 JSON", "Export JSON with prompts and answers", "匯出含題目和原答的 JSON", "문제와 답변이 포함된 JSON 내보내기", "問題と回答を含む JSON を出力")}
        </button>
      </div>
      {!!gaps.length && (
        <ul role="status" className="list-inside list-disc text-amber-200">
          {gaps.map((gap) => (
            <li key={gap}>{retestMessage(gap, locale)}</li>
          ))}
        </ul>
      )}
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("LoRA 复测结果", "LoRA replay results", "LoRA 複測結果", "LoRA 재테스트 결과", "LoRA 再テスト結果")}>
        <table className="w-full whitespace-nowrap text-right tabular-nums">
          <thead>
            <tr>
              {[
                t("配置", "Configuration", "設定", "설정", "設定"),
                t("JSON 可解析", "Valid JSON", "JSON 可解析", "유효한 JSON", "有効な JSON"),
                t("类型正确", "Types", "類型正確", "자료형 일치", "型の一致"),
                t("业务值正确", "Correct values", "業務值正確", "정확한 값", "正しい値"),
                t("业务值未知", "Unknown values", "業務值未知", "미확인 값", "不明な値"),
                t("整题通过", "Strict pass", "整題通過", "전체 통과", "完全合格"),
                t("推理中位", "Median", "推論中位數", "중앙값", "中央値"),
                t("MLX 峰值", "MLX peak", "MLX 峰值", "MLX 최댓값", "MLX ピーク"),
              ].map((name) => (
                <th key={name} className="p-2 font-normal text-slate-400 first:text-left">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(["baseline", "candidate"] as const).map((side) => {
              const n = report[side];
              return (
                <tr key={side} className="border-t border-white/10">
                  <th scope="row" className="p-2 text-left">
                    {sides[side]}
                  </th>
                  {[n.parse, n.types, n.value, n.unknownValue, n.strict].map((v, i) => (
                    <td className="p-2" key={i}>
                      {v}/{expected}
                    </td>
                  ))}
                  <td className="p-2">{ms(n.medianMs)}</td>
                  <td className="p-2">{mib(n.peakBytes)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <section className="rounded-lg bg-white/5 p-3 text-xs leading-6">
        <p>
          {t("格式恢复 / 退步", "Format gains / losses", "格式恢復 / 退步", "형식 개선 / 하락", "形式の改善 / 悪化")} {report.formatGains} / {report.formatLosses} ·{" "}
          {t("业务值改正 / 退步", "Value gains / losses", "業務值改正 / 退步", "값 개선 / 하락", "値の改善 / 悪化")} {report.gains} / {report.losses} ·{" "}
          {t("中位用时变化", "Median change", "中位用時變化", "소요 시간 중앙값 변화", "所要時間の中央値の変化")}{" "}
          {report.delayMs == null ? unknown : (report.delayMs > 0 ? "+" : "") + ms(report.delayMs)}
        </p>
        {roundTrip ? (
          <>
            <p>
              {t("训练种子", "Training seed", "訓練種子", "학습 시드", "学習シード")} {data.restoration?.trainSeed ?? unknown} ·{" "}
              {t("基座张量摘要", "Base tensor fingerprints", "基座張量摘要", "기본 텐서 요약값", "ベーステンソルの要約値")}{" "}
              {data.restoration && data.restoration.before === data.restoration.after
                ? t("一致", "match", "一致", "일치", "一致")
                : unknown}
            </p>
            {report.coverage.map((row) => (
              <p key={row.seed}>
                {t("生成种子", "Seed", "生成種子", "생성 시드", "生成シード")} {row.seed} · {t("已核实", "Verified", "已核實", "확인 완료", "確認済み")} {row.pairs}/{data.cases.length} ·{" "}
                {t("来源", "Sources", "來源", "출처", "出典")} {row.sources} ·{" "}
                {t("卸载后分项判分一致", "Matching field grades after unload", "卸載後分項判分一致", "해제 후 항목별 채점 일치", "解除後の項目別採点が一致")} {row.stable}/{data.cases.length} ·{" "}
                {t("原答逐字相同", "Identical text", "原答逐字相同", "답변 완전 일치", "回答が完全一致")} {row.exact}/{data.cases.length}
              </p>
            ))}
            <p>
              {report.decodeVerified
                ? t("三组回答的输入摘要、温度、输出预算与实际词元数已核对。", "Checked input fingerprints, temperature, output budgets and token counts for all three arms.", "三組回答的輸入摘要、溫度、輸出預算與實際詞元數已核對。", "세 그룹의 입력 요약값, 온도, 출력 한도, 실제 토큰 수를 확인했습니다.", "3 群の入力要約値、温度、出力上限、実際のトークン数を確認しました。")
                : report.detailed
                  ? t("逐次解码记录不一致。", "Per-call decoding records differ.", "逐次解碼記錄不一致。", "생성별 기록이 일치하지 않습니다.", "生成ごとの記録に差があります。")
                  : t("此版记录缺少逐次解码明细，只能核对题级输入摘要。", "This earlier file records task-level fingerprints only. Per-call decoding is unavailable.", "此版記錄缺少逐次解碼明細，只能核對題級輸入摘要。", "생성별 세부 기록이 없어 과제별 입력 요약값만 확인할 수 있습니다.", "生成ごとの詳細がないため、タスクごとの入力要約値のみ確認できます。")}
            </p>
          </>
        ) : (
          <p>
            {t("旧档仅检查固定题和残留层，未核对整组卸载复测及基座张量。", "Legacy file. Only the sentinel and remaining layers were checked.", "舊檔僅檢查固定題和殘留層，未核對整組卸載複測及基座張量。", "이전 형식은 고정 문항과 남은 레이어만 확인합니다. 해제 후 전체 재테스트와 기본 텐서는 확인하지 않았습니다.", "旧形式では固定問題と残存層のみ確認し、解除後の全件再テストやベーステンソルは未確認です。")}
          </p>
        )}
      </section>
      <p className="text-xs leading-5 text-slate-400">
        {t("分母含全部计划配对，耗时只计已核实配对。代码块、解析失败和类型错误不算已知业务值。各配置均预热，单轮无法证明加速。峰值仅统计 MLX。", "Counts use planned pairs. Timings use verified pairs. Fenced JSON, parse errors and wrong types leave values unknown. Each configuration was warmed up. One run cannot prove a speedup. Peaks cover MLX only.", "分母含全部計劃配對，耗時只計已核實配對。代碼塊、解析失敗和類型錯誤不算已知業務值。各設定均暖機，單輪無法證明加速。峰值僅統計 MLX。", "분모는 계획한 모든 쌍이며 시간은 확인된 쌍만 집계합니다. 코드 블록, 파싱 실패, 자료형 오류는 미확인 값입니다. 모든 설정을 예열했습니다. 한 번의 측정으로 속도 향상을 입증할 수 없습니다. 최댓값은 MLX만 집계합니다.", "分母には予定した全組を含め、時間は確認済みの組のみを集計します。コードブロック、解析失敗、型エラーは値の不明扱いです。各設定は事前に実行済みです。1 回の計測では高速化を証明できません。ピークは MLX のみです。")}
      </p>
      <div className="grid gap-2 md:grid-cols-2">
        <div className="rounded-xl bg-white/5 p-3">
          <p>
            {t("加载基座", "Load base", "載入基座", "기본 모델 로드", "ベースの読み込み")} {ms(data.cost.loadMs)} · {t("挂载", "Mount", "掛載", "적용", "適用")} {ms(data.cost.mountMs)}
          </p>
          <p className="mt-1 text-slate-400">
            {t("训练", "Training", "訓練", "학습", "学習")} {data.audit.train} · {t("验证", "Validation", "驗證", "검증", "検証")} {data.audit.validation} ·{" "}
            {t("重合题号", "Overlapping tasks", "重合題號", "중복 문항 ID", "重複タスク ID")} <bdi>{data.audit.overlap.join(", ") || "—"}</bdi>
          </p>
        </div>
        <div className="rounded-xl bg-white/5 p-3">
          <p className={restored ? "text-emerald-200" : "text-amber-200"}>
            {t("卸载", "Unload", "卸載", "해제", "解除")} · {restored ? t("检查通过", "Checks passed", "檢查通過", "통과", "確認済み") : unknown} ·{" "}
            {ms(data.cost.unloadMs)} · {t("剩余 LoRA 张量", "Remaining tensors", "剩餘 LoRA 張量", "남은 LoRA 텐서", "残存 LoRA テンソル")} {data.sentinel.remaining}
          </p>
          <p className="mt-1 break-words text-slate-400">
            {t("固定检查题", "Sentinel", "固定檢查題", "고정 테스트 문항", "固定テスト問題")} “{data.sentinel.before.text}” → “{data.sentinel.after.text}”
          </p>
        </div>
      </div>
      <LoraPairCheck report={report} locale={locale} />
      <LoraSignals report={report} locale={locale} jump={(i)=>{
        setIndex(i);
        requestAnimationFrame(()=>answerPicker.current?.focus());
      }} />
      <label className="block">
        {t("逐题核对原答和参考值", "Review answers and references", "逐題核對原答和參考值", "과제별 답변과 정답 비교", "タスク別に回答と正解を確認")}
        <select ref={answerPicker} className={field + " mt-2"} value={index} onChange={(e) => setIndex(Number(e.target.value))}>
          {planned.map((p, i) => (
            <option key={i} value={i}>
              {p.task.id} · {t("种子", "Seed", "種子", "시드", "シード")} {p.seed} ·{" "}
              {!p.independent
                ? t("来源重合", "Overlap", "來源重合", "출처 중복", "出典の重複")
                : !p.complete
                  ? t("缺答或未完成", "Incomplete", "缺答或未完成", "누락 또는 미완료", "未回答または未完了")
                  : !p.verified
                    ? unknown
                    : roundTrip && (!rollback[i].stable || !rollback[i].sameValue)
                      ? t("卸载待查", "Check rollback", "卸載待查", "해제 확인 대기", "解除の確認待ち")
                      : p.candidate?.strict
                        ? t("候选通过", "Candidate passed", "候選通過", "후보 통과", "候補が合格")
                        : t("候选未通过", "Candidate failed", "候選未通過", "후보 실패", "候補が不合格")}
            </option>
          ))}
        </select>
      </label>
      <p dir="auto" className="whitespace-pre-wrap break-all">
        {current.task.instruction}
        {"\n"}
        {current.task.material}
      </p>
      <p className="break-all text-cyan-100">
        {t("参考值", "Reference", "參考值", "정답", "正解")} {JSON.stringify(current.task.expected)} · {t("来源", "Source", "來源", "출처", "出典")}{" "}
        <bdi>{current.task.source}</bdi>
        {current.task.originalSourceGroupId && (
          <>
            {" "}
            · {t("原作", "Original", "原作", "원작", "原典")} <bdi>{current.task.originalSourceGroupId}</bdi>
          </>
        )}
      </p>
      <div className={roundTrip ? "grid gap-2 lg:grid-cols-3" : "grid gap-2 md:grid-cols-2"}>
        {columns.map((side) => {
          const score = side === "rollback" ? check.score : current[side];
          const raw = current.raw?.[side],
            detail = raw?.decode;
          const failure = score?.failure;
          return (
            <div key={side} className="min-w-0 rounded-xl bg-black/30 p-3">
              <p>
                {sides[side]} · {t("生效种子", "Effective seed", "生效種子", "실제 시드", "実効シード")} {raw?.effectiveSeed ?? unknown} ·{" "}
                {ms(raw?.ms ?? null)} · {raw ? finish[raw.finish] : "—"}
              </p>
              <p className="my-2 break-words text-slate-400">
                {!score
                  ? t("缺答或生成未完成", "Missing or incomplete", "缺答或生成未完成", "누락 또는 생성 미완료", "未回答または生成未完了")
                  : failure
                    ? retestFailure(t, failure)
                    : score.strict
                        ? t("格式和值均正确", "Values and format passed", "格式和值均正確", "형식 및 값 통과", "値と形式が一致")
                        : t("请检查数值", "Check the values", "請檢查數值", "값을 확인하세요", "値を確認してください")}
              </p>
              {detail && (
                <p className="text-xs">
                  {t("输入 / 输出", "Input / output", "輸入 / 輸出", "입력 / 출력", "入力 / 出力")} {detail.promptTokens} / {detail.outputTokens} {tokens} · {t("温度", "Temperature", "溫度", "온도", "温度")}{" "}
                  {detail.temperature} · {t("上限", "Limit", "上限", "한도", "上限")} {detail.limit} · {detail.inputSha256.slice(0, 12)}
                </p>
              )}
              <pre dir="auto" role="region" aria-label={sides[side]} tabIndex={0} className="max-h-48 overflow-y-auto whitespace-pre-wrap break-all">
                {raw?.text || "—"}
              </pre>
            </div>
          );
        })}
      </div>
      <details className="break-all text-xs leading-6 text-slate-300">
        <summary className="cursor-pointer text-sm text-cyan-200">
          {data.bits ?? unknown} {t("位", "bit", "位元", "비트", "ビット")} · LoRA {data.adapterSha256.slice(0, 12)} ·{" "}
          {t("核对配置与材料", "Inspect configuration and sources", "核對設定與材料", "설정과 데이터 확인", "設定とデータを確認")}
        </summary>
        <p>
          MLX-LM {data.mlxLm} · {t("标准模式", "Standard", "標準模式", "표준", "標準")} · {t("温度", "Temperature", "溫度", "온도", "温度")} {data.temperature} ·{" "}
          {t("输出预算", "Output limit", "輸出預算", "출력 한도", "出力上限")} {data.limit} {tokens} · {data.mounted} {t("个张量", "tensors", "個張量", "개 텐서", "個のテンソル")} ·{" "}
          {report.evaluator}
        </p>
        <p>
          {t("仅按文本包含和来源标记核对现有训练与验证材料，无法排除近似材料或更早的预训练。", "Checks use text containment and source IDs in available training and validation materials. Near-duplicates and prior pretraining remain unknown.", "僅按文本包含和來源標記核對現有訓練與驗證材料，無法排除近似材料或更早的預訓練。", "기존 학습 및 검증 데이터는 문자열 포함 여부와 출처만 확인합니다. 유사 데이터나 이전 사전 학습 포함 여부는 배제할 수 없습니다.", "既存の学習・検証データとの照合は文字列の一致と出典のみです。類似データや以前の事前学習への含有は否定できません。")}
        </p>
        <p>
          {t("检查题", "Sentinel", "檢查題", "확인 문항", "確認問題")} <bdi>{data.sentinel.prompt}</bdi>
        </p>
        {(["baseRevision", "baseSha256", "checkpointSha256", "adapterSha256", "templateSha256"] as const).map(
          (k) => (
            <p key={k}>
              {identity[k]}{k !== "baseRevision" && " SHA-256"} · <bdi>{data[k]}</bdi>
            </p>
          ),
        )}
        {data.runAt && (
          <p>
            {data.runAt} · {t("运行程序", "Runner", "執行程式", "실행 프로그램", "実行プログラム")} SHA-256 · {data.runnerSha256}
          </p>
        )}
        {data.promptSetSha256 && <p>{t("测试题", "Prompts", "測試題", "테스트 문항", "テスト問題")} SHA-256 · {data.promptSetSha256}</p>}
        {data.restoration && (
          <>
            <p>
              {t("输入摘要", "Input digest", "輸入摘要", "입력 요약값", "入力要約値")} · {data.restoration.inputs[current.task.id]}
            </p>
            <p>
              {t("挂载前", "Before mount", "掛載前", "적용 전", "適用前")} · {data.restoration.before}
            </p>
            <p>
              {t("卸载后", "After unload", "卸載後", "해제 후", "解除後")} · {data.restoration.after}
            </p>
          </>
        )}
        <p>{t("训练数据", "Training data", "訓練資料", "학습 데이터", "学習データ")} SHA-256 · {data.audit.dataSha256}</p>
      </details>
    </div>
  );
}

export function LoraRetestPanel({ jobs }: { jobs: AgentFineTuneJob[] }) {
  const { locale } = useLocale();
  const t = trainingText(locale);
  const [selection, setSelection] = useState("");
  const [custom, setCustom] = useState("");
  const [result, setResult] = useState<{ report: LoraRetest; imported: boolean }>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState<"run" | "read" | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const choices = jobs
    .filter((j) => j.status === "completed")
    .flatMap((job) => {
      const steps = [
        ...new Set(
          [job.bestCheckpoint?.step, ...(job.checkpointEvents ?? []).map((e) => e.step)].filter(
            (s): s is number => !!s,
          ),
        ),
      ];
      return [...steps, undefined].map((step) => ({
        id: job.id,
        step,
        key: job.id + "-" + (step ?? "output"),
        label:
          job.adapterName +
          " · " +
          (step
            ? t("第 " + step + " 步", "Step " + step, "第 " + step + " 步", step + "스텝", "ステップ " + step) +
              (step === job.bestCheckpoint?.step ? t("（已选最佳）", " (selected best)", "（已選最佳）", "(최적 선택)", "（最良として選択）") : "")
            : t("作业输出", "Job output", "作業輸出", "작업 출력", "ジョブ出力")) +
          " · " +
          (job.baseModelRef?.split("/").filter(Boolean).at(-1)?.slice(0, 20) || t("原基座", "Base", "原基座", "원래 기본 모델", "元のベース")),
      }));
    });
  const selected = choices.find((c) => c.key === selection);
  async function run() {
    if (!selected || pending) return;
    const controller = new AbortController();
    active.current = controller;
    setError("");
    setPending("run");
    setResult(undefined);
    try {
      const cases = custom.trim() ? loraCases.max(20).parse(readLoraJson(custom)) : undefined;
      const response = await fetch("/api/finetune", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({ action: "retest-lora", id: selected.id, step: selected.step, cases }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "复测未完成。");
      setResult({ report: inspectLoraRetest(payload.receipt), imported: false });
    } catch (e) {
      setError(
        controller.signal.aborted
          ? "已请求停止，未取得完整的卸载记录。"
          : e instanceof Error && e.name === "Error"
            ? e.message
            : "请检查题目 JSON 与本机服务。",
      );
    } finally {
      active.current = null;
      setPending(null);
    }
  }
  async function load(file: File) {
    setError("");
    setResult(undefined);
    setPending("read");
    try {
      if (file.size > 4 * 1024 * 1024) throw new Error("单个文件不能超过 4 MiB。");
      setResult({ report: inspectLoraRetest(readLoraJson(await file.text())), imported: true });
    } catch (e) {
      setError(e instanceof Error && e.name === "Error" ? e.message : "无法读取复测 JSON。");
    } finally {
      setPending(null);
    }
  }
  return (
    <section
      id="lora-retest"
      aria-label={t("LoRA 独立复测", "Independent LoRA replay", "LoRA 獨立複測", "LoRA 독립 재테스트", "LoRA 独立再テスト")}
      className="my-4 scroll-mt-28 rounded-2xl border border-cyan-300/20 bg-slate-950/70 p-4 text-sm text-slate-100"
    >
      <h3 className="text-lg font-semibold">{t("LoRA 复测", "LoRA replay", "LoRA 複測", "LoRA 재테스트", "LoRA 再テスト")}</h3>
      <p className="mt-1 leading-6 text-slate-400">
        {t("基座、挂载 LoRA、卸载后各答一次。默认 3 题 × 3 个种子，共 27 次作答，另有 3 次检查与预热。仅使用本机已有的 MLX 权重。", "Compare the same base before, during and after LoRA. The default 3 tasks and 3 seeds produce 27 answers plus 3 warm-up and check calls. Uses installed MLX weights only.", "基座、掛載 LoRA、卸載後各答一次。預設 3 題 × 3 個種子，共 27 次作答，另有 3 次檢查與暖機。僅使用本機已有的 MLX 權重。", "기본 모델, LoRA 적용 후, 해제 후 각각 한 번씩 답합니다. 기본값은 3문항 × 시드 3개로 총 27회이며, 확인 3회와 예열이 추가됩니다. 기기에 있는 MLX 가중치만 사용합니다.", "ベース、LoRA 適用後、解除後に各 1 回回答します。既定は 3 問 × 3 シードの計 27 回です。別に 3 回の確認とウォームアップを行います。端末にある MLX の重みのみ使います。")}
      </p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 basis-64">
          {t("已完成的作业与检查点", "Completed job and checkpoint", "已完成的作業與檢查點", "완료된 작업 및 체크포인트", "完了したジョブとチェックポイント")}
          <select
            className={field + " mt-1"}
            disabled={!!pending}
            value={selection}
            onChange={(e) => setSelection(e.target.value)}
          >
            <option value="">
              {choices.length
                ? t("选择复测对象", "Choose a checkpoint", "選擇複測對象", "테스트 대상 선택", "テスト対象を選択")
                : t("当前工作区无已完成作业，可导入记录", "No completed jobs. Import a replay file.", "當前工作區無已完成作業，可匯入記錄", "완료된 작업이 없습니다. 기록을 가져올 수 있습니다", "完了したジョブがありません。記録を読み込めます")}
            </option>
            {choices.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={button} disabled={!selected || !!pending} onClick={run}>
          {pending ? t("正在核对…", "Checking…", "正在核對…", "확인 중…", "確認中…") : t("开始本机复测", "Run locally", "開始本機複測", "로컬 재테스트", "ローカルで再テスト")}
        </button>
        {pending === "run" && (
          <button type="button" className={button} onClick={() => active.current?.abort()}>
            {t("停止复测", "Stop replay", "停止複測", "재테스트 중지", "再テストを停止")}
          </button>
        )}
        <label className={button + " cursor-pointer focus-within:ring"}>
          {t("导入复测 JSON", "Import replay JSON", "匯入複測 JSON", "재테스트 JSON 가져오기", "再テスト JSON を読み込む")}
          <input
            aria-label={t("导入 LoRA 复测记录", "Import LoRA replay", "匯入 LoRA 複測記錄", "LoRA 재테스트 기록 가져오기", "LoRA 再テスト記録を読み込む")}
            className="sr-only"
            type="file"
            accept=".json"
            disabled={!!pending}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void load(file);
            }}
          />
        </label>
      </div>
      <details className="mt-3">
        <summary className="cursor-pointer text-cyan-200">
          {custom.trim() ? t("使用自选材料", "Custom cases enabled", "使用自選材料", "사용자 문항 사용 중", "カスタム問題を使用中") : t("使用新测试题", "Use custom cases", "使用新測試題", "사용자 문항 사용", "カスタム問題を使用")}
        </summary>
        <p className="my-2 text-xs leading-5 text-slate-300">
          {t("请使用未参与训练或检查点筛选的材料。同一来源填相同的 source，译本可用 originalSourceGroupId 标注原作。最多 20 题，留空恢复默认题目。仅提交给本机服务。", "Use material excluded from training and checkpoint selection. Reuse source IDs or link translations via originalSourceGroupId. Up to 20 cases. Leave blank for defaults. Sent to your local service only.", "請使用未參與訓練或檢查點篩選的材料。同一來源填相同的 source，譯本可用 originalSourceGroupId 標注原作。最多 20 題，留空恢復預設題目。僅提交給本機服務。", "학습이나 체크포인트 선택에 사용하지 않은 데이터를 지정하세요. 출처가 같으면 같은 source를 사용하고 번역은 originalSourceGroupId로 원작을 표시할 수 있습니다. 최대 20문항이며 비우면 기본값으로 돌아갑니다. 로컬로만 전송됩니다.", "学習やチェックポイントの選択に使っていないデータを指定します。同じ出典には同じ source を指定し、翻訳には originalSourceGroupId で原典を示せます。最大 20 問。空欄で既定に戻ります。送信先はローカルのみです。")}
        </p>
        <p className="mb-2 text-xs leading-5">
          {t("可用 language 标注题目语言，如 zh-CN、en、ja。未标注的题单独统计。",
            "Use language to label each task, e.g. zh-CN, en or ja. Unlabelled tasks are counted separately.",
            "可用 language 標註題目語言，如 zh-TW、en、ja。未標註的題目分開統計。",
            "language에 ko, en, ja 등 문항 언어를 적으세요. 미지정 문항은 별도로 집계합니다.",
            "language に ja、en、zh-CN などの課題の言語を指定できます。未指定の課題は別に集計します。")}
        </p>
        <textarea
          className={field}
          aria-label={t("自选材料 JSON", "Custom cases JSON", "自選材料 JSON", "사용자 문항 JSON", "カスタム問題 JSON")}
          disabled={!!pending}
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder={
            t("[{\"id\":\"m1\",\"source\":\"会议记录\",\"instruction\":\"只输出 JSON，字段 room 为会议室编号字符串。\",\"material\":\"例会移至 B02 会议室。\",\"expected\":{\"room\":\"B02\"}}]", "[{\"id\":\"m1\",\"source\":\"minutes\",\"instruction\":\"Return JSON with room as a string.\",\"material\":\"The meeting moved to B02.\",\"expected\":{\"room\":\"B02\"}}]", "[{\"id\":\"m1\",\"source\":\"會議記錄\",\"instruction\":\"只輸出 JSON，字段 room 為會議室編號字串。\",\"material\":\"例會移至 B02 會議室。\",\"expected\":{\"room\":\"B02\"}}]", "[{\"id\":\"m1\",\"source\":\"회의록\",\"instruction\":\"room이 문자열인 JSON만 반환하세요.\",\"material\":\"회의실이 B02로 변경되었습니다.\",\"expected\":{\"room\":\"B02\"}}]", "[{\"id\":\"m1\",\"source\":\"議事録\",\"instruction\":\"room を文字列とする JSON のみを返してください。\",\"material\":\"会議室が B02 に変わりました。\",\"expected\":{\"room\":\"B02\"}}]")
          }
        />
      </details>
      {error && (
        <p role="alert" className="mt-3 text-amber-200">
          {retestMessage(error, locale)}
        </p>
      )}
      {result && <LoraRetestResult locale={locale} key={result.report.data.adapterSha256} {...result} />}
    </section>
  );
}
