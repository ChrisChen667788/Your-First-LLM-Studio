"use client";

import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { publicPackIssue } from "./public-pack-issue";
import { PublicAlignment } from "./PublicAlignment";
import { publicSubjectName } from "./public-subject-names";
import { PublicDistribution } from "./PublicDistribution";
import type { DrawSummary, PublicCoverage } from "./public-adapter";
import { PublicCachePanel } from "./PublicCachePanel";
import { PackOutcome, PublicFileAction } from "./PublicFileAction";
import { ImportPublicSelection } from "./PublicSelection";
import { useEffect, useId, useRef, useState } from "react";
import {
  publicShards,
  publicSubjects,
  searchCatalogWithSubjects,
  sourceUrl,
  type PublicShard,
} from "./public-catalog";
import { parseUpgradePack, type UpgradePack } from "./upgrade-planner";

type Local = {
  migrated?: string[];
  fallback?: string[];
  canMigrate?: boolean;
  installed: string[];
  partial: Record<string, number>;
  damaged: string[];
  busy: string[];
};
type Sampling = { available: number; incomplete: number; conflicts: number; missing: number };
const endpoint = "/api/benchmarks/public-packs";
const field = "w-full min-w-0 rounded-lg border border-white/20 bg-slate-900 p-2 text-sm text-white";
const btn =
  "rounded-lg border border-white/20 px-3 py-2 text-sm text-slate-100 disabled:opacity-50 hover:border-cyan-300";
