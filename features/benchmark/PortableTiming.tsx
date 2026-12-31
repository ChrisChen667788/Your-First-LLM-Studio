"use client";
import { useLayoutEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { PortablePlan } from "./portable-types";
import { phases, suggestedBatch, type TimingBudget, type TimingReport, type TimingRun } from "./portable-timing";
import {
  inspectMaterials,
  environmentTemplate,
  timingTemplate,
  materialLimit,
  type Preflight,
} from "./portable-timing-files";
import { timingText } from "./portable-timing-text";
import { saveLocal } from "./PortableQueue";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";

type Props = { plan: PortablePlan; budget: TimingBudget };
const ms = (v: number | null) => (v === null ? "—" : v > 0 && v < 0.01 ? "< 0.01 ms" : Number(v.toFixed(2)) + " ms");
const button = "analysis-action";

function Run({ run }: { run: TimingRun }) {
  const t = useInterfaceText(),
    c = timingText(t);
  return (
    <div className={css.card} data-timing-run={run.kind}>
      <div className={css.title}>
        <strong>
          {c[run.kind]} · {run.observed}/{run.expected}
        </strong>
        <span>
          {run.complete
            ? t("有效耗时", "Active time", "有效耗時", "실측 시간", "稼働時間")
            : t("已知部分", "Known portion", "已知部分", "확인된 부분", "計測分")}{" "}
          · <b data-timing-active="">{ms(run.active)}</b>
        </span>
      </div>
      <div className={css.scores + " mt-2"}>
        {phases.map((k) => (
          <div key={k} className="min-w-0" data-timing-phase={k}>
            <span>{c.phases[k]}</span>
            <div>{ms(run.phases[k].ms)}</div>
            {!!run.phases[k].missing && (
              <span>
                {t("缺测", "Missing", "缺測", "누락", "未計測")} × {run.phases[k].missing}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function Costs({ cost, budget }: { cost: TimingReport; budget: TimingBudget }) {
  const t = useInterfaceText();
  const [seconds, set] = useState(30);
  const suggestions = (["A", "B"] as const).flatMap((side) =>
    budget[side].length ? [{ side, n: suggestedBatch(cost, side, seconds, budget[side].length) }] : [],
  );
  const available = suggestions.some((s) => s.n !== undefined);
  return (
    <div data-timing-cost="">
      <strong>
        {t("两次运行的实测耗时", "Measured run times", "兩次執行的實測耗時", "실행별 측정 시간", "実測所要時間")}
      </strong>
      {cost.full && <Run run={cost.full} />}
      {cost.selected && <Run run={cost.selected} />}
      <p className={css.note} data-timing-difference="">
        {cost.difference === undefined ? (
          cost.differentHosts ? (
            t(
              "主机不同，分开显示。",
              "Different hosts. Shown separately.",
              "主機不同，分開顯示。",
              "호스트가 달라 따로 표시합니다.",
              "ホストが異なるため別々に表示します。",
            )
          ) : (
            t(
              "两批记录完整后才能比较。",
              "Complete both runs to compare.",
              "兩批紀錄完整後才能比較。",
              "두 실행 기록을 모두 채워야 비교할 수 있습니다.",
              "両方の実行記録が揃うと比較できます。",
            )
          )
        ) : (
          <>
            {cost.difference < 0
              ? t("选测多用", "Selection took longer by", "選測多用", "선택 실행 추가 시간", "選択実行で増加")
              : cost.difference > 0
                ? t("选测少用", "Selection took less time by", "選測少用", "선택 실행 단축 시간", "選択実行で短縮")
                : t("两批相同", "No difference", "兩批相同", "차이 없음", "差なし")}{" "}
            · {ms(Math.abs(cost.difference))}
          </>
        )}
      </p>
      <p>
        {t(
          "仅统计已记录的时段。重叠只计一次，空档不计。各阶段不能直接相加。",
          "Recorded intervals only. Overlap counts once, gaps are excluded. Do not sum the stages.",
          "只計有紀錄的時段。重疊只算一次，不含空檔。各階段不能直接相加。",
          "기록된 구간만 계산합니다. 겹친 시간은 한 번만 계산하고 공백은 제외하므로 단계별 시간을 합산하지 마세요.",
          "記録済みの区間だけを計測し、重複は一度だけ数え、空白を除きます。各段階の単純合計とは異なります。",
        )}
      </p>
      {available && (
        <label>
          {t(
            "每批目标等待时间（秒）",
            "Target wait per batch (seconds)",
            "每批目標等待時間（秒）",
            "배치당 목표 대기 시간(초)",
            "バッチごとの目標待ち時間（秒）",
          )}
          <select data-timing-target="" value={seconds} onChange={(e) => set(Number(e.target.value))}>
            {[5, 15, 30, 60].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
      )}
      <div aria-live="polite">
        {suggestions.map(({ side, n }) => (
          <p key={side} data-timing-tip={side}>
            <strong>
              {side} × {budget[side].length}
            </strong>
            {" · "}
            {n === undefined
              ? t(
                  "样本不足，只列请求量",
                  "Too few observations for a batch estimate",
                  "樣本不足，只列請求數",
                  "표본 부족으로 요청 수만 표시",
                  "計測不足のため件数のみ",
                )
              : n === 0
                ? t(
                    "单题可能超时",
                    "One task may exceed the target",
                    "單題可能超時",
                    "한 문항도 목표 시간 초과 가능",
                    "1 件でも目標を超える可能性あり",
                  )
                : t("建议每批最多", "Suggested batch limit", "建議每批最多", "권장 배치 한도", "推奨バッチ上限") +
                  " " +
                  n}
          </p>
        ))}
      </div>
      {available && (
        <p>
          {t(
            "按同侧最慢单次耗时估算串行上限，优先用全量记录。",
            "Serial estimate using the slowest request per side, preferring the full run.",
            "依同側最慢單次耗時估算串行上限，優先用完整紀錄。",
            "전체 실행을 우선 사용해 각 측에서 가장 느린 요청 기준으로 순차 실행량을 추정합니다.",
            "全件記録を優先し、各側の最も遅い要求を基に直列実行の上限を推定します。",
          )}
        </p>
      )}
    </div>
  );
}

function Checks({ report }: { report: Preflight }) {
  const t = useInterfaceText(),
    c = timingText(t);
  return (
    <>
      <strong data-timing-check={report.complete ? "ok" : "review"}>
        {report.complete
          ? t(
              "材料齐全，仍需确认操作人与设备",
              "Materials present. Verify the operator and device.",
              "材料齊全，仍需確認操作人與裝置",
              "자료가 갖춰졌습니다. 작업자와 기기를 확인하세요.",
              "資料あり。実行者と端末を確認してください。",
            )
          : t("交接前仍需核对", "Review before handoff", "交接前仍需核對", "전달 전 확인 필요", "引き渡し前に要確認")}
      </strong>
      {!!report.missing.length && (
        <p data-timing-missing="">
          {t("缺少或无效", "Missing or invalid", "缺少或無效", "누락 또는 오류", "不足または無効")} ·{" "}
          {report.missing.map((k) => c.file[k]).join(" / ")}
        </p>
      )}
      {report.items.map((item, i) => (
        <div key={i} data-timing-item={i + 1} className={css.batch}>
          <div>
            <strong>
              #{i + 1} · {c.file[item.kind]}
              {item.count ? " × " + item.count : ""}
            </strong>
            {item.issue && (
              <p className={css.note} data-timing-issue={item.issue}>
                {c.issue[item.issue]}
              </p>
            )}
            <div>
              {item.risk.length
                ? item.risk.map((k) => (
                    <span key={k} data-timing-risk={k}>
                      {" "}
                      · {c.risk[k]}
                    </span>
                  ))
                : t(
                    "请手动检查内容",
                    "Inspect content manually",
                    "請手動檢查內容",
                    "내용을 직접 확인하세요",
                    "内容を手動で確認してください",
                  )}
            </div>
          </div>
        </div>
      ))}
    </>
  );
}

function TimingFiles({ plan, budget }: Props) {
  const t = useInterfaceText(),
    c = timingText(t);
  const [report, show] = useState<Preflight>(),
    [busy, setBusy] = useState(false),
    [issue, setIssue] = useState<"download" | "size">(),
    [sent, setSent] = useState(false);
  const file = useRef<HTMLInputElement>(null),
    picker = useRef<HTMLButtonElement>(null),
    result = useRef<HTMLDivElement>(null),
    token = useRef(0);
  const focusPicker = useFocusAfterAction(picker),
    focusResult = useFocusAfterAction(result);
  useLayoutEffect(
    () => () => {
      token.current++;
    },
    [],
  );
  function clear() {
    token.current++;
    show(undefined);
    setBusy(false);
    setIssue(undefined);
    setSent(false);
    focusPicker();
  }
  async function read(files: File[]) {
    if (!files.length) return;
    const serial = ++token.current;
    const active = () => serial === token.current;
    setIssue(undefined);
    setBusy(true);
    show(undefined);
    setSent(false);
    try {
      const data = await inspectMaterials(plan, budget, files, active);
      if (active()) show(data);
    } catch {
      if (active()) setIssue("size");
    } finally {
      if (active()) {
        setBusy(false);
        focusResult();
      }
    }
  }
  function download(kind: "environment" | "timing") {
    setSent(false);
    setIssue(undefined);
    try {
      saveLocal(
        kind === "environment" ? environmentTemplate(plan) : timingTemplate(plan, budget),
        kind + "-template.json",
      );
      setSent(true);
    } catch {
      setIssue("download");
    }
  }
  return (
    <>
      <p>
        {t(
          "单独打开计时记录，或选择本地答案、范围清单和环境说明检查交接材料。只在此页读取，勿转发答案。",
          "Open a timing file alone, or check the local answer key, scope and environment together. Read only on this page. Keep the key private.",
          "單獨開啟計時紀錄，或選擇本機答案、範圍清單與環境說明檢查材料。僅在本頁讀取，勿轉發答案。",
          "시간 기록만 열거나 정답, 범위, 환경 파일을 함께 확인하세요. 이 페이지에서만 읽습니다. 정답 파일을 공유하지 마세요.",
          "計測記録だけを開くか、正解・範囲・環境の各ファイルを一緒に確認します。このページ内でのみ読み取ります。正解は共有しないでください。",
        )}
      </p>
      <div className={css.actions}>
        <input
          hidden
          type="file"
          multiple
          data-timing-files=""
          accept=".json,.jsonl,.ndjson"
          ref={file}
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            void read(files);
          }}
        />
        <button
          type="button"
          className={button}
          data-timing-choose=""
          ref={picker}
          disabled={busy}
          onClick={() => file.current?.click()}
        >
          {t("选择文件", "Choose files", "選擇檔案", "파일 선택", "ファイル選択")}
        </button>
        {(report || busy || sent || issue) && (
          <button type="button" className={button} data-timing-clear="" onClick={clear}>
            {busy
              ? t("取消", "Cancel", "取消", "취소", "キャンセル")
              : t("清除本次检查", "Clear this check", "清除此檢查", "이번 검사 지우기", "今回の確認を消去")}
          </button>
        )}
      </div>
      {busy && <p role="status">{t("正在核对…", "Checking…", "正在核對…", "확인 중…", "確認中…")}</p>}
      {(report || issue) && (
        <div ref={result} tabIndex={-1} data-timing-result="">
          {issue && (
            <p role="alert">
              {issue === "size"
                ? t(
                    "请减少文件数量或总大小。",
                    "Reduce file count or total size.",
                    "請減少檔案數或總大小。",
                    "파일 수 또는 전체 크기를 줄이세요.",
                    "ファイル数または合計サイズを減らしてください。",
                  ) +
                  " " +
                  materialLimit +
                  " · 4 MiB"
                : t(
                    "无法保存，请重试。",
                    "Could not save. Retry.",
                    "無法儲存，請重試。",
                    "다시 저장하세요.",
                    "保存できません。再試行してください。",
                  )}
            </p>
          )}
          {report?.timing && <Costs cost={report.timing} budget={budget} />}
          {report && <Checks report={report} />}
          <p>
            {t(
              "敏感项仅作提醒。变更选题会清除检查结果。",
              "Sensitivity flags are advisory. Changing scope clears this check.",
              "敏感項僅供提醒。變更選題會清除檢查結果。",
              "민감 항목은 참고용입니다. 범위를 바꾸면 검사 결과가 지워집니다.",
              "機密項目は目安です。範囲を変えると確認結果は消去されます。",
            )}
          </p>
        </div>
      )}
      <details data-timing-templates="">
        <summary>
          {t("下载空白模板", "Download blank templates", "下載空白範本", "빈 양식 다운로드", "空のテンプレートを保存")}
        </summary>
        <p>
          {t(
            "模板带批次编号，计时模板还含题号。填写匿名主机和时钟代号。用同一单调时钟记录起止毫秒，缺测请删除该字段。",
            "Templates contain the batch ID. Timing includes task numbers. Use host and clock aliases. Record start and end in milliseconds on one monotonic clock. Remove missing fields.",
            "範本含批次編號，計時另含題號。填入匿名主機與時鐘代號。以同一單調時鐘記錄起訖毫秒，缺測請刪除欄位。",
            "양식에 배치 ID가, 시간 양식에는 문항 번호도 들어 있습니다. 호스트와 시계 별칭을 입력하세요. 동일한 단조 시계로 시작과 끝을 밀리초로 기록하고 누락된 필드는 삭제하세요.",
            "テンプレートにはバッチ ID、計測用には課題番号も含みます。ホストと時計の別名を入力し、同じ単調時計で開始と終了をミリ秒で記録します。未計測の項目は削除してください。",
          )}
        </p>
        <div className={css.actions}>
          {(["environment", "timing"] as const).map((kind) => (
            <button
              key={kind}
              data-timing-template={kind}
              type="button"
              disabled={busy}
              className={button}
              onClick={() => download(kind)}
            >
              {c.file[kind]}
            </button>
          ))}
        </div>
        {sent && (
          <p role="status">
            {t(
              "已请求下载，请检查保存位置。",
              "Download requested. Check the destination.",
              "已要求下載，請確認儲存位置。",
              "다운로드를 요청했습니다. 저장 위치를 확인하세요.",
              "ダウンロードを要求しました。保存先を確認してください。",
            )}
          </p>
        )}
      </details>
    </>
  );
}

export function PortableTiming({ plan, budget }: Props) {
  const t = useInterfaceText();
  return (
    <details className={css.panel} data-timing="">
      <summary>
        {t(
          "实测耗时与跨机交接",
          "Measured time and device handoff",
          "實測耗時與跨機交接",
          "실측 시간 및 기기 간 전달",
          "実測時間と端末間の引き渡し",
        )}
      </summary>
      <TimingFiles key={JSON.stringify([plan.batch, budget.A, budget.B])} plan={plan} budget={budget} />
    </details>
  );
}
