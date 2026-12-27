"use client";
import { useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { parseDeviceReceipt, type Receipt } from "./device-receipt";
import {
  checks,
  deferredChecks,
  restoreChecklist,
  reviewKey,
  stopBatch,
  stopNote,
  type Check,
} from "./stop-review";
import css from "./DeviceInsight.module.css";
import s from "./StopReview.module.css";

export default function StopReview({ report }: { report: Receipt }) {
  const t = useInterfaceText();
  const [timing, setTiming] = useState(false);
  const [checked, setChecked] = useState<Check[]>([]);
  const [save, setSave] = useState<"ok" | "clear" | "fail" | "missing" | null>(null);
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof stopBatch>>>();
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const scan = useRef(0);
  const [error, setError] = useState(false);
  const [reading, setReading] = useState(false);
  const check = useRef(0);
  const [cases, setCases] = useState<ReturnType<typeof deferredChecks>>();
  const file = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const labels = {
    files: t(
      "保留原摘要与私有明细",
      "Keep the original report and private details",
      "保留原摘要與私有明細",
      "원본 요약 및 비공개 상세 보관",
      "元の概要と非公開明細を保管",
    ),
    environment: t(
      "核对压力与运行环境",
      "Check pressure and service state",
      "核對壓力與執行環境",
      "메모리 부하 및 실행 환경 확인",
      "メモリ負荷と実行環境を確認",
    ),
    deferred: t(
      "复核派发后未完成的题",
      "Review unfinished requests",
      "複核送出後未完成的題目",
      "미완료 요청 검토",
      "送信後に未完了の問題を確認",
    ),
  };
  const json = report.stopped ? JSON.stringify(stopNote(report, timing), null, 2) : null;
  async function read(files: File[]) {
    if (!files.length) return;
    const id = ++scan.current;
    setInvalid(false);
    setBusy(true);
    setSummary(undefined);
    try {
      const next = await stopBatch(files);
      if (id === scan.current) setSummary(next);
    } catch {
      if (id === scan.current) setInvalid(true);
    } finally {
      if (id === scan.current) setBusy(false);
    }
  }
  async function verify() {
    if (!form.current) return;
    const data = new FormData(form.current);
    const [original, summary, next] = ["original", "repeat", "rows"].map((k) => data.get(k) as File);
    const id = ++check.current;
    setReading(true);
    setError(false);
    setCases(undefined);
    try {
      const { readDetails } = await import("./DeviceTimeline");
      const repeat = await parseDeviceReceipt(summary);
      const results = deferredChecks(
        report,
        await readDetails(original, report),
        repeat,
        await readDetails(next, repeat),
      );
      if (id === check.current) setCases(results);
    } catch {
      if (id === check.current) setError(true);
    } finally {
      if (id === check.current) setReading(false);
    }
  }
  function write(mode: "save" | "read" | "remove") {
    try {
      const key = reviewKey(report);
      if (mode === "remove") {
        localStorage.removeItem(key);
        setChecked([]);
        setSave("clear");
        return;
      }
      if (mode === "save") localStorage.setItem(key, JSON.stringify(checked));
      if (!localStorage.getItem(key)) {
        setSave("missing");
        return;
      }
      setChecked(restoreChecklist(report, localStorage));
      setSave("ok");
    } catch {
      setSave("fail");
    }
  }
  return (
    <div className={s.panel} data-stop-review="">
      {json && (
        <>
          <p>
            {t(
              "仅分享中止类别和请求计数。少见的计数组合也可能识别某次测试。",
              "Only the stop category and counts are shared. Unusual counts may identify a run.",
              "僅分享中止類別和請求計數。罕見的組合也可能識別一次測試。",
              "중단 유형과 건수만 공유합니다. 드문 조합으로 실행을 식별할 수 있습니다.",
              "停止区分と件数のみを共有します。珍しい組み合わせで実行が特定される場合があります。",
            )}
          </p>
          <label>
            <input type="checkbox" checked={timing} onChange={(e) => setTiming(e.target.checked)} />
            {t(
              "附上耗时（向上取整至秒，可能透露设备性能）",
              "Include seconds rounded up (may reveal performance)",
              "附上耗時（向上取整至秒，可能透露裝置效能）",
              "올림한 초 포함 (기기 성능 노출 가능)",
              "秒単位の切り上げ時間を含める（性能が分かる場合があります）",
            )}
          </label>
          <dl className={s.legend}>
            {[
              [
                "cause",
                t(
                  "中止类别可能透露设备限制",
                  "Stop type can reveal device limits",
                  "中止類別可能透露設備限制",
                  "중단 유형으로 기기 한계가 드러날 수 있음",
                  "停止区分から端末の制約が分かる場合があります",
                ),
              ],
              [
                "planned · completed",
                t(
                  "计划与完成数反映负载规模",
                  "Planned and completed counts reveal workload size",
                  "計畫與完成數反映負載規模",
                  "계획 및 완료 건수로 작업 규모 노출",
                  "計画数と完了数は負荷規模を示します",
                ),
              ],
              [
                "notStarted · notSent · unfinished",
                t(
                  "未开窗、未发送、已发未完成，反映中止位置",
                  "Unopened, unsent and unfinished counts locate the stop",
                  "未開窗、未送出、已送未完成，反映中止位置",
                  "미시작·미전송·미완료 수로 중단 지점 확인",
                  "未開始・未送信・未完了の件数は停止位置を示します",
                ),
              ],
            ].map(([fields, explanation]) => (
              <div key={fields}>
                <dt>{fields}</dt>
                <dd>{explanation}</dd>
              </div>
            ))}
          </dl>
          <pre>{json}</pre>
          <div>
            <a
              data-save-stop=""
              className="analysis-action"
              download="stopped-run.json"
              href={"data:application/json;charset=utf-8," + encodeURIComponent(json)}
            >
              {t("下载中止摘要", "Download stop summary", "下載中止摘要", "중단 요약 다운로드", "停止概要を保存")}
            </a>
          </div>
          <details className={css.row}>
            <summary>
              {t(
                "恢复本次运行的检查清单",
                "Restore this run’s checklist",
                "還原本次檢查清單",
                "실행 체크리스트 복구",
                "今回のチェックリストを復元",
              )}{" "}
              · {checked.length} / 3
            </summary>
            <div className={s.panel}>
              <p>
                {t(
                  "本浏览器只保存运行索引和勾选项。重新导入同一摘要后可恢复。",
                  "This browser stores only a run key and checkmarks. Reopen the same report to restore them.",
                  "本瀏覽器只儲存執行索引和勾選項。匯入原摘要後可還原。",
                  "브라우저에 실행 키와 선택 항목만 저장합니다. 같은 요약을 열어 복구하세요.",
                  "ブラウザーに実行キーとチェック項目のみ保存します。同じ概要から復元できます。",
                )}
              </p>
              {checks.map((x) => (
                <label key={x}>
                  <input
                    type="checkbox"
                    checked={checked.includes(x)}
                    onChange={(e) => {
                      setSave(null);
                      setChecked(e.target.checked ? [...checked, x] : checked.filter((y) => y !== x));
                    }}
                  />
                  {labels[x]}
                </label>
              ))}
              <div className={css.flex}>
                {(["save", "read", "remove"] as const).map((x, i) => (
                  <button
                    className="analysis-action"
                    type="button"
                    data-list-action={x}
                    key={x}
                    onClick={() => write(x)}
                  >
                    {
                      [
                        t("保存到本机", "Save locally", "儲存於本機", "로컬 저장", "ローカル保存"),
                        t("恢复", "Restore", "還原", "복구", "復元"),
                        t("移除", "Remove", "移除", "제거", "削除"),
                      ][i]
                    }
                  </button>
                ))}
              </div>
              {save && (
                <p role="status">
                  {
                    {
                      ok: t(
                        "已同步本机记录",
                        "Local copy up to date",
                        "已同步本機記錄",
                        "로컬 기록 동기화됨",
                        "保存内容と同期済み",
                      ),
                      clear: t("已移除记录", "Removed", "已移除記錄", "삭제됨", "削除済み"),
                      missing: t("没有本机记录", "Nothing saved", "沒有本機記錄", "저장된 기록 없음", "保存なし"),
                      fail: t(
                        "读写失败，当前选择已保留",
                        "Storage unavailable. Selection kept.",
                        "讀寫失敗，保留目前選擇",
                        "저장소 오류, 선택 유지",
                        "保存先に接続できません。選択は保持されます。",
                      ),
                    }[save]
                  }
                </p>
              )}
            </div>
          </details>
          <details className={css.row}>
            <summary>
              {t("复核中断题", "Check interrupted tasks", "複核中斷題", "중단 과제 검토", "中断した問題を確認")}
            </summary>
            <p>
              {t(
                "仅核对直接复测且模型制品一致的公开题。中止时未完成的请求先列为待查，复测有完整错答才列入错题候选。",
                "Use a direct repeat of public tasks with verified matching artifacts. Only a completed wrong answer can become a regression candidate.",
                "直接重測相同製品的公開題。未完成的請求先列為待查，完整錯答才列為錯題候選。",
                "동일한 아티팩트로 직접 재검사한 공개 과제만 확인합니다. 완료된 오답만 후보에 포함합니다.",
                "同じ成果物による公開問題の直接再試行を確認します。完了した誤答のみ候補にします。",
              )}
            </p>
            <form
              ref={form}
              className={s.panel}
              onChange={() => {
                check.current++;
                setCases(undefined);
                setReading(false);
                setError(false);
              }}
              onSubmit={(e) => {
                e.preventDefault();
                void verify();
              }}
            >
              {["original", "repeat", "rows"].map((name, i) => (
                <label key={name}>
                  {
                    [
                      t("中止明细", "Interrupted details", "中止明細", "중단 상세", "中断した明細"),
                      t("复测摘要", "Repeat report", "重測摘要", "재검사 요약", "再試行の概要"),
                      t("复测明细", "Repeat details", "重測明細", "재검사 상세", "再試行の明細"),
                    ][i]
                  }
                  <input type="file" required name={name} accept=".json" />
                </label>
              ))}
              <button type="submit" className="analysis-action" disabled={reading}>
                {t("核对两次记录", "Check both runs", "核對兩次記錄", "두 기록 확인", "両方を照合")}
              </button>
              {error && (
                <p role="alert">
                  {t(
                    "需同一配方、已核验制品、直接复测且完整的记录，以及对应明细。",
                    "Use matching verified artifacts and details from a completed direct repeat of the same recipe.",
                    "請使用已驗證製品和相同配方的完整直接重測及對應明細。",
                    "동일 설정과 검증된 모델로 완료한 직접 재검사 및 상세가 필요합니다.",
                    "同じ設定で検証済みのモデルを用いた直接の再試行と対応する明細が必要です。",
                  )}
                </p>
              )}
              {cases && (
                <p role="status">
                  {t("待查总数", "Reviewed", "待查總數", "검토 항목", "確認対象")} {cases.length} ·{" "}
                  {t(
                    "错题候选（窗口 / 题序）",
                    "Candidates (window / task)",
                    "錯題候選（視窗 / 題序）",
                    "오답 후보 (구간 / 문항)",
                    "誤答候補（区間 / 問題）",
                  )}{" "}
                  {cases
                    .filter((x) => x.state === "wrong")
                    .map((x) => x.window + "/" + x.task)
                    .join(", ") || "—"}{" "}
                  · {t("复测仍未完成", "Still unresolved", "重測仍未完成", "미해결", "未解決")}{" "}
                  {cases.filter((x) => x.state === "unverified").length}
                </p>
              )}
            </form>
          </details>
        </>
      )}
      <div className={s.panel}>
        <label>
          {t(
            "核对收到的中止摘要（最多 50 份）",
            "Inspect up to 50 stop summaries",
            "核對收到的中止摘要（最多 50 份）",
            "중단 요약 최대 50개 검토",
            "停止概要を最大50件照合",
          )}
          <span className={s.picker}>
            <span className="analysis-action">
              {t("选择摘要文件", "Choose summary files", "選擇摘要檔", "요약 파일 선택", "概要ファイルを選択")}
            </span>
            <input
              type="file"
              ref={file}
              accept=".json"
              multiple
              data-stop-files=""
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                void read(files);
              }}
            />
          </span>
        </label>
        {busy && <p role="status">{t("核对中…", "Checking…", "核對中…", "검토 중…", "確認中…")}</p>}
        {invalid && (
          <p role="alert">
            {t(
              "请检查文件数量、格式和计数。未统计本批。",
              "Check the file limit, format and counts. No totals were used.",
              "請檢查數量、格式和計數。本批未統計。",
              "수량, 형식 및 건수를 확인하세요. 집계하지 않았습니다.",
              "件数と形式を確認してください。集計は保留中です。",
            )}
          </p>
        )}
        {summary && (
          <p data-stop-result="" role="status">
            {t("不同组合 / 文件数", "Patterns / files", "不同組合 / 檔案數", "유형 / 파일", "組合せ / ファイル")}{" "}
            {summary.unique} / {summary.files} ·{" "}
            {t("内存压力", "Memory pressure", "記憶體壓力", "메모리 부하", "メモリ負荷")} {summary.pressure} ·{" "}
            {t(
              "忽略时间差异。同一组合可能来自不同设备，不能推算设备或用户数。",
              "Timing is ignored. Matching patterns do not establish device or user counts.",
              "忽略時間差異。不可據此推算裝置或使用者數。",
              "시간은 제외하며 기기나 사용자 수를 추정할 수 없습니다.",
              "時間差を除外します。端末数や人数は推定できません。",
            )}
          </p>
        )}
        {(busy || summary || invalid) && (
          <button
            type="button"
            className="analysis-action"
            onClick={() => {
              scan.current++;
              setSummary(undefined);
              setBusy(false);
              setInvalid(false);
              file.current?.focus();
            }}
          >
            {t("清空本批", "Clear batch", "清空本批", "일괄 지우기", "クリア")}
          </button>
        )}
      </div>
    </div>
  );
}
