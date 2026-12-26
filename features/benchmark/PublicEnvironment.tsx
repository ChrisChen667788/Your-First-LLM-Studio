"use client";

import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useEffect, useRef, useState } from "react";
import { environmentRows, parseEnvironment, type Environment, type LocalComparison } from "./public-environment";
import type { PublicRecipe } from "./public-recipe";

function display(value: string | number | null, ui: ReturnType<typeof useInterfaceText>) {
  if (value === null) return ui("未知", "Unknown", "未知", "알 수 없음", "不明");
  if (typeof value !== "string") return value;
  if (value.length === 64) return (
    <details><summary><code>{value.slice(0, 12)}…</code></summary><bdi dir="ltr">{value}</bdi></details>
  );
  const terms: Record<string, string> = {
    calls: ui("调用次数", "Calls", "呼叫次數", "호출 수", "呼び出し回数"),
    minutes: ui("分钟", "Minutes", "分鐘", "분", "分"),
    loopback: ui("本机回环", "Loopback", "本機迴路", "로컬 루프백", "ループバック"),
    network: ui("网络地址", "Network", "網路位址", "네트워크", "ネットワーク"),
    none: ui("未配置", "None", "未設定", "없음", "なし"),
    standard: ui("标准", "Standard", "標準", "표준", "標準"),
    thinking: ui("思考", "Thinking", "思考", "추론", "思考"),
  };
  return terms[value] ?? value;
}

export function EnvironmentTable({source, local, english}: {
  source: Environment; local: Environment | null; english: boolean;
}) {
  const ui = useInterfaceText();
  const [filter, setFilter] = useState("all");
  const rows = environmentRows(source, local, english, ui);
  const groups = {
    different: ui("配置差异", "Differences", "設定差異", "차이", "相違点"),
    unknown: ui("待核实", "Unknown", "待確認", "확인 필요", "未確認"),
    same: ui("一致", "Match", "一致", "일치", "一致"),
  };
  const names = ["different", "unknown", "same"] as const;
  const current = ui("此处", "Here", "此處", "현재 환경", "この環境");
  const original = ui("原环境", "Original", "原環境", "원래 환경", "元の環境");
  const visible = local ? names.flatMap(id => rows.filter(r => r.state === id && (filter === "all" || filter === id))) : rows;
  return (
    <div className="analysis-pane public-distribution" data-environment>
      {local && <div className="analysis-head">
        <span role="status" aria-atomic="true">
          {names.map(id => groups[id] + " " + rows.filter(r => r.state === id).length).join(" · ")}
        </span>
      </div>}
      <p>
        {local ? ui(
          "题单一致。运行设置有差异或缺少记录时，只能比较整体配置。",
          "Tasks match. Missing or changed runtime settings limit the comparison to whole configurations.",
          "題單一致。執行設定有差異或缺少記錄時，只能比較整體設定。",
          "문제가 일치합니다. 실행 설정이 다르거나 기록이 없으면 전체 구성만 비교할 수 있습니다.",
          "問題一覧は一致しています。設定の違いや欠落があるときは構成全体のみ比較できます。")
          : ui("这是对方的摘要，尚未核验本机题文和顺序。", "The sender supplied this summary. Tasks and order have not been checked locally.",
            "這是對方的摘要，尚未核驗本機題文和順序。", "보낸 쪽의 요약입니다. 로컬 문제 내용과 순서는 확인 전입니다.", "送信元の概要です。この端末で本文と出題順をまだ確認していません。")}
      </p>
      {[source, local].map((env, i) => env && (
        <p key={i} className="analysis-note">
          {i ? current : original} ·{" "}
          {env.sides.map((x, j) => <span key={j}>
            {j ? " / " + ui("候选", "Candidate", "候選", "후보", "候補") : ui("当前", "Baseline", "目前", "기준", "現在")}{" "}
            {{
              planned: ui("尚未运行", "Not yet run", "尚未執行", "실행 전", "未実行"),
              "no-answers": ui("无可核实答卷", "No verified answers", "無可核實答卷", "확인된 답변 없음", "確認済み回答なし"),
              incomplete: ui("仅部分答卷", "Partial answers", "僅部分答卷", "일부 답변", "一部の回答のみ"),
              observed: ui("已收到答卷", "Observed", "已收到答卷", "응답 확인", "回答を確認済み"),
            }[x.evidence]}
          </span>)}
        </p>
      ))}
      <details key={String(!!local)} open={!local}>
        <summary>{ui("查看设置与缺项", "Inspect settings and gaps", "查看設定與缺項", "설정과 누락 항목 확인", "設定と欠落を表示")}</summary>
        {local && <label className="flex flex-wrap items-center gap-2">
          {ui("核对状态", "Comparison status", "核對狀態", "비교 상태", "照合状態")}
          <select value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="all">{ui("全部", "All", "全部", "전체", "すべて")} · {rows.length}</option>
            {names.map(id => <option key={id} value={id}>{groups[id]} · {rows.filter(r => r.state === id).length}</option>)}
          </select>
        </label>}
        {!visible.length ? <p role="status" className="analysis-note">
          {ui("没有符合条件的设置。", "No settings match.", "沒有符合條件的設定。", "해당 설정이 없습니다.", "該当する設定はありません。")}
        </p> : <table className="environment-grid">
          <thead><tr>
            <th scope="col">{ui("核对项", "Setting", "核對項", "항목", "設定項目")}</th>
            <th scope="col">{original}</th>
            {local && <th scope="col">{current}</th>}
          </tr></thead>
          <tbody>
            {visible.map(r => <tr key={r.key} data-state={local && r.state}>
              <th scope="row">{r.name}</th>
              <td>{display(r.from, ui)}</td>
              {local && <td>
                {display(r.to, ui)}
                <span className="sr-only">{groups[r.state]}</span>
                <span aria-hidden="true"> {r.state === "different" ? "≠" : r.state === "same" ? "✓" : "—"}</span>
              </td>}
            </tr>)}
          </tbody>
        </table>}
        <p className="analysis-note">
          {ui("缺失、答卷间不一致或预算单位不同的值待核实。未采集缓存和实际采样参数。指纹按完整值比对。",
            "Unknown values reflect missing or inconsistent records or incompatible budget units. Cache and sampling are unrecorded. Full fingerprints are compared.",
            "缺失、答卷間不一致或預算單位不同的值待確認。未收集快取和實際抽樣參數。指紋依完整值比對。",
            "기록 누락, 응답 간 불일치 또는 예산 단위 차이는 확인이 필요합니다. 캐시와 샘플링 정보는 없습니다. 전체 지문을 비교합니다.",
            "記録の欠落、回答間の不一致、予算単位の違いは未確認です。キャッシュとサンプリングは記録していません。指紋は全桁で照合します。")}
        </p>
      </details>
    </div>
  );
}

