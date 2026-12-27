"use client";

import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import { StudioIcon } from "@/components/layout/StudioIcon";
import {InterruptionCounts} from "./ReturnInterruption";
import { aggregateReceipt, type BatchAudit } from "./return-audit";

type Props = {
  audit: BatchAudit;
  confirmed: boolean;
  busy: boolean;
  replace: (index: number, file: File) => void;
  clear: () => void;
  restore?: () => void;
};

export function ReturnAuditPanel({ audit, confirmed, busy, replace, clear, restore }: Props) {
  const t = useInterfaceText();
  const [filter, setFilter] = useState("all");
  const [failed, setFailed] = useState(false);
  const labels = {
    size: t(
      "空文件或超过 8 KiB",
      "Empty or over 8 KiB",
      "空檔案或超過 8 KiB",
      "빈 파일 또는 8 KiB 초과",
      "空または 8 KiB 超",
    ),
    json: t("无法读取 JSON", "Unreadable JSON", "無法讀取 JSON", "JSON 읽기 실패", "JSON 読込失敗"),
    invalid: t(
      "格式或校验值不符",
      "Invalid format or checksum",
      "格式或校驗值不符",
      "형식 또는 체크섬 오류",
      "形式または検証値が不一致",
    ),
    conflict: t(
      "同一人记录有冲突",
      "Conflicting responses",
      "同一人紀錄衝突",
      "동일인 기록 충돌",
      "同一人物の記録が矛盾",
    ),
    shared: t(
      "不同编号共用运行记录",
      "Run reused across IDs",
      "不同編號共用執行紀錄",
      "다른 ID가 실행 기록 공유",
      "複数の ID で同一記録",
    ),
    internal: t("内部演练", "Internal", "內部演練", "내부 연습", "内部検証"),
    duplicate: t("重复文件", "Duplicate", "重複檔案", "중복", "重複"),
    first: t("首用", "First use", "首次使用", "첫 사용", "初回"),
    reply: t("复访回答", "Response", "回訪回答", "재방문 답변", "再訪回答"),
    retest: t("首用复测", "Repeat trial", "首用複測", "첫 사용 재시험", "初回の再試験"),
    unanswered: t("仅有运行凭据", "Runs only", "僅有執行憑據", "실행 기록만", "実行記録のみ"),
  };
  const steps = [
    t("获取应用", "Get app", "取得應用程式", "앱 받기", "アプリを入手"),
    t("启动", "Launch", "啟動", "시작", "起動"),
    t("导入任务", "Import", "匯入任務", "가져오기", "取込"),
    t("首次比较", "Compare", "首次比較", "비교", "比較"),
    t("找到原答", "Inspect answers", "找到原答", "응답 확인", "回答の確認"),
  ];
  const j = audit.journey;
  const data = aggregateReceipt(audit, confirmed);
  const pct = data?.voluntaryIntervalPercent;
  const rows = Array.from({ length: audit.files }, (_, i) => i + 1).filter(
    (i) =>
      filter === "all" ||
      (filter === "issues" ? audit.issues.has(i) : audit.classifications.get(i) === "duplicate"),
  );
  function exportFile() {
    if (!data || busy) return;
    setFailed(false);
    try {
      const link = document.createElement("a");
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      try {
        link.href = url;
        link.download = "switch-opportunities-v2.json";
        link.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1500);
      }
    } catch {
      setFailed(true);
    }
  }
  const time = (s: number | null) => (s === null ? "—" : s + t(" 秒", " s", " 秒", "초", " 秒"));
  const count = t("到达", "Reached", "到達", "도달", "到達");
  return (
    <section data-return-audit="" className="analysis-pane space-y-3">
      <header className="analysis-head">
        <h3 className="analysis-title">
          <StudioIcon name="history" />
          {t("检查本批记录", "Review this batch", "檢查本批紀錄", "기록 일괄 검토", "今回の記録を確認")}
        </h3>
        <button className="analysis-action" type="button" onClick={clear}>
          {t("清空本批", "Clear batch", "清空本批", "모두 지우기", "今回分を消去")}
        </button>
      </header>
      <p>
        {t("文件", "Files", "檔案", "파일", "ファイル")} {audit.files} · {labels.duplicate}{" "}
        {audit.duplicates.length} · {t("待核对", "Check", "待核對", "확인 필요", "要確認")} {audit.issues.size}
      </p>
      {audit.issues.size > 0 && (
        <p role="alert">
          {t(
            "文件冲突或格式错误。请按选取顺序替换标出的文件，核对完成前不计算。",
            "Conflicting or invalid files. Replace flagged entries in selection order to calculate results.",
            "檔案衝突或格式錯誤。請依選取順序替換標記的檔案，核對後再計算。",
            "충돌 또는 형식 오류입니다. 선택 순서에 따라 표시된 파일을 교체하세요.",
            "矛盾または不正な形式があります。選択順に該当ファイルを入れ替えると集計します。",
          )}
        </p>
      )}
      <details open={audit.issues.size > 0 || undefined}>
        <summary>
          {t("按文件核对", "Check individual files", "逐檔核對", "파일별 검토", "ファイル別に確認")}
        </summary>
        <select
          className="analysis-action mt-2"
          aria-label={t("筛选文件", "File filter", "篩選檔案", "파일 필터", "ファイルを絞り込む")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="all">{t("全部", "All", "全部", "전체", "すべて")}</option>
          <option value="issues">{t("待核对", "Needs review", "待核對", "확인 필요", "要確認")}</option>
          <option value="duplicates">{labels.duplicate}</option>
        </select>
        <ul className="max-h-64 overflow-auto p-1" tabIndex={rows.length > 5 ? 0 : undefined}>
          {rows.map((i) => {
            const issue = audit.issues.get(i);
            const title = t("替换文件", "Replace file", "替換檔案", "파일 교체", "ファイルを交換");
            return (
              <li key={i} className="analysis-head py-1">
                <span className="analysis-badge" data-tone={issue ? "warn" : undefined}>
                  #{i} · {labels[issue ?? audit.classifications.get(i)!]}
                </span>
                {issue && (
                  <LocalFilePicker
                    label={title + " " + i}
                    disabled={busy}
                    onFiles={(files) => replace(i, files[0])}
                  />
                )}
              </li>
            );
          })}
          {!rows.length && (
            <li>{t("没有符合条件的文件", "No matching files", "沒有符合的檔案", "해당 파일 없음", "該当なし")}</li>
          )}
        </ul>
      </details>
      {restore && (
        <button type="button" className="analysis-action" disabled={busy} onClick={restore}>
          {t("撤销上次替换", "Undo replacement", "復原上次替換", "교체 취소", "交換を元に戻す")}
        </button>
      )}
      {j && j.users > 0 && (
        <details>
          <summary>
            {t("首用过程", "First comparison", "首次使用歷程", "첫 사용 과정", "初回利用の流れ")} · {j.independent}{" "}
            / {j.users} {t("独立完成比较", "compared unaided", "獨立完成比較", "스스로 비교", "自力で比較")}
          </summary>
          <p className="my-2">
            {t("完成比较", "Compared", "完成比較", "비교 완료", "比較完了")} {j.compared} ·{" "}
            {t("有人协助", "Assisted", "有人協助", "도움 받음", "補助あり")} {j.assisted} ·{" "}
            {t(
              "独立完成且能指出依据",
              "Unaided and explained",
              "獨立完成且能指出依據",
              "스스로 근거 설명",
              "自力で根拠を説明",
            )}{" "}
            {j.explained}
          </p>
          <p>
            {t(
              "独立比较用时中位数",
              "Median time to compare unaided",
              "獨立比較用時中位數",
              "독립 비교 시간 중앙값",
              "自力で比較するまでの中央値",
            )}{" "}
            {time(j.toCompare)}
          </p>
          <ol>
            {j.stages.map((s, i) => (
              <li key={i} className="analysis-head py-1">
                <strong>{steps[i]}</strong>
                <span>
                  {count} {s.reached} · {t("受阻", "Blocked", "受阻", "차단", "問題")} {s.blocked}
                  {i + 1 < steps.length && (
                    <>
                      {" "}
                      · {t("记录止于此", "Last recorded here", "紀錄止於此", "마지막 기록", "ここで記録終了")}{" "}
                      {s.stopped}
                    </>
                  )}
                  {i > 0 && <> · {time(s.medianSeconds)}</>}
                </span>
              </li>
            ))}
          </ol>
          <p className="analysis-note">
            {t(
              "耗时按到达该步的人计算，取相邻步骤的中位差。未继续记录不等于放弃。",
              "Times are medians between steps among those reaching each one. Missing steps do not prove abandonment.",
              "耗時取到達該步者的相鄰步驟中位差。未繼續記錄不代表放棄。",
              "각 단계 도달자의 소요 시간 중앙값입니다. 누락은 포기를 뜻하지 않습니다.",
              "各段階の到達者の所要時間中央値です。記録の中断は離脱とは限りません。",
            )}
          </p>
        </details>
      )}
      <InterruptionCounts audit={audit} confirmed={confirmed&&!busy}/>
      {pct && (
        <div className="space-y-2">
          <p>
            {t("主动复用", "Voluntary reuse", "主動重用", "자발적 재사용", "自主的な再利用")} · Wilson 95%{" "}
            {pct.low}–{pct.high}%
          </p>
          <p className="analysis-note">
            {t(
              "区间只描述这批自愿反馈的抽样不确定性，无法校正自选偏差。导出仅含汇总计数和比例。",
              "This interval cannot correct self-selection. Export contains aggregate counts and rates only.",
              "區間無法校正自選偏差。僅匯出彙總數與比例。",
              "자기 선택 편향은 보정되지 않습니다. 집계 수와 비율만 내보냅니다.",
              "自己選択の偏りは補正できません。件数と比率の集計のみ出力します。",
            )}
          </p>
          <button className="analysis-action" type="button" disabled={busy} onClick={exportFile}>
            {t("导出匿名汇总", "Export totals", "匯出匿名彙總", "집계 내보내기", "集計を書き出す")}
          </button>
          {failed && (
            <p role="alert">
              {t(
                "下载失败，请检查下载权限。",
                "Check download permissions.",
                "下載失敗，請檢查權限。",
                "다운로드 권한을 확인하세요.",
                "ダウンロード権限をご確認ください。",
              )}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
