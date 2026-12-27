"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useDeviceReportText } from "./device-report-copy";
import { readRepeats, replicate, repeatLimit, shareObservation, legacyObservation, type RepeatEntry } from "./device-replication";
import { ReplicationAudit } from "./ReplicationAudit";
import type { Receipt } from "./device-receipt";
import styles from "./DeviceInsight.module.css";

export function DeviceReplication({ report }: { report: Receipt }) {
  const ui = useInterfaceText();
  const { t, locale } = useDeviceReportText();
  const [batch, setBatch] = useState<RepeatEntry[]>([]);
  const [revision, renew] = useState(0);
  const [direct, setDirect] = useState(false);
  const [state, setState] = useState<"idle" | "reading" | "error">("idle");
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const data = useMemo(() => replicate(report, batch, direct), [report, batch, direct]);
  const reasons = {
    invalid: ui("无法校验文件", "Invalid summary", "無法驗證檔案", "요약 검증 실패", "概要を確認できません"),
    size: ui("超过 256 KiB", "Over 256 KiB", "超過 256 KiB", "256 KiB 초과", "256 KiB 超"),
    copy: ui(
      "开始时间、耗时和各窗口数据完全相同，仅计一次",
      "Identical start, duration and window data. Counted once.",
      "開始時間、耗時與各視窗資料完全相同，僅計一次",
      "시작 시각, 소요 시간 및 모든 구간 데이터가 같아 한 번만 집계합니다.",
      "開始時刻、所要時間、各区間のデータが一致するため、1回のみ集計します。",
    ),
    duplicate: ui("重复运行编号", "Duplicate run", "重複執行編號", "중복 실행", "実行番号重複"),
    conflict: ui("同一编号内容冲突", "Conflicting copies", "同一編號內容衝突", "동일 ID의 내용 충돌", "同じ番号で内容が競合"),
    recipe: ui(
      "题目或参数不同",
      "Tasks or parameters differ",
      "題目或參數不同",
      "문제 또는 설정 불일치",
      "課題または設定が異なる",
    ),
    model: ui(
      "缺少相同的模型与量化记录",
      "Matching model and quantization required",
      "缺少相同模型和量化記錄",
      "동일 모델 및 양자화 기록 필요",
      "同じモデルと量子化の記録が必要",
    ),
    service: ui("引擎版本不同", "Engine versions differ", "引擎版本不同", "엔진 버전 불일치", "エンジン版が異なる"),
    execution: t("执行设备未确认"),
    partial: ui(
      "中断、窗口不完整或未达到计划负载",
      "Stopped, missing windows or insufficient load",
      "中斷、視窗不完整或未達計畫負載",
      "중단, 불완전한 구간 또는 부하 미달",
      "中断、区間欠落または負荷未達",
    ),
    sensor: ui(
      "基准或复测缺少正常压力记录",
      "Missing normal pressure readings on either run",
      "基準或複測缺少正常壓力記錄",
      "기준 또는 재실행의 정상 메모리 측정값 누락",
      "基準または再測定に正常なメモリ負荷の記録が必要",
    ),
    clock: ui(
      "首字来源不明或不一致",
      "Missing or mixed first-text clocks",
      "首字來源不明或不一致",
      "첫 글자 측정 출처 누락 또는 혼합",
      "初回表示の計測元が不明または混在",
    ),
    origin: ui("复用来源不符", "Recipe origin mismatch", "複用來源不符", "설정 출처 불일치", "設定の出所が異なる"),
  };
  async function load(files: File[]) {
    const ticket = ++generation.current;
    setState("reading");
    const entries = await readRepeats(report, files, () => ticket === generation.current);
    if (ticket !== generation.current) return;
    setState(entries ? "idle" : "error");
    if (entries) { renew(v=>v+1); setBatch(entries); }
  }
  function remove(slot?: number) {
    generation.current++;
    setState("idle");
    setBatch((previous) => (slot === undefined ? [] : previous.filter((x) => x.slot !== slot)));
    input.current?.focus();
  }
  const range = (v: { min: number; max: number } | null) => {
    if (!v) return "—";
    const n = (value: number) => value.toLocaleString(locale, { maximumFractionDigits: 3 });
    return v.min === v.max ? n(v.min) : n(v.min) + "–" + n(v.max);
  };
  const run = (slot: number) => (slot === 0 ? "A" : "#" + slot);
  return (
    <>
      <p>
        {ui(
          "以当前主摘要 A 为基准，另选 1–8 份本地摘要。新批次会替换列表。仅按文件顺序编号，不保存文件名。",
          "Compare 1–8 local summaries against the primary run A. A new batch replaces this list. Numbers follow file order. File names are discarded.",
          "以目前主摘要 A 為基準，另選 1–8 份本機摘要。新批次取代清單。僅依檔案順序編號，不儲存檔名。",
          "기본 요약 A에 대해 로컬 요약 1~8개를 선택하세요. 새 묶음은 목록을 대체합니다. 번호는 파일 순서이며 파일명은 저장하지 않습니다.",
          "主概要 A を基準にローカル概要を1～8件選択。リストは毎回置き換わり、番号は選択順です。ファイル名は保存しません。",
        )}
      </p>
      <div className={styles.flex}>
        <label className="device-import">
          {ui("选择复测摘要", "Choose repeat summaries", "選取複測摘要", "반복 실행 요약 선택", "再測定の概要を選択")}
          <input
            ref={input}
            className="sr-only"
            type="file"
            multiple
            accept=".json,application/json"
            onChange={(e) => {
              const files = Array.from(e.currentTarget.files ?? []);
              e.currentTarget.value = "";
              if (files.length) void load(files);
            }}
          />
        </label>
        {(batch.length > 0 || state === "reading") && (
          <button className="analysis-action" type="button" onClick={() => remove()}>
            {ui("停止并清空", "Cancel and clear", "停止並清除", "취소 및 초기화", "中止してクリア")}
          </button>
        )}
      </div>
      {state === "error" && (
        <p role="alert">
          {ui("每批最多", "Maximum per batch", "每批最多", "묶음당 최대", "一度に選択できる上限")} · {repeatLimit}
        </p>
      )}
      <label>
        <input type="checkbox" checked={direct} onChange={(e) => setDirect(e.target.checked)} />{" "}
        {ui(
          "仅保留直接复用 A 配方的完整复测",
          "Only full reruns directly using recipe A",
          "僅保留直接複用 A 配方的完整複測",
          "A 설정을 직접 재사용한 전체 재실행만 표시",
          "A の設定を直接再使用した完全な再測定のみ",
        )}
      </label>
      <div role="status">
        {state === "reading"
          ? ui("正在核对摘要…", "Checking summaries…", "正在核對摘要…", "요약 확인 중…", "概要を確認中…")
          : ui(
              "可对照的运行数（含 A）",
              "Comparable runs including A",
              "可對照執行數（含 A）",
              "비교 가능 실행 수(A 포함)",
              "比較可能な実行数（A 含む）",
            ) +
            " · " +
            data.count}
      </div>
      {data.status.map((entry) => (
        <div className={styles.flex + " " + styles.row} key={entry.slot}>
          <strong>{run(entry.slot)}</strong>
          <span>{entry.reason ? reasons[entry.reason] : ui("纳入", "Included", "納入", "포함", "対象")}</span>
          {entry.direct && !entry.reason && <span className="analysis-badge">{t("配方来源")} A</span>}
          <button type="button" className="analysis-action" disabled={state === "reading"} onClick={() => remove(entry.slot)}>
            {ui("移除", "Remove", "移除", "제거", "除外")} {run(entry.slot)}
          </button>
        </div>
      ))}
      {state === "idle" && batch.some(entry=>"run" in entry) &&
        <ReplicationAudit key={revision+"-"+String(direct)+"-"+batch.map(e=>e.slot).join(",")}
          base={report} entries={batch} direct={direct}/>}
      {data.valid && (
        <>
          <p>
            <strong>
              {ui(
                "全部运行共同达标上限",
                "Shared sustained level",
                "全部執行共同達標上限",
                "공통 연속 통과 단계",
                "全実行共通の達成段階",
              )}
            </strong>{" "}
            · {data.common ?? t("达标档位待确认")}
          </p>
          {data.influential.map((row) => (
            <p key={row.slot}>
              {ui(
                "若去掉此运行，上限将改变",
                "Omitting this run changes the shared level",
                "若移除此執行，上限將改變",
                "제외 시 공통 단계 변경",
                "この実行を除くと共通段階が変化",
              )}{" "}
              · {run(row.slot)} → {row.without}
            </p>
          ))}
          <p className="analysis-note">
            {ui(
              "为每档列出跨运行范围。相同题号逐次核对。即使结果一致，也无法核实独立设备或操作人。",
              "Ranges span runs at the same load. Task numbers match by position. Agreement cannot establish independent devices or operators.",
              "每檔列出跨執行範圍。依題號核對。即使結果一致，也無法核實獨立裝置或操作者。",
              "동일 부하의 실행 범위입니다. 번호별로 같은 문제를 대조합니다. 일치만으로 독립 기기나 사용자를 확인할 수 없습니다.",
              "同じ負荷で実行間の範囲を表示。問題番号で照合します。結果の一致から独立した端末や実施者は確認できません。",
            )}
          </p>
          {data.summaries.map((row) => (
            <div key={row.level} className={styles.row}>
              <strong>{t("{0} 个在途", row.level)}</strong>
              <dl className={styles.box}>
                <div>
                  <dt>{t("项/分")}</dt>
                  <dd>{range(row.rate)}</dd>
                </div>
                <div>
                  <dt>
                    {ui(
                      "最慢窗 P50 / P95",
                      "Worst window P50 / P95",
                      "最慢窗 P50 / P95",
                      "가장 느린 구간 P50 / P95",
                      "最も遅い区間 P50 / P95",
                    )}{" "}
                    · ms
                  </dt>
                  <dd>
                    {range(row.p50)} / {range(row.p95)}
                  </dd>
                </div>
                <div>
                  <dt>{ui("每次运行按时答对", "On time and correct per run", "每次執行準時答對", "실행별 시간 내 정답", "実行ごとの期限内正解")}</dt>
                  <dd>
                    {range(row.passed)} / {report.recipe.windows * report.recipe.requests}
                  </dd>
                </div>
                <div>
                  <dt>{ui("本档合计", "Total at this load", "此檔合計", "해당 부하 합계", "この負荷の合計")}</dt>
                  <dd>{row.overall ? row.overall.correct + " / " + row.overall.planned : "—"}</dd>
                </div>
              </dl>
              <p>
                {ui(
                  "所有运行都未曾按时答对",
                  "Never passed in any run",
                  "所有執行均未曾準時答對",
                  "모든 실행에서 통과하지 못한 문제",
                  "どの実行でも期限内正解なし",
                )}{" "}
                · {row.repeated === null
                  ? ui("缺少逐题记录", "Missing per-task records", "缺少逐題紀錄", "문제별 기록 부족", "課題ごとの記録不足")
                  : row.repeated.length ? row.repeated.map((n) => "#" + n).join(" ")
                  : ui("无", "None", "無", "없음", "なし")}
              </p>
            </div>
          ))}
        </>
      )}
    </>
  );
}