type Props = {
  english: boolean;
  recipe: PublicRecipe;
  comparison?: LocalComparison;
  observe?: (comparison: LocalComparison, signal: AbortSignal) => Promise<Environment>;
  local?: Environment;
};

function EnvironmentCheck({ english, source, comparison, observe, local }: Props & { source: Environment }) {
  const ui = useInterfaceText();
  const [snapshot, setSnapshot] = useState<Environment | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const checking = useRef<AbortController | null>(null);
  useEffect(() => () => checking.current?.abort(), []);
  async function check() {
    if (checking.current) {
      checking.current.abort();
      checking.current = null;
      setBusy(false);
      return;
    }
    if (!observe || !comparison) return;
    const request = new AbortController();
    checking.current = request;
    setBusy(true);
    setFailed(false);
    setSnapshot(null);
    try {
      const value = await observe(comparison, request.signal);
      if (!request.signal.aborted) setSnapshot(parseEnvironment(value, source.selection));
    } catch {
      if (!request.signal.aborted) setFailed(true);
    } finally {
      if (checking.current === request) {
        checking.current = null;
        setBusy(false);
      }
    }
  }
  const ready = comparison?.targets.length === 2 && comparison.targets.every(Boolean) &&
    comparison.targets[0] !== comparison.targets[1];
  return <>
    {observe && <div>
      <button type="button" className="analysis-action" disabled={!ready} onClick={() => void check()}>
        {busy ? ui("停止等待", "Stop waiting", "停止等待", "대기 중지", "待機を停止")
          : ui("核对所选模型和预算", "Check selected models and budget", "核對所選模型和預算", "선택한 모델과 예산 확인", "選択したモデルと予算を確認")}
      </button>
      <p className="analysis-note">
        {ui("请选择两款不同模型。只读本机文件，不下载、不推理。", "Select two different models. Checks read local files without downloads or inference.",
          "請選擇兩款不同模型。只讀本機檔案，不下載、不推理。", "서로 다른 두 모델을 선택하세요. 다운로드나 추론 없이 로컬 파일만 읽습니다.", "異なる2モデルを選択してください。端末のファイルのみ読み、ダウンロードや推論はしません。")}
      </p>
    </div>}
    {failed && <p role="alert" className="alignment-message">
      {ui("无法核对本机文件。请检查两侧模型、外置盘和预算。", "Check the selected models, drives and budget.",
        "無法核對本機檔案。請檢查雙方模型、外接磁碟與預算。", "모델, 외장 드라이브와 예산을 확인하세요.", "モデル、外付けドライブ、予算を確認してください。")}
    </p>}
    <EnvironmentTable key={snapshot ? "checked" : "sent"} source={source} local={local ?? snapshot} english={english} />
  </>;
}

export function PublicEnvironment(props: Props) {
  const ui = useInterfaceText();
  const [source, setSource] = useState<Environment | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  async function load(file: File) {
    setSource(null);
    setError(false);
    setBusy(true);
    try {
      if (file.size > 16384) throw Error();
      setSource(parseEnvironment(JSON.parse(await file.text()), props.recipe.fingerprint));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <LocalFilePicker
        disabled={busy}
        label={ui("可选 · 对照环境摘要", "Optional · Compare environment file", "選用 · 對照環境摘要", "선택 · 환경 요약 비교", "任意 · 環境の概要を比較")}
        hint="≤ 16 KiB"
        onFiles={(files) => load(files[0])}
      />
      {error && <p role="alert">{ui("摘要内容无效或属于另一份题单。", "Invalid summary or different question selection.",
        "摘要內容無效或屬於另一份題單。", "잘못된 요약이거나 다른 문제 목록입니다.", "無効な概要か、別の問題一覧です。")}</p>}
      {source && source.selection === props.recipe.fingerprint &&
        <EnvironmentCheck key={JSON.stringify([props.comparison, !!props.observe])} {...props} source={source} />}
    </div>
  );
}
