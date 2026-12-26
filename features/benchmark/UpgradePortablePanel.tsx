"use client";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { WorkspaceTransfer } from "@/components/layout/WorkspaceTransfer";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { UpgradeArtwork } from "./UpgradeArtwork";
import { PrivateEvidence } from "./ArchiveEvidence";
import { archiveCopy, archiveError } from "./upgrade-archive-copy";
import Link from "next/link";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import { UpgradeScoreBreakdown } from "./UpgradeScoreBreakdown";
import { UpgradeCallSummary } from "./UpgradeCallSummary";
import { useEffect, useRef, useState } from "react";
import { envelopeSchema, type PackageKind } from "./upgrade-portable-schema";
import type { portableView } from "./upgrade-portable-store";

type View = ReturnType<typeof portableView>;
const api = "/api/benchmarks/upgrade/portable";
const panel = "space-y-3 rounded-xl border border-white/15 bg-slate-900 p-4 text-slate-100";
const field = "rounded border border-white/20 bg-slate-950 p-2";
const button = "rounded border border-cyan-500/40 px-3 py-2 text-cyan-100 disabled:opacity-40";
const link = "text-cyan-200 underline";
const errorText = (e: unknown) => (e instanceof TypeError ? "offline" : e instanceof Error ? e.message : "invalid");
async function load(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...init, redirect: "error" });
  if ([401, 403].includes(response.status)) throw new Error("auth");
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "读取失败");
  return data;
}
function JsonDownload({ source, name, label }: { source: string; name: string; label: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(new Blob([source], { type: "application/json" }));
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [source]);
  return url ? (
    <a download={name + ".json"} className={link} href={url}>
      {label}
    </a>
  ) : null;
}
export function UpgradeExport({ sessionId, revisionId }: { sessionId: string; revisionId?: string }) {
  const ui = useInterfaceText();
  const { names } = archiveCopy(ui);
  const [kind, setKind] = useState<PackageKind>("summary");
  const [device, setDevice] = useState("unknown"),
    [include, setInclude] = useState(false);
  const [preview, setPreview] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const seq = useRef(0);
  useEffect(
    () => () => {
      seq.current++;
    },
    [],
  );
  function reset() {
    seq.current++;
    setPreview("");
    setBusy(false);
    setInclude(false);
    setError("");
  }
  async function prepare() {
    const version = ++seq.current;
    setError("");
    setPreview("");
    setBusy(true);
    try {
      const body = await load(api + "?action=export", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId, revisionId, kind, deviceClass: device, includeOriginals: include }),
      });
      if (version === seq.current) setPreview(JSON.stringify(body));
    } catch (e) {
      if (version === seq.current) setError(errorText(e));
    } finally {
      if (version === seq.current) setBusy(false);
    }
  }
  return (
    <section id="upgrade-portable-export" tabIndex={-1} className={panel}>
      <h2 className="text-lg font-semibold">
        {ui("导出本次比较", "Export comparison", "匯出本次比較", "비교 내보내기", "比較をエクスポート")}
      </h2>
      <p className="text-sm text-slate-300">
        {ui(
          "先预览，再保存到浏览器下载目录。不会自动分享。",
          "Preview first. Downloads stay in your browser’s download folder. Nothing is shared automatically.",
          "先預覽，再儲存到瀏覽器下載目錄。不會自動分享。",
          "미리보기 후 브라우저 다운로드 폴더에 저장합니다. 자동 공유되지 않습니다.",
          "プレビュー後、ブラウザのダウンロード先に保存します。自動共有はされません。",
        )}
      </p>
      <p>
        {revisionId
          ? ui(
              "使用当前选择的已保存判定版本。",
              "Exporting the selected saved decision.",
              "使用目前選取的已儲存判定。",
              "선택한 저장 판정을 내보냅니다.",
              "保存した判定の選択版を書き出します。",
            )
          : ui(
              "按原评分规则和当前投票导出。修改权重后，请先保存新版本。",
              "Uses the original criteria and current votes. Save a revision first if you changed the weights.",
              "依原評分規則和目前投票匯出。修改權重後請先儲存新版本。",
              "원래 채점 규칙과 현재 투표를 사용합니다. 가중치를 바꿨다면 새 버전을 먼저 저장하세요.",
              "元の採点ルールと現在の投票を使用します。重みの変更後は先に新版を保存してください。",
            )}
      </p>
      <label>
        {ui("导出内容", "Contents", "匯出內容", "내보낼 내용", "エクスポート内容")}{" "}
        <select
          className={field}
          value={kind}
          onChange={(e) => {
            reset();
            setKind(e.target.value as PackageKind);
          }}
        >
          {(Object.keys(names) as PackageKind[]).map((k) => (
            <option key={k} value={k}>
              {names[k]}
            </option>
          ))}
        </select>
      </label>
      {kind === "summary" && (
        <p>
          {ui(
            "仅含场景编号、判定、计数和等待时间。不含原题、回答、评语、模型名和端点。",
            "Only scenario numbers, decisions, counts and waiting times. No tasks, answers, notes, model names or endpoints.",
            "僅含場景編號、判定、計數與等候時間。不含原題、回答、評語、模型名稱與端點。",
            "시나리오 번호, 판정, 건수, 대기 시간만 포함합니다. 문제, 답변, 의견, 모델 이름, 엔드포인트는 제외합니다.",
            "シナリオ番号、判定、件数、待ち時間のみ。問題、回答、コメント、モデル名、接続先は含みません。",
          )}
        </p>
      )}
      {kind === "receipt" && (
        <>
          <p>
            {ui(
              "用例与制品使用指纹。逐行记录有效配置、设备类别、规则版本、结果和错误类别。持有相同材料的人可以对照指纹。",
              "Includes per-task scores, settings, device class, rule versions, timing and error categories. Anyone with the same material can compare fingerprints.",
              "用例與製品使用指紋。逐行記錄有效設定、裝置類別、規則版本、結果和錯誤類別。持有相同材料的人可以對照指紋。",
              "문제와 모델 파일은 지문을 사용합니다. 각 행에 유효 설정, 기기 유형, 규칙 버전, 결과와 오류 유형을 기록합니다. 같은 자료를 가진 사람은 지문을 비교할 수 있습니다.",
              "課題と成果物は識別子で記録します。各行には実際の設定、機器の種類、ルールの版、結果、エラー種別を記録します。同じ資料を持つ人は識別子を照合できます。",
            )}
          </p>
          <label>
            {ui(
              "运行设备（本人声明）",
              "Device (self-reported)",
              "執行裝置（本人聲明）",
              "실행 기기(직접 입력)",
              "実行デバイス（自己申告）",
            )}{" "}
            <select
              className={field}
              value={device}
              onChange={(e) => {
                reset();
                setDevice(e.target.value);
              }}
            >
              {Object.entries({
                unknown: ui("未知", "Unknown", "未知", "알 수 없음", "不明"),
                "apple-silicon": "Apple Silicon",
                "discrete-gpu": ui("独立 GPU", "Discrete GPU", "獨立 GPU", "외장 GPU", "単体 GPU"),
                cpu: "CPU",
                other: ui("其他", "Other", "其他", "기타", "その他"),
              }).map(([v, s]) => (
                <option key={v} value={v}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      {kind === "private" && (
        <label className="block">
          <input
            type="checkbox"
            checked={include}
            onChange={(e) => {
              reset();
              setInclude(e.target.checked);
            }}
          />{" "}
          {ui(
            "包含本次选中材料、原答、规则、配置与评语，供本人离线复判",
            "Include original tasks, answers, grading rules, settings and notes for private offline review.",
            "包含本次選中材料、原答、規則、設定與評語，供本人離線復判",
            "개인 오프라인 검토용으로 선택한 자료, 원본 답변, 규칙, 설정과 의견을 포함합니다",
            "自分でオフライン再判定するため、選択した資料、元の回答、ルール、設定、コメントを含みます",
          )}
        </label>
      )}
      <button className={button} disabled={busy || (kind === "private" && !include)} onClick={() => void prepare()}>
        {busy
          ? ui("正在生成…", "Preparing…", "正在產生…", "준비 중…", "準備中…")
          : ui("预览导出文件", "Preview export", "預覽匯出檔", "내보내기 미리보기", "書き出し内容を確認")}
      </button>
      {error && <p role="alert">{archiveError(error, ui)}</p>}
      {preview && (
        <>
          <p>
            {ui("JSON 预览", "JSON preview", "JSON 預覽", "JSON 미리보기", "JSON プレビュー")} ·{" "}
            {(new Blob([preview]).size / 1024).toFixed(1)} KiB
            {preview.length > 6000
              ? ui(
                  " · 显示前 6,000 字符",
                  " · First 6,000 characters",
                  " · 顯示前 6,000 字元",
                  " · 처음 6,000자 표시",
                  " · 先頭6,000文字を表示",
                )
              : ""}
          </p>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded bg-slate-950 p-2 text-xs">
            {preview.slice(0, 6000)}
          </pre>
          <JsonDownload
            source={preview}
            name={"Local-LLM-Lab-" + kind}
            label={ui("下载", "Download", "下載", "다운로드", "ダウンロード") + " · " + names[kind]}
          />
        </>
      )}
      <p>
        <Link href="/benchmarks/upgrade/portable" className={link}>
          {ui("打开已导出的文件", "Open an exported file", "打開已匯出的檔案", "내보낸 파일 열기", "保存したファイルを開く")}
        </Link>
      </p>
    </section>
  );
}
export function UpgradeImport() {
  const ui = useInterfaceText();
  const { locale } = useLocale();
  const { names, verdicts, savedLabel } = archiveCopy(ui);
  const [choice, setChoice] = useState<{ file: File; kind: PackageKind; digest: string } | null>(null);
  const reading = useRef(0);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const archivePicker = useRef<HTMLDivElement>(null);

  const [dragging, setDragging] = useState(false);
  async function choose(file?: File) {
    const key = ++reading.current;
    setChoice(null);
    setView(null);
    setError("");
    if (!file) return;
    try {
      if (file.size > 16 * 1024 * 1024) {
        setError("16 MiB");
        return;
      }
      const header = envelopeSchema.parse(JSON.parse(await file.text()));
      if (reading.current === key) setChoice({ file, kind: header.kind, digest: header.sha256 });
    } catch {
      if (reading.current === key) setError("invalid-file");
    }
  }
  const [archives, setArchives] = useState<string[]>([]),
    [labels, setLabels] = useState<Record<string, string>>({}),
    [view, setView] = useState<View | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (view) resultHeading.current?.focus();
  }, [view]);
  useEffect(() => {
    const c = new AbortController();
    void load(api, { signal: c.signal })
      .then((v) => {
        setArchives((prev) => [...new Set<string>([...prev, ...v.archives])]);
        setLabels((prev) => ({ ...v.labels, ...prev }));
      })
      .catch((e) => {
        if (!c.signal.aborted && !reading.current) setError(errorText(e));
      });
    return () => c.abort();
  }, []);
  async function inspect(file?: File, id?: string, readOnly = false) {
    reading.current++;
    if (id) setChoice(null);
    setError("");
    setView(null);
    setBusy(true);
    try {
      if (file && file.size > 16 * 1024 * 1024) throw new Error("文件超过 16 MiB。");
      const result: View = file
        ? await load(api + (readOnly ? "?action=inspect" : "?action=import"), {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: file,
          })
        : await load(api + "?archive=" + id);
      setView(result);
      if (readOnly) return;
      setChoice(null);
      setArchives((prev) => [...new Set([result.sha256, ...prev])]);
      if (result.archiveLabel) setLabels((prev) => ({ ...prev, [result.sha256]: result.archiveLabel }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="workbench decision up-restore p-4 sm:p-6">
      <div className="mx-auto max-w-4xl space-y-4">
        <header className="eval-heading">
          <div>
            <h1 className="decision-title">
              {ui("恢复评测归档", "Restore archive", "復原評測歸檔", "평가 보관 파일 복원", "評価アーカイブの復元")}
            </h1>
            <p>
              {ui(
                "可读取评测摘要、脱敏逐项记录或私有复跑包。",
                "Open a summary, redacted results or a private archive.",
                "可讀取評測摘要、脫敏逐項記錄或私有復跑包。",
                "평가 요약, 익명 처리된 문제별 기록 또는 개인 재실행 파일을 읽을 수 있습니다.",
                "評価概要、匿名化した項目別記録、個人用の再実行パックを読み込めます。",
              )}
            </p>
          </div>
          <Link className={link} href="/benchmarks/upgrade">
            ← {ui("换模评测", "Evaluate upgrade", "換模評測", "모델 교체 평가", "モデル切替の評価")}
          </Link>
        </header>
        <section className={panel}>
          <div
            ref={archivePicker}
            className="up-drop"
            data-dragging={dragging || undefined}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = busy ? "none" : "copy";
              if (!busy && e.dataTransfer.types.includes("Files")) setDragging(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (busy || !e.dataTransfer.files.length) return;
              if (e.dataTransfer.files.length !== 1) {
                void choose();
                setError("many");
                return;
              }
              void choose(e.dataTransfer.files[0]);
            }}
          >
            <UpgradeArtwork kind="restore" />
            <p className="font-medium" role="status">
              {dragging ? (
                ui(
                  "松开以在本机读取",
                  "Release to read locally",
                  "松開以在本機讀取",
                  "놓아서 로컬에서 읽기",
                  "ドロップしてローカルで読み込む",
                )
              ) : choice ? (
                <bdi>{choice.file.name}</bdi>
              ) : (
                ui(
                  "将评测归档拖到这里",
                  "Drop a comparison archive here",
                  "將評測歸檔拖到這裡",
                  "평가 보관 파일을 여기로 드래그하세요",
                  "評価アーカイブをここにドラッグ",
                )
              )}
            </p>
            <LocalFilePicker
              label={ui("导入本地 JSON", "Choose archive JSON", "匯入本地 JSON", "로컬 JSON 가져오기", "ローカル JSON を読み込む")}
              hint="≤ 16 MiB"
              disabled={busy}
              onFiles={(files) => void choose(files[0])}
            />
          </div>
          <p className="up-note up-local-only">
            <StudioIcon name="monitor" size={16} />
            {ui(
              "文件先在浏览器内读取。确认后才会发送到当前工作台校验，不调用模型。",
              "Files stay in the browser until you confirm. The studio checks the file without calling a model.",
              "檔案先在瀏覽器內讀取。確認後才會發送到當前工作台驗證，不呼叫模型。",
              "파일은 브라우저에서 먼저 읽습니다. 확인 후에만 검증을 위해 현재 작업 공간으로 전송하며 모델을 호출하지 않습니다.",
              "まずブラウザで読み込みます。確認後にのみ検証のため現在のワークスペースへ送信し、モデルは呼び出しません。",
            )}
          </p>
          {choice && (
            <section className="space-y-2 break-words" data-archive-confirm>
              <h2 className="font-semibold">
                {view
                  ? ui("已核验，尚未保存", "Verified, not saved", "已驗證，尚未儲存", "검증 완료, 저장 전", "確認済み、未保存")
                  : ui("确认发送范围", "Confirm destination", "確認發送範圍", "전송 범위 확인", "送信範囲を確認")}
              </h2>
              <p>
                {choice.kind === "private"
                  ? ui(
                      "私有包可能含原题、回答、规则、设置和评语。",
                      "Private archive may include original tasks, answers, rules, settings and notes.",
                      "私有包可能含原題、回答、規則、設定和評語。",
                      "개인 파일에는 문제, 답변, 규칙, 설정과 의견이 포함될 수 있습니다.",
                      "個人用パックは原題、回答、ルール、設定、コメントを含む場合があります。",
                    )
                  : choice.kind === "receipt"
                    ? ui(
                        "逐项记录含配置指纹和成绩。",
                        "Per-task records include fingerprints and results.",
                        "逐項記錄含設定指紋和成績。",
                        "문제별 기록에는 설정 지문과 점수가 포함됩니다.",
                        "項目別記録は設定の識別子と成績を含みます。",
                      )
                    : ui(
                        "摘要含判定、计数与用时。",
                        "Summary includes decisions, counts and timings.",
                        "摘要含判定、計數與用時。",
                        "요약에는 판정, 개수와 시간이 포함됩니다.",
                        "概要は判定、件数、所要時間を含みます。",
                      )}
                {view
                  ? ui(
                      " 如需保存，将再次发送完整文件至",
                      " To save, the full file will be sent again to ",
                      " 如需儲存，將再次傳送完整檔案至",
                      " 저장 시 전체 파일을 다시 보낼 대상",
                      " 保存する場合のファイル全体の再送先",
                    )
                  : ui(
                      "文件类型尚未核实，整个文件会发送至",
                      " Type not yet verified. The entire file will be sent to ",
                      "檔案類型尚未覈實，整個檔案會發送至",
                      "파일 유형이 확인되지 않았습니다. 전체 파일 전송 대상",
                      "ファイル種別は未確認です。ファイル全体の送信先",
                    )}{" "}
                <bdi dir="ltr" className="break-all">
                  {window.location.origin}
                </bdi>
              </p>
              <p className="break-all text-xs">
                {choice.digest} · {(choice.file.size / 1024).toFixed(1)} KiB
              </p>
              <div className="flex flex-wrap gap-2">
                {!view && (
                  <button className="studio-primary" disabled={busy} onClick={() => void inspect(choice.file, undefined, true)}>
                    {ui("仅查看，不保存", "View without saving", "僅檢視，不儲存", "저장하지 않고 보기", "保存せずに表示")}
                  </button>
                )}
                <button className={button} disabled={busy} onClick={() => void inspect(choice.file)}>
                  {ui(
                    "导入并保存到工作台",
                    "Save to studio",
                    "匯入並儲存到工作台",
                    "가져와 작업 공간에 저장",
                    "ワークスペースに読み込んで保存",
                  )}
                </button>
                <button
                  className={button}
                  disabled={busy}
                  onClick={() => {
                    void choose();
                    archivePicker.current?.querySelector("input")?.focus();
                  }}
                >
                  {ui("取消", "Cancel", "取消", "취소", "キャンセル")}
                </button>
              </div>
            </section>
          )}
          {archives.length > 0 && (
            <label className="up-saved">
              {ui(
                "本地已导入的归档",
                "Saved archives",
                "本地已匯入的歸檔",
                "로컬에 가져온 보관 파일",
                "ローカルに読み込んだアーカイブ",
              )}{" "}
              <select
                className={field}
                value={view?.sha256 ?? ""}
                disabled={busy}
                onChange={(e) => e.target.value && void inspect(undefined, e.target.value)}
              >
                <option value="">{ui("选择归档", "Choose archive", "選擇歸檔", "파일 선택", "アーカイブを選択")}</option>
                {archives.map((id) => (
                  <option value={id} key={id}>
                    {labels[id] && savedLabel(labels[id]) + " · "}
                    {id.slice(0, 12)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {busy && (
            <p role="status">
              {ui("正在校验并读取…", "Verifying archive…", "正在驗證並讀取…", "검증 및 읽는 중…", "確認して読み込み中…")}
            </p>
          )}
          {error && (
            <p role="alert" className="text-rose-300">
              {archiveError(error, ui)}
            </p>
          )}
        </section>
        {view && (
          <section className={panel}>
            <div className="archive-heading">
              <h2 tabIndex={-1} ref={resultHeading}>
                <StudioIcon name="shield" size={20} />
                {names[view.kind]}
              </h2>
              <span role="status">
                {choice
                  ? ui("仅预览", "Preview only", "僅預覽", "미리보기 전용", "プレビューのみ")
                  : ui("已保存到工作台", "Saved in studio", "已儲存至工作台", "저장 완료", "保存済み")}
              </span>
            </div>
            {view.kind === "private" ? (
              <>
                <p>
                  <bdi>{view.label}</bdi> · {ui("规则复判", "Rescored", "規則複核", "재채점", "再採点")} {view.rescored} ·{" "}
                  {ui("待复核", "Pending", "待複核", "검토 대기", "要確認")} {view.unavailable} ·{" "}
                  {ui("新增推理", "New inference calls", "新增推論", "추가 추론", "追加推論")} 0
                </p>
                <p>
                  {ui("请求窗口", "Requested context", "請求視窗", "요청 컨텍스트", "指定コンテキスト")}{" "}
                  {view.settings.contextWindow} · {ui("输出上限", "Output limit", "輸出上限", "출력 한도", "出力上限")}{" "}
                  {view.settings.maxTokens} · {ui("抽样种子", "Seed", "抽樣種子", "시드", "シード")} {view.seed}
                </p>
                <PrivateEvidence view={view} />
                <p className="text-sm text-slate-300">
                  {ui("旧错例", "Past failures", "舊錯例", "이전 실패", "過去の失敗")}{" "}
                  {view.taskPack.cases.filter((c) => c.previousRun.regressionId).length} ·{" "}
                  {ui("原留出题", "Original holdouts", "原保留題", "기존 검증 문제", "元の保留問題")}{" "}
                  {view.taskPack.cases.filter((c) => c.previousRun.holdout).length} ·{" "}
                  {ui(
                    "原分组仅供复核。下次换模请另备未使用的材料。",
                    "Groups are kept for review. Use fresh material for the next comparison.",
                    "原分組僅供複核。下次比較請另備未使用的資料。",
                    "기존 그룹은 검토용입니다. 다음 비교에는 새 자료를 사용하세요.",
                    "元のグループは確認用です。次回は未使用の資料をご用意ください。",
                  )}
                </p>
                <JsonDownload
                  source={JSON.stringify(view.taskPack, null, 2)}
                  name="Studio-tasks"
                  label={ui(
                    "下载本次题单以重新运行",
                    "Download tasks to rerun",
                    "下載題單以重新執行",
                    "재실행할 문제 다운로드",
                    "再実行用に問題をダウンロード",
                  )}
                />
              </>
            ) : view.kind === "receipt" ? (
              <>
                <p>
                  {ui("记录数", "Records", "記錄數", "기록 수", "記録数")} {view.data.rows.length} ·{" "}
                  {ui("轮次", "Rounds", "回合", "회차", "ラウンド")} {view.data.rounds} ·{" "}
                  {ui("自报设备", "Reported device", "自述裝置", "직접 입력한 기기", "自己申告のデバイス")}{" "}
                  {
                    {
                      "apple-silicon": "Apple Silicon",
                      "discrete-gpu": ui("独立 GPU", "Discrete GPU", "獨立 GPU", "외장 GPU", "単体 GPU"),
                      cpu: "CPU",
                      other: ui("其他", "Other", "其他", "기타", "その他"),
                      unknown: ui("未知", "Unknown", "未知", "알 수 없음", "不明"),
                    }[view.data.deviceClass]
                  }
                </p>
                {view.accounting ? (
                  <UpgradeCallSummary locale={locale} accounting={view.accounting} />
                ) : (
                  <p>
                    {ui(
                      "旧记录缺少明细，无法计算请求数和等待时间。",
                      "Request and wait totals unavailable in this older archive.",
                      "舊記錄缺少明細，無法計算請求數與等候時間。",
                      "이전 기록에는 총 요청 수와 대기 시간이 없습니다.",
                      "旧形式のためリクエスト数と待ち時間の合計は不明です。",
                    )}
                  </p>
                )}
                <p>
                  {ui(
                    "已核对两侧、轮次和文件完整性。复判请导入私有复跑包或在本机重新运行。",
                    "Both sides, rounds and file integrity checked. Import a private archive or rerun locally to review answers.",
                    "已核對雙方、回合與檔案完整性。複核請匯入私人評測封存檔或在本機重新執行。",
                    "양쪽 결과와 회차, 파일 무결성을 확인했습니다. 재판정하려면 비공개 파일을 가져오거나 다시 실행하세요.",
                    "両方の結果、ラウンド、ファイルの整合性を確認しました。再判定には非公開アーカイブを読み込むか再実行してください。",
                  )}
                </p>
                <details>
                  <summary>
                    {ui(
                      "查看逐项结果和配置指纹",
                      "Results and configuration fingerprints",
                      "檢視逐項結果與設定指紋",
                      "개별 결과 및 설정 지문",
                      "個別結果と設定の識別情報",
                    )}
                  </summary>
                  <pre className="max-h-96 overflow-auto text-xs">{JSON.stringify(view.data, null, 2)}</pre>
                </details>
              </>
            ) : (
              <>
                <p>
                  {ui(
                    "摘要不含原题和回答。独立复判需要原答及规则。",
                    "No tasks or answers in this summary. Rechecking requires original answers and rules.",
                    "摘要不含原題和回答。獨立複核需要原答與規則。",
                    "요약에는 문제와 답변이 없습니다. 재판정에는 원본 답변과 규칙이 필요합니다.",
                    "要約には問題と回答がありません。再判定には元の回答とルールが必要です。",
                  )}
                </p>
                {view.data.scenarios.map((s) => (
                  <div className="space-y-2" key={s.number}>
                    <p>
                      {ui("场景", "Scenario", "場景", "시나리오", "シナリオ")} {s.number} · {verdicts[s.verdict]} ·{" "}
                      {ui("计分配对", "Scored pairs", "計分配對", "채점 쌍", "採点ペア")} {s.scored}/{s.pairs} ·{" "}
                      {ui("独立来源", "Independent sources", "獨立來源", "독립 출처", "独立した出典")} {s.sources}
                    </p>
                    <UpgradeScoreBreakdown locale={locale} value={s.breakdown} en={!locale.startsWith("zh")} />
                    {s.accounting ? (
                      <UpgradeCallSummary locale={locale} accounting={s.accounting} />
                    ) : (
                      <p className="text-sm text-slate-400">
                        {ui(
                          "旧摘要缺少逐侧计数与等待时间，合计未知。",
                          "Totals unavailable. This older summary lacks counts and wait times for each side.",
                          "舊摘要缺少雙方計數與等候時間，合計未知。",
                          "이전 요약에는 양쪽 건수와 대기 시간이 없어 합계를 알 수 없습니다.",
                          "旧形式で各側の件数と待ち時間がないため合計は不明です。",
                        )}
                      </p>
                    )}
                  </div>
                ))}
              </>
            )}
          </section>
        )}
        <WorkspaceTransfer />
        <aside className="up-library">
          <h2>{ui("准备新的评测", "Start a new comparison", "準備新的評測", "새 평가 준비", "新しい評価の準備")}</h2>
          <p className="up-note">
            {ui(
              "题包请在「换模评测」的任务选择区导入。",
              "Import a task pack under Choose tasks in Evaluate upgrade.",
              "題包請在「換模評測」的任務選擇區匯入。",
              "모델 교체 평가의 문제 선택 영역에서 가져오세요.",
              "「モデル切替の評価」の課題選択欄で問題セットを読み込んでください。",
            )}
          </p>
          <div className="up-actions">
            <Link className={link} href="/benchmarks/upgrade#upgrade-tasks">
              <StudioIcon name="test" size={16} />
              {ui("选择任务", "Choose tasks", "選擇任務", "문제 선택", "課題を選択")}
            </Link>
            <a className={link} download href="/benchmark-packs/chinese-device-comparison.json">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                aria-hidden="true"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                stroke="currentColor"
                fill="none"
              >
                <path d="M12 3v13m-5-5 5 5 5-5M4 14v6h16v-6" />
              </svg>
              {ui(
                "下载自管端点验收题包",
                "Download Chinese endpoint test pack",
                "下載自管端點驗收題包",
                "자체 관리 엔드포인트 검증 문제 다운로드",
                "自己管理の接続先の検証セットをダウンロード",
              )}
            </a>
            <a className={link} href="/benchmark-packs/large-model-guide.md">
              <StudioIcon name="book" size={16} />
              {ui(
                "大模型与量化对照说明",
                "Large model and quantization guide",
                "大模型與量化對照說明",
                "대형 모델과 양자화 비교 안내",
                "大規模モデルと量子化の比較ガイド",
              )}
            </a>
          </div>
        </aside>
      </div>
    </main>
  );
}