export function DeviceObservation({ report }: { report: Receipt }) {
  const ui = useInterfaceText();
  const { t } = useDeviceReportText();
  const [legacy, setLegacy] = useState(false);
  const [timings, setTimings] = useState(false);
  const [workload, setWorkload] = useState(false);
  const [copied, setCopied] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const current = useRef(0);
  const body = JSON.stringify((legacy ? legacyObservation : shareObservation)(report, workload, timings), null, 2);
  async function copy() {
    const ticket = ++current.current;
    try {
      await navigator.clipboard.writeText(body);
      if (ticket === current.current) setCopied(body);
    } catch {
      if (ticket !== current.current) return;
      field.current?.select();
      setCopied("manual");
    }
  }
  function save() {
    const url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
    const link = document.createElement("a");
    link.download = "device-observation.json";
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  return (
    <>
      <p>
        {ui(
          "只导出主摘要 A 的汇总，省略运行编号、时间戳、硬件信息、模型名及摘要、题面和原答。请检查后再自行分享。无法用此文件复测。",
          "Exports totals from A only. No run IDs, dates, hardware, model IDs, hashes, prompts or answers. Review before sharing. This file cannot reproduce a run.",
          "僅匯出主摘要 A 的彙總，省略執行編號、時間戳、硬體、模型名和摘要、題面及原答。請檢查後自行分享。無法用此檔案複測。",
          "기본 요약 A의 집계만 내보냅니다. 실행 ID, 날짜, 하드웨어, 모델명, 해시, 질문과 응답은 제외합니다. 공유 전 확인하세요. 재실행용 파일이 아닙니다.",
          "主概要 A の集計だけを出力。実行番号、日時、機器、モデル名、ハッシュ、質問や回答は除きます。共有前に確認してください。再測定には使えません。",
        )}
      </p>
      <label>
        <input
          type="checkbox"
          checked={workload}
          onChange={(e) => {
            current.current++;
            setCopied("");
            setWorkload(e.target.checked);
          }}
        />{" "}
        {ui(
          "附公开题类型、语言与接口",
          "Include public task, language and API",
          "附公開題型、語言與介面",
          "공개 문제 유형, 언어 및 API 포함",
          "公開課題の種類、言語と API を含める",
        )}
      </label>
      <label>
        <input
          type="checkbox"
          checked={timings}
          onChange={(e) => {
            current.current++;
            setCopied("");
            setTimings(e.target.checked);
          }}
        />{" "}
        {ui(
          "附吞吐量和延迟统计",
          "Include throughput and latency",
          "附吞吐量和延遲統計",
          "처리량 및 지연 시간 포함",
          "処理量と遅延の統計を含める",
        )}
      </label>
      <label>
        {ui("分享格式", "Share format", "分享格式", "공유 형식", "共有形式")}
        <select value={legacy ? "1" : "2"} onChange={e => {
          current.current++;
          setCopied("");
          setLegacy(e.target.value === "1");
        }}>
          <option value="2">{ui("v2 · 分列计划量和实测并发","v2 · Planned and observed load","v2 · 分列計畫量和實測並行數","v2 · 계획 및 관측 부하","v2 · 計画と実測負荷")}</option>
          <option value="1">{ui("v1 · 供旧工具读取","v1 · Legacy readers","v1 · 供舊工具讀取","v1 · 이전 도구용","v1 · 旧ツール用")}</option>
        </select>
      </label>
      <label>
        {ui("待分享内容", "Preview before sharing", "待分享內容", "공유 내용 미리보기", "共有内容の確認")}
        <textarea ref={field} rows={8} readOnly spellCheck={false} value={body} />
      </label>
      <div className={styles.flex}>
        <button className="analysis-action" type="button" onClick={copy}>
          {ui("复制预览", "Copy preview", "複製預覽", "미리보기 복사", "プレビューをコピー")}
        </button>
        <button className="analysis-action" type="button" onClick={save}>
          {ui("保存去标识摘要", "Save redacted summary", "儲存去識別摘要", "식별자 제거 요약 저장", "識別情報を除いた概要を保存")}
        </button>
        <span role="status">
          {copied === body
            ? ui("已复制", "Copied", "已複製", "복사됨", "コピー済み")
            : copied === "manual"
              ? t("请手动复制")
              : ""}
        </span>
      </div>
    </>
  );
}