async function fetchPack(signal: AbortSignal, body?: Record<string, unknown>) {
  const url = endpoint;
  const response = await fetch(url, {
    cache: "no-store",
    redirect: "error",
    signal,
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.code ?? "failed");
  return result;
}
const mb = (n: number) => (n / 1e6).toFixed(2) + " MB";
export function PublicPackPicker({
  english,
  apply,
  blocked,
  beginSelection,
  project,
  comparison,
}: {
  beginSelection: () => () => boolean;
  project: string;
  comparison: import("./public-environment").LocalComparison;
  english: boolean;
  apply: (pack: UpgradePack, lineage: string, seed: string) => void;
  blocked: boolean;
}) {
  const ui = useInterfaceText();
  const { locale: displayLocale } = useLocale();
  const countField = useRef<HTMLInputElement>(null);
  const subjectField = useRef<HTMLSelectElement>(null);
  const checkButton = useRef<HTMLButtonElement>(null);
  const checkId = useId();
  const previewButton = useRef<HTMLButtonElement>(null);
  const useButton = useRef<HTMLButtonElement>(null);
  const focusAfter = useRef<HTMLButtonElement | null>(null);
  const [balanced, setBalanced] = useState(false);
  const [draw, setDraw] = useState<{ key: string; summary: DrawSummary } | null>(null);
  const [recheck, setRecheck] = useState("");
  const [repairs, setRepairs] = useState(false);
  const [coverage, setCoverage] = useState<PublicCoverage | null>(null);
  const [query, setQuery] = useState(""),
    [family, setFamily] = useState(""),
    [locale, setLocale] = useState("");
  const [offline, setOffline] = useState(false),
    [selected, setSelected] = useState(""),
    [second, setSecond] = useState("");
  const [count, setCount] = useState("5"),
    [seed, setSeed] = useState("local-lab-1"),
    [manualSubject, setSubject] = useState<string | undefined>();
  const [local, setLocal] = useState<Local>({ installed: [], damaged: [], partial: {}, busy: [] });
  const [busy, setBusy] = useState(""),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");

  useEffect(() => {
    if (!focusAfter.current || busy) return;
    // Disabling the fieldset during a read can leave keyboard users on the body.
    const button = focusAfter.current;
    focusAfter.current = null;
    const active = document.activeElement;
    if (active === document.body && button.closest("details")?.open) {
      (button.disabled ? previewButton.current : button)?.focus({ preventScroll: true });
    }
  }, [busy]);
  const request = useRef<AbortController | null>(null);
  const warnings = new Set([...local.damaged, ...(local.fallback ?? []), ...Object.keys(local.partial)]);
  const matches = searchCatalogWithSubjects({
    query,
    family,
    locale,
    installed: offline ? local.installed : repairs ? [...warnings] : undefined,
  });
  const list = matches.map(({ shard }) => shard);
  const match = matches.find(({ shard }) => shard.id === selected) ?? matches[0];
  const item = match?.shard;
  const suggested = match?.subjects ?? [];
  const subject = item?.family === "mmmlu"
    ? manualSubject ?? (suggested.length === 1 ? suggested[0] : "") : "";
  const canBalance = item?.family === "mmmlu" && !subject;
  const parallel = publicShards.filter(
    (s) => s.family === item?.family && s.id !== item.id && (!offline || local.installed.includes(s.id)),
  );
  const other = parallel.find((s) => s.id === second);
  const target = item ? [item, ...(other ? [other] : [])] : [];
  const needs = target.filter((s) => !local.installed.includes(s.id));
  const drawOptions = {
    ids: target.map(s => s.id), count: +count, seed: seed.trim(),
    subject: subject || undefined, strategy: canBalance && balanced ? "balanced" : undefined,
  };
  const drawKey = JSON.stringify(drawOptions);
  const preview = draw?.key === drawKey ? draw.summary : null;
  const stats = subject ? coverage?.subjects[subject] : coverage?.all;
  const fits = !stats || (stats.available > 0 && stats.available >= +count);
  const valid = Number.isInteger(+count) && +count >= 1 && +count <= 100 && !!seed.trim();
  const moved = (s: PublicShard) => !!local.migrated?.includes(s.id);
  const installed = (s: PublicShard) => local.installed.includes(s.id);
  const clear = () => {
    setCoverage(null);
    setSubject(undefined);
    setSecond("");
    setBalanced(false);
    setDraw(null);
    setRecheck("");

    setError("");
    setNotice("");
  };
  function reset() {
    clear();
    setFamily("");
    setLocale("");
    setQuery("");
    setOffline(false);
    setRepairs(false);
    setSelected("");
  }
  function cancel() {
    request.current?.abort();
    request.current = null;
    setBusy("");
  }
  useEffect(() => () => request.current?.abort(), []);
  async function run(action: "refresh" | "metadata" | "use" | "verify" | "coverage" | "preview", keepError = false) {
    if (request.current) return;
    const current = action === "use" ? beginSelection() : () => true;
    const ctrl = new AbortController();
    request.current = ctrl;
    const send = (body?: Record<string, unknown>) => fetchPack(ctrl.signal, body);
    const refresh = async () => {
      setCoverage(null);
      setDraw(null);
      const next: Local = await send();
      if (!ctrl.signal.aborted) setLocal(next);
    };
    const origin = action === "coverage" ? checkButton.current : action === "preview" ? previewButton.current
      : action === "use" ? useButton.current : null;
    focusAfter.current = document.activeElement === origin ? origin : null;
    setBusy(action);
    setNotice("");
    if (!keepError) setError("");

    try {
      if (action === "refresh") {
        await refresh();
        return;
      }
      if (!item) return;
      if (action === "coverage") {
        if (needs.length) return;
        const result = await send({ action, ids: target.map((s) => s.id) });
        if (!ctrl.signal.aborted) setCoverage(result);
        return;
      }
      if (action === "preview") {
        if (needs.length || !fits || !valid) return;
        const result: DrawSummary = await send({ action, ...drawOptions });
        if (ctrl.signal.aborted) return;
        if (!result || !/^[a-f0-9]{64}$/.test(result.draw) || result.items !== drawOptions.count ||
            result.tasks !== drawOptions.count * target.length || !Array.isArray(result.subjects) ||
            result.subjects.some(x => !publicSubjects.includes(x.id))) throw Error("bad_sample");
        setDraw({ key: drawKey, summary: result });
        setRecheck("");
        return;
      }
      if (action === "use") {
        if (needs.length || drawKey === recheck || !fits || !valid) return;
        setBusy("sample");
        const { pack } = await send({ action: "sample", ...drawOptions, expectedDraw: preview?.draw });
        const info: Sampling = pack.sampling;
        if (ctrl.signal.aborted) return;
        if (!current()) {
          setNotice(
            ui("选题已更改。文件已保留，新选择未被覆盖。", "Your selection changed. Files are available and your new selection was kept.", "選題已更改。檔案已保留，新選擇未被覆蓋。", "선택이 변경되었습니다. 파일은 유지되며 새 선택은 덮어쓰지 않았습니다.", "選択が変わりました。ファイルは保持され、新しい選択は上書きしていません。"),
          );
          return;
        }
        const parsed = parseUpgradePack(pack);
        apply(
          parsed,
          "public-" +
            target
              .map((s) => s.id)
              .sort()
              .join("+") +
            (subject ? "-" + subject : ""),
          seed.trim(),
        );
        const selected = parsed.cases.length;
        const { incomplete, conflicts, missing } = info;
        setNotice(ui(
          `已选入 ${selected} 题。可用题目 ${info.available}，排除缺项 ${incomplete}、答案分歧 ${conflicts}、缺对照 ${missing}。尚未调用模型。`,
          `${selected} tasks selected from ${info.available} eligible items. Excluded ${incomplete} incomplete, ${conflicts} label conflicts and ${missing} unmatched. No model calls.`,
          `已選入 ${selected} 題。可用題目 ${info.available}，排除缺項 ${incomplete}、答案分歧 ${conflicts}、缺對照 ${missing}。尚未呼叫模型。`,
          `${selected}개 문제 선택. 사용 가능 ${info.available}개, 누락 ${incomplete}개, 정답 불일치 ${conflicts}개, 대조 없음 ${missing}개 제외. 모델 호출 없음.`,
          `${selected}問を選択。利用可能 ${info.available}問、項目不足 ${incomplete}問、正解の不一致 ${conflicts}問、対応なし ${missing}問を除外。モデル呼び出しなし。`,
        ));
      } else {
        await send({ action, id: item.id });
        await refresh();
        if (ctrl.signal.aborted) return;
        setNotice(
          action === "metadata"
            ? ui("来源与固定版本一致。", "Source revision confirmed.", "來源與固定版本一致。", "출처가 고정 버전과 일치합니다.", "出典は固定版と一致します。")
            : ui("文件已通过校验。", "File verified.", "檔案已通過驗證。", "파일 검증 완료.", "ファイルを検証しました。"),
        );
      }
    } catch (e) {
      if (!ctrl.signal.aborted) {
        const code = e instanceof Error ? e.message : "failed";
        setError(code);
        if (code === "draw_changed") setRecheck(drawKey);
        if (action !== "refresh") await refresh().catch(() => undefined);
      }
    } finally {
      if (request.current === ctrl) {
        request.current = null;
        setBusy("");
      }
    }
  }
  const transfer = {
    english,
    context: JSON.stringify([project, drawKey]),
    blocked: blocked || !!busy || !project,
    onChange: () => void run("refresh", true),
    onError: setError,
  };
  return (
    <details
      data-public-picker
      className="rounded-xl border border-cyan-400/25 bg-slate-950/30 p-4 text-sm text-slate-200"
      onToggle={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.currentTarget.open) void run("refresh");
        else cancel();
      }}
    >
      <summary className="cursor-pointer font-medium text-cyan-100">
        {ui("查找公开题库", "Find public tests", "查找公開題庫", "공개 문제 찾기", "公開問題集を探す")} · Belebele / MMMLU
      </summary>
      <p className="my-3 text-slate-400">
        {ui("搜索只查本机目录。下载或核对来源时连接 Hugging Face。公开题只作参考，不计入新留出。", "Search stays on this device. Downloads and source checks use Hugging Face. Public questions count as previously seen.", "搜尋只查本機目錄。下載或核對來源時連線 Hugging Face。公開題只作參考，不計入新留出。", "검색은 로컬 목록만 사용합니다. 다운로드나 출처 확인 시 Hugging Face에 연결합니다. 공개 문제는 참고용이며 새 검증 자료에 포함되지 않습니다.", "検索はローカル一覧のみです。ダウンロードや出典確認では Hugging Face に接続します。公開問題は参考用で、新規検証用には含みません。")}
      </p>
      <fieldset disabled={!!busy} className="min-w-0 space-y-3">
        <div className="up-filters">
          <label>
            {ui("搜索公开题库", "Search public tests", "搜尋公開題庫", "공개 문제 검색", "公開問題集を検索")}
            <input
              aria-label={ui("搜索公开题库", "Search public tests", "搜尋公開題庫", "공개 문제 검색", "公開問題集を検索")}
              type="search"
              className={field}
              placeholder={ui("语言、学科或来源", "Language, subject or source", "語言、學科或來源", "언어, 분야 또는 출처", "言語、分野、出典")}
              value={query}
              onChange={(e) => {
                clear();
                setQuery(e.target.value);
              }}
            />
          </label>
          <label>
            {ui("测试语言", "Task language", "測試語言", "테스트 언어", "テスト言語")}
            <select
              aria-label={ui("测试语言", "Task language", "測試語言", "테스트 언어", "テスト言語")}
              className={field}
              value={locale}
              onChange={(e) => {
                clear();
                setLocale(e.target.value);
              }}
            >
              <option value="">{ui("所有语言", "All languages", "所有語言", "모든 언어", "すべての言語")}</option>
              {[...new Map(publicShards.map((s) => [s.locale, s.name])).entries()].map(([l, n]) => (
                <option key={l} value={l}>
                  {n} · {l}
                </option>
              ))}
            </select>
          </label>
          <label>
            {ui("题型", "Test type", "題型", "문제 유형", "問題の種類")}
            <select
              className={field}
              aria-label={ui("题型", "Test type", "題型", "문제 유형", "問題の種類")}
              value={family}
              onChange={(e) => {
                clear();
                setFamily(e.target.value);
              }}
            >
              <option value="">{ui("所有任务", "All tasks", "所有任務", "모든 작업", "すべての課題")}</option>
              <option value="belebele">{ui("阅读理解", "Reading", "閱讀理解", "독해", "読解")}</option>
              <option value="mmmlu">{ui("学科知识", "Knowledge", "學科知識", "분야 지식", "分野別の知識")}</option>
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label>
            <input
              type="checkbox"
              checked={offline}
              onChange={(e) => {
                clear();
                setOffline(e.target.checked);
                setRepairs(false);
              }}
            />{" "}
            {ui("仅已安装", "Installed only", "僅已安裝", "설치된 항목만", "インストール済みのみ")}
          </label>
          {(repairs || warnings.size > 0) && (
            <label>
              <input
                type="checkbox"
                checked={repairs}
                onChange={(e) => {
                  clear();
                  setOffline(false);
                  setRepairs(e.target.checked);
                }}
              />{" "}
              {ui("下载中断或需修复", "Interrupted or needs repair", "下載中斷或需修復", "중단 또는 복구 필요", "中断または修復が必要")} ({warnings.size})
            </label>
          )}
          <span className="text-slate-400" role="status">
            {ui("匹配", "Matches", "匹配", "일치", "一致")} {list.length} / {publicShards.length}
          </span>
          <button type="button" className="text-cyan-200 underline" onClick={reset}>
            {ui("清除筛选", "Clear filters", "清除篩選", "필터 지우기", "絞り込みを解除")}
          </button>
          <button type="button" className="text-slate-300 underline" onClick={() => void run("refresh")}>
            {ui("刷新本地状态", "Refresh local files", "重新整理本地狀態", "로컬 상태 새로고침", "ローカル状態を更新")}
          </button>
        </div>
        {!item ? (
          <p>
            {ui("没有匹配项。换用语言名称、清除筛选，或在下方导入自己的任务。", "No matches. Try another language name, clear filters or import your own tasks below.", "沒有匹配項。換用語言名稱、清除篩選，或在下方匯入自己的任務。", "일치하는 항목이 없습니다. 언어 이름으로 검색하거나 필터를 지우거나 아래에서 직접 문제를 가져오세요.", "一致しません。言語名で検索するか、絞り込みを解除するか、下で自分の課題を読み込んでください。")}
          </p>
        ) : (
          <>
            <select
              className={field}
              aria-label={ui("公开题库结果", "Public test results", "公開題庫結果", "공개 문제 검색 결과", "公開問題集の検索結果")}
              value={item.id}
              onChange={(e) => {
                clear();
                setSelected(e.target.value);
              }}
            >
              {list.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.family === "belebele" ? "Belebele" : "MMMLU"} · {s.name} ·{" "}
                  {local.partial[s.id] ? ui("可续传", "Resume", "可續傳", "이어받기", "再開可能") : local.damaged.includes(s.id) ? ui("需修复", "Repair", "需修復", "복구", "要修復") : local.fallback?.includes(s.id) ? ui("检查磁盘", "Check drive", "檢查磁碟", "드라이브 확인", "ドライブ確認") : installed(s) ? ui("已安装", "Installed", "已安裝", "설치됨", "インストール済み") : mb(s.bytes)}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-400">
              <span>
                {(item.rows - (item.invalid ?? 0)).toLocaleString(displayLocale)}{" "}
                {ui("道题（整库）", "items in the full set", "道題（整庫）", "개 문제 전체", "問（全体）")}
              </span>
              <span>
                {item.family === "mmmlu" ? ui("57 个学科", "57 subjects", "57 個學科", "57개 분야", "57分野") : ui("488 篇材料", "488 passages", "488 篇材料", "자료 488개", "資料488件")}
              </span>
              <span>{ui("自动判分 · 单选 A–D", "Auto-graded · one letter A–D", "自動判分 · 單選 A–D", "자동 채점 · A–D 단일 선택", "自動採点 · A〜D 単一選択")}</span>
            </div>
            <div className="alignment-inputs">
              <label>
                {ui("同题对照语言", "Same questions in", "同題對照語言", "동일 문제 비교 언어", "同じ課題を比較する言語")}
                <select
                  aria-label={ui("同题对照语言", "Same questions in", "同題對照語言", "동일 문제 비교 언어", "同じ課題を比較する言語")}
                  className={field}
                  value={other?.id ?? ""}
                  onChange={(e) => {
                    setSecond(e.target.value);
                    setCoverage(null);
                    setError("");
                    setNotice("");
                  }}
                >
                  <option value="">{ui("只测所选语言", "Selected language only", "只測所選語言", "선택한 언어만 평가", "選択した言語のみ評価")}</option>
                  {parallel.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {installed(s) ? ui("已安装", "Installed", "已安裝", "설치됨", "インストール済み") : mb(s.bytes)}
                    </option>
                  ))}
                </select>
              </label>
              {item.family === "mmmlu" && (
                <label>
                  {ui("学科", "Subject", "學科", "분야", "分野")}
                  <select
                    className={field}
                    ref={subjectField}
                    value={subject}
                    onChange={(e) => {
                      setSubject(e.target.value);
                      setNotice("");
                    }}
                  >
                    <option value="">{ui("全部学科", "All subjects", "全部學科", "모든 분야", "すべての分野")}</option>
                    {suggested.length > 0 && (
                      <optgroup label={ui("匹配的学科", "Matching subjects", "相符的學科", "일치하는 분야", "一致する分野")}>
                        {suggested.map(x => <option key={x} value={x}>
                          {publicSubjectName(x, ui)}{coverage?.subjects[x] ? " · " + coverage.subjects[x].available : ""}
                        </option>)}
                      </optgroup>
                    )}
                    {publicSubjects.filter(x => !suggested.includes(x)).map((x) => (
                      <option key={x} value={x}>
                        {publicSubjectName(x, ui)}{coverage?.subjects[x] ? " · " + coverage.subjects[x].available : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                {ui("每种语言的题数", "Questions per language", "每種語言的題數", "언어당 문제 수", "言語ごとの問題数")}
                <input
                  type="number"
                  ref={countField}
                  min="1"
                  max={stats?.available ? Math.min(stats.available, 100) : 100}
                  aria-invalid={!Number.isInteger(+count) || +count < 1 || +count > 100 || !fits}
                  aria-describedby={stats ? checkId : undefined}
                  className={field}
                  value={count}
                  onChange={(e) => {
                    setCount(e.target.value);
                    setNotice("");
                  }}
                />
              </label>
              <label>
                {ui("抽样种子", "Sampling seed", "抽樣種子", "샘플링 시드", "抽出シード")}
                <input
                  className={field}
                  value={seed}
                  maxLength={80}
                  onChange={(e) => {
                    setSeed(e.target.value);
                    setNotice("");
                  }}
                />
              </label>
            </div>
            {item.family === "mmmlu" && (
              <label className="flex items-center gap-2">
                <input type="checkbox" disabled={!canBalance} checked={canBalance && balanced} onChange={e => {
                  setBalanced(e.target.checked);
                  setError("");
                  setNotice("");
                }}/>
                {ui("按学科均衡抽题", "Balance the sample across subjects", "按學科均衡抽題", "분야별로 균등하게 추출", "分野ごとに均等に抽出")}
                {!canBalance && <span className="analysis-note">
                  {ui("仅全部学科可用", "All subjects only", "僅全部學科可用", "모든 분야 선택 시 사용 가능", "全分野のみ")}
                </span>}
              </label>
            )}
            {canBalance && balanced && <p className="analysis-note">
              {ui("每轮从有余题的学科各取一题。题量较少时按种子选学科。", "One item per subject per pass. The seed chooses subjects when there are fewer slots.",
                "每輪從有餘題的學科各取一題。題量較少時按種子選學科。", "남은 문제가 있는 분야에서 한 문제씩 뽑습니다. 문제 수가 적으면 시드로 분야를 선택합니다.",
                "残りのある分野から1問ずつ抽出します。問題数が少ない場合はシードで分野を選びます。")}
            </p>}
            {stats && (
              <PublicAlignment
                key={subject}
                id={checkId}
                stats={stats}
                count={+count}
                languages={target.map(s => s.name)}
                subject={subject}
                setCount={value => {
                  setCount(value);
                  setNotice("");
                  setError("");
                  countField.current?.focus();
                }}
                setSubject={value => {
                  setSubject(value);
                  setNotice("");
                  setError("");
                  subjectField.current?.focus();
                }}
              />
            )}
            {target.map((s) => (
              <div key={s.id} className="break-words text-xs text-slate-300">
                <a className="underline" href={sourceUrl(s)} target="_blank" rel="noopener noreferrer">
                  {s.repo} · {s.name} ↗
                </a>{" "}
                · {s.license.toUpperCase()} · {s.revision.slice(0, 10)} · {mb(s.bytes)}
                {!!s.invalid && (
                  <span>
                    {" "}
                    · {s.invalid} {ui("题缺项，已排除", "incomplete, excluded", "題缺項，已排除", "개 누락 제외", "問は欠落のため除外")}
                  </span>
                )}
                {local.fallback?.includes(s.id) && !installed(s) && (
                  <span className="text-amber-200"> · {ui("请接回原盘", "Reconnect the original drive", "請接回原盤", "기존 드라이브를 다시 연결하세요", "元のドライブを再接続してください")}</span>
                )}
                {local.damaged.includes(s.id) && (
                  <span className="text-amber-200"> · {ui("文件需修复", "Damaged file", "檔案需修復", "파일 복구 필요", "ファイルの修復が必要")}</span>
                )}
                {!!local.partial[s.id] && (
                  <span>
                    {" "}
                    · {mb(local.partial[s.id])} {ui("已缓存，可继续", "cached, resume available", "已緩存，可繼續", "캐시됨, 계속 진행 가능", "キャッシュ済み、続行可能")}
                  </span>
                )}
              </div>
            ))}
            <div className="alignment-controls">
              {needs.length ? (
                needs
                  .filter((s) => !moved(s))
                  .map((s) => (
                    <PublicFileAction
                      key={s.id}
                      {...transfer}
                      action="install"
                      shard={s}
                      label={(local.partial[s.id] ? ui("继续下载", "Resume", "繼續下載", "이어받기", "ダウンロードを再開") : ui("下载", "Download", "下載", "다운로드", "ダウンロード")) + " · " + s.name + " · " + mb(s.bytes)}
                    />
                  ))
              ) : (
                <button
                  type="button"
                  ref={useButton}
                  disabled={!valid || !fits || blocked || drawKey === recheck || target.some((s) => local.busy.includes(s.id))}
                  onClick={() => void run("use")}
                  className="studio-primary px-4 py-2 text-sm disabled:opacity-50"
                >
                  {ui("选用本地题库", "Use installed tests", "選用本地題庫", "로컬 문제 사용", "ローカル問題集を使用")}
                </button>
              )}
              {!needs.length && (
                <button ref={checkButton} type="button" className="analysis-action"
                  aria-controls={stats ? checkId : undefined}
                  disabled={blocked || target.some((s) => local.busy.includes(s.id))}
                  onClick={() => void run("coverage")}>
                  {ui("核对可用题数", "Check eligible items", "核對可用題數", "사용 가능 문제 확인", "利用可能な問題を確認")}
                </button>
              )}
              {!needs.length && (
                <button ref={previewButton} type="button" className="analysis-action"
                  disabled={!valid || !fits || blocked || target.some(s => local.busy.includes(s.id))}
                  onClick={() => void run("preview")}>
                  {ui("预览抽题", "Preview sample", "預覽抽題", "추출 미리 보기", "抽出をプレビュー")}
                </button>
              )}
              {fits && <span className="analysis-note">
                {valid
                  ? ui(
                      `两款模型一轮 ${+count * target.length * 2} 次，旧错和试跑另计。`,
                      `${+count * target.length * 2} calls for two models, one round. Retests and pilots extra.`,
                      `兩款模型一輪 ${+count * target.length * 2} 次，舊錯和試跑另計。`,
                      `모델 2개, 1회 기준 ${+count * target.length * 2}회 호출. 재평가와 예비 실행은 별도입니다.`,
                      `2モデルで1周 ${+count * target.length * 2}回。再評価と試行は別途加算されます。`,
                    )
                  : ui("输入 1–100 题及抽样种子。", "Enter 1–100 and a seed.", "輸入 1–100 題及抽樣種子。", "문제 수 1~100과 시드를 입력하세요.", "1〜100問の範囲と抽出シードを入力してください。")}
              </span>}
            </div>
            {drawKey === recheck && !error && <p role="status" className="analysis-note">{publicPackIssue("draw_changed", ui)}</p>}
            {preview && !needs.length &&
              <PublicDistribution key={preview.draw} sample={preview} balanced={!!drawOptions.strategy} />}
            <PublicCachePanel
              key={item.id + String(moved(item))}
              shard={item}
              transfer={transfer}
              installed={installed(item)}
              moved={moved(item)}
              fallback={!!local.fallback?.includes(item.id)}
              canMigrate={!!local.canMigrate}
            />
            <details className="space-y-2">
              <summary className="cursor-pointer text-slate-300">
                {ui("来源、离线安装与修复", "Source, offline installation and repair", "來源、離線安裝與修復", "출처, 오프라인 설치 및 복구", "出典、オフライン導入と修復")}
              </summary>
              <p className="break-all text-xs">
                {item.file} · SHA-256 {item.sha256}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={btn} onClick={() => void run("metadata")}>
                  {ui("联网核对来源", "Check source online", "聯網核對來源", "온라인 출처 확인", "オンラインで出典を照合")} · <bdi dir="ltr">huggingface.co</bdi>
                </button>
                {!moved(item) && (
                  <PublicFileAction
                    {...transfer}
                    action="import"
                    shard={item}
                    label={ui("导入此版本原文件", "Import original file", "匯入此版本原檔案", "해당 버전의 원본 파일 가져오기", "この版の元ファイルを読み込む")}
                  />
                )}
                {installed(item) && (
                  <button type="button" className={btn} onClick={() => void run("verify")}>
                    {ui("校验本地文件", "Verify file", "驗證本地檔案", "로컬 파일 확인", "ローカルファイルを検証")}
                  </button>
                )}
                {!moved(item) &&
                  (installed(item) || local.damaged.includes(item.id) || local.partial[item.id] > 0) && (
                    <PublicFileAction
                      {...transfer}
                      action="remove"
                      shard={item}
                      label={ui("移除本地文件", "Remove local file", "移除本地檔案", "로컬 파일 삭제", "ローカルファイルを削除")}
                    />
                  )}
              </div>
            </details>
          </>
        )}
      </fieldset>
      {!!busy && (
        <div role="status" className="alignment-message">
          {busy.startsWith("install")
            ? ui("下载并校验", "Downloading and verifying", "下載並驗證", "다운로드 및 확인", "ダウンロードして検証") + busy.slice(7)
            : busy === "sample"
              ? ui("正在对齐题目", "Matching items", "正在對齊題目", "문제 정렬 중", "問題を照合中")
              : ui("正在核对", "Checking", "正在核對", "확인 중", "確認中")}
          <button type="button" className="analysis-action" onClick={cancel}>
            {ui("停止等待", "Stop waiting", "停止等待", "대기 중지", "待機を停止")}
          </button>
        </div>
      )}
      {!!notice && (
        <p role="status" className="mt-3 text-cyan-100">
          {notice}
        </p>
      )}
      {!!error && (
        <p role="alert" className="alignment-message">{publicPackIssue(error, ui)}</p>
      )}
      <PackOutcome english={english} />
      <ImportPublicSelection
        transfer={transfer}
        comparison={comparison}
        offline={offline}
        damaged={local.damaged}
        partial={local.partial}
        beginSelection={beginSelection}
        english={english}
        installed={local.installed}
        blocked={blocked || !!busy}
        apply={(pack, lineage, seed) => {
          apply(pack, lineage, seed);
          setError("");
          setNotice(
            ui("已按原顺序复原公开题单。默认一轮，请核对模型和调用预算。", "Restored in original order. Check models and the one-round budget.", "已按原順序復原公開題單。預設一輪，請核對模型和呼叫預算。", "공개 문제를 원래 순서로 복원했습니다. 기본은 1회입니다. 모델과 호출 예산을 확인하세요.", "公開課題を元の順序に復元しました。既定は1回です。モデルと呼び出し予算を確認してください。"),
          );
        }}
      />
    </details>
  );
}
