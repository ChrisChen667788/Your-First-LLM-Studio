"use client";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import { useState, useRef, useEffect } from "react";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { PublicFileAction } from "./PublicFileAction";
import { PublicEnvironment } from "./PublicEnvironment";
import { parseEnvironment, type LocalComparison, type Environment } from "./public-environment";
import { readPublicRecipe, inspectPublicRecipe, summarizePublicRecipe, type PublicRecipe } from "./public-recipe";
import { parseUpgradePack, type UpgradePack } from "./upgrade-planner";
import { publicShards } from "./public-catalog";
async function postSelection(payload: object, signal?: AbortSignal) {
  const r = await fetch("/api/benchmarks/public-selection", {
    signal,
    method: "POST",
    headers: { "content-type": "application/json" },
    cache: "no-store",
    redirect: "error",
    body: JSON.stringify(payload),
  });
  if (!r.ok) throw new Error("Invalid public selection");
  return r.json();
}

export function ExportPublicSelection({ id, english }: { id: string; english: boolean }) {
  const ui = useInterfaceText();
  const [pending, setPending] = useState(false),
    [failed, setFailed] = useState(false);
  const [exported, setExported] = useState<{ recipe: PublicRecipe; environment: Environment } | null>(null);
  const exporting = useRef<AbortController | null>(null);
  useEffect(() => () => exporting.current?.abort(), []);
  function saveFile(value: PublicRecipe | Environment, prefix: string, fingerprint: string) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = prefix + "-" + fingerprint.slice(0, 12) + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function save(environment = false) {
    if (exporting.current) return;
    const request = new AbortController();
    exporting.current = request;
    setPending(true);
    if (environment) setExported(null);
    setFailed(false);
    try {
      if (!environment) {
        const { recipe } = readPublicRecipe((await postSelection({ action: "export", id }, request.signal)).recipe);
        request.signal.throwIfAborted();
        saveFile(recipe, "public-tasks", recipe.fingerprint);
      } else {
        const result = await postSelection({ action: "environment", id }, request.signal);
        const { recipe } = readPublicRecipe(result.recipe);
        request.signal.throwIfAborted();
        setExported({ recipe, environment: parseEnvironment(result.environment, recipe.fingerprint) });
      }
    } catch {
      if (!request.signal.aborted) setFailed(true);
    } finally {
      exporting.current = null;
      if (!request.signal.aborted) setPending(false);
    }
  }
  return (
    <div className="space-y-1 text-sm">
      <button
        type="button"
        className="text-cyan-200 underline disabled:opacity-50"
        disabled={pending}
        onClick={() => void save()}
      >
        {ui("导出公开题单编号", "Share public question IDs", "匯出公開題單編號", "공개 문제 ID 내보내기", "公開問題 ID を書き出す")}
      </button>
      <p className="text-xs text-slate-400">
        {ui("用于在另一台设备复原题序和核对答案规则。文件不含题文、答案、私题、旧错和模型设置。", "Same order and answer key checks. Excludes prompts, answers, private tasks, regressions and model settings.", "用於在其他裝置還原題序和核對答案規則。不含題文、答案、私題、舊錯和模型設定。", "다른 기기에서 순서와 정답 규칙을 확인합니다. 문제·정답·개인 자료·오답·모델 설정은 제외합니다.", "別の端末で出題順と正解の規則を確認します。本文、解答、非公開の問題、過去の誤答、モデル設定は含みません。")}
      </p>
      <p className="text-xs text-slate-400">
        {ui("文件保存至浏览器下载目录，不会自动分享。", "Files go to browser downloads. Nothing is shared automatically.", "檔案儲存至瀏覽器下載目錄，不會自動分享。", "브라우저 다운로드 폴더에 저장되며 자동으로 공유되지 않습니다.", "ブラウザーのダウンロード先に保存され、自動共有されません。")}
      </p>
      <details className="space-y-2">
        <summary className="cursor-pointer">
          {ui("可选的环境摘要", "Optional environment file", "選用的環境摘要", "환경 요약 옵션", "環境の概要（任意）")}
        </summary>
        <p>
          {ui("独立 JSON，含题单、构建及模型指纹、后端、量化、模板、上下文与预算。无地址、名称、路径、题文和原答。相同指纹可关联同一文件。", "Separate JSON with the question fingerprint, build and model fingerprints, engine, quantization, template, context and budgets. No addresses, names, paths, prompts or answers. Fingerprints can link matching files.", "獨立 JSON 包含題單、建置和模型指紋、後端、量化、範本、上下文與預算。不含位址、名稱、路徑、題文或原答。指紋可連結相同的檔案。", "별도 JSON에 목록·빌드·모델 지문, 엔진, 양자화, 템플릿, 문맥 및 예산을 포함합니다. 주소·이름·경로·문제·답변은 제외합니다. 동일한 지문으로 파일을 연결할 수 있습니다.", "別の JSON に問題一覧・ビルド・モデルの指紋、エンジン、量子化、テンプレート、コンテキスト、予算を含めます。アドレス、名前、パス、本文、回答は含みません。指紋で同一ファイルを識別できます。")}
        </p>
        <button
          type="button"
          disabled={pending}
          className="text-cyan-200 underline"
          onClick={() => void save(true)}
        >
          {ui("预览环境摘要", "Preview environment", "預覽環境摘要", "환경 요약 미리 보기", "環境の概要を確認")}
        </button>
        {exported && (
          <>
            <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-all text-xs">
              {JSON.stringify(exported.environment, null, 2)}
            </pre>
            <button
              type="button"
              className="text-cyan-200 underline"
              onClick={() => saveFile(exported.environment, "environment", exported.recipe.fingerprint)}
            >
              {ui("下载环境摘要", "Download environment JSON", "下載環境摘要", "환경 요약 다운로드", "環境の概要をダウンロード")}
            </button>
            <PublicEnvironment english={english} local={exported.environment} recipe={exported.recipe} />
          </>
        )}
      </details>
      {failed && (
        <p role="alert">
          {ui("无法核对题单，请重新安装对应版本的题库。", "Reinstall the exact public files to verify this selection.", "無法核對題單，請重新安裝對應版本的題庫。", "이 목록을 확인하려면 해당 버전의 문제를 다시 설치하세요.", "確認のため、同じ版の問題集を再インストールしてください。")}
        </p>
      )}
    </div>
  );
}

export function ImportPublicSelection({
  english,
  installed,
  blocked,
  apply,
  beginSelection,
  comparison,
  transfer,
  damaged,
  partial,
  offline,
}: {
  beginSelection: () => () => boolean;
  comparison: LocalComparison;
  transfer: Pick<
    React.ComponentProps<typeof PublicFileAction>,
    "context" | "english" | "blocked" | "onChange" | "onError"
  >;
  damaged: string[];
  partial: Record<string, number>;
  offline: boolean;
  english: boolean;
  installed: string[];
  blocked: boolean;
  apply: (pack: UpgradePack, lineage: string, seed: string) => void;
}) {
  const ui = useInterfaceText();
  const box = useRef<HTMLDetailsElement>(null);
  const verify = useRef<HTMLButtonElement>(null);
  const active = useRef<AbortController | null>(null);
  const [recipe, setRecipe] = useState<PublicRecipe | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [stopped, setStopped] = useState(false);

  function cancel() {
    if (!active.current) return;
    active.current.abort();
    active.current = null;
    setPending(false);
    setStopped(true);
  }
  useEffect(() => {
    const element = box.current;
    const parent = element?.closest("[data-public-picker]") as HTMLDetailsElement | null;
    function onToggle() {
      if (!element?.open || !parent?.open) cancel();
    }
    parent?.addEventListener("toggle", onToggle);
    element?.addEventListener("toggle", onToggle);
    return () => {
      active.current?.abort();
      parent?.removeEventListener("toggle", onToggle);
      element?.removeEventListener("toggle", onToggle);
    };
  }, []);
  async function read(file?: File) {
    if (active.current || blocked || (!recipe && !file)) return;
    const request = new AbortController();
    active.current = request;
    setFailed(false);
    setStopped(false);
    setPending(true);
    try {
      if (file) {
        if (file.size > 32768) throw Error();
        const value = inspectPublicRecipe(JSON.parse(await file.text())).recipe;
        if (!request.signal.aborted) setRecipe(value);
        return;
      }
      if (!recipe) return;
      const current = beginSelection();
      const { pack } = await postSelection({ action: "restore", recipe }, request.signal);
      if (request.signal.aborted) return;
      if (!current() || !box.current?.open || !box.current.closest<HTMLDetailsElement>("[data-public-picker]")?.open) {
        setStopped(true);
        return;
      }
      const series = "public-" + recipe.files.map(f => f.id).sort().join("+") +
        (recipe.subject ? "-" + recipe.subject : "");
      const parsed = parseUpgradePack(pack);
      if (parsed.cases.length !== recipe.items.length || recipe.items.some(([fileIndex, key], i) => {
        const rule = parsed.cases[i].choiceRule;
        return rule?.shardId !== recipe.files[fileIndex].id || rule.itemKey !== key;
      })) throw Error();
      apply(parsed, series, recipe.fingerprint.slice(0, 16));
    } catch {
      if (!request.signal.aborted) setFailed(true);
    } finally {
      if (active.current === request) {
        active.current = null;
        setPending(false);
      }
    }
  }
  const totals = recipe && summarizePublicRecipe(recipe);
  const rows = (recipe?.files ?? []).map((f) => {
    const s = publicShards.find((item) => item.id === f.id)!;
    const status =
      s.sha256 !== f.sha256
        ? "different"
        : installed.includes(s.id)
          ? "match"
          : damaged.includes(s.id)
            ? "damaged"
            : "missing";
    return { s, status, requested: f.sha256 };
  });
  const different = rows.some((r) => r.status === "different");
  const missing = rows.filter((r) => r.status === "missing" || r.status === "damaged");
  const identity = JSON.stringify([transfer.context, recipe]);
  return (
    <details ref={box} className="mt-3 space-y-2 text-slate-300">
      <summary className="cursor-pointer">
        {ui("从其他设备复原公开题单", "Restore public question IDs", "從其他裝置還原公開題單", "다른 기기에서 공개 문제 목록 복원", "別の端末から公開問題を復元")}
      </summary>
      <LocalFilePicker
        disabled={blocked || pending}
        label={ui("选择题单编号 JSON", "Choose selection JSON", "選擇題單編號 JSON", "문제 목록 ID JSON 선택", "問題一覧 ID の JSON を選択")}
        hint="≤ 32 KiB"
        accept=".json"
        onFiles={(files) => read(files[0])}
      />
      {pending && (
        <div role="status" className="alignment-message">
          {ui("正在核对题单", "Checking selection", "正在核對題單", "문제 목록 확인 중", "問題一覧を確認中")}
          <button type="button" className="analysis-action" onClick={() => {
            cancel();
            requestAnimationFrame(() => (verify.current ?? box.current?.querySelector("input"))?.focus());
          }}>
            {ui("停止等待", "Stop waiting", "停止等待", "대기 중지", "待機を停止")}
          </button>
        </div>
      )}
      {stopped && <p role="status">{ui("未选用，当前题单保持不变。", "Not applied. Your current worksheet is unchanged.",
        "未選用，目前題單維持不變。", "적용하지 않았습니다. 기존 목록을 유지합니다.", "適用していません。現在の問題一覧を保持しています。")}</p>}
      {failed && <p role="alert" className="alignment-message">
        {ui("无法复原题单，请检查分片版本和完整性。", "Cannot verify this selection. Check revisions and file integrity.",
          "無法還原題單，請檢查分片版本與完整性。", "문제 목록을 확인할 수 없습니다. 버전과 파일 무결성을 확인하세요.", "問題一覧を復元できません。版とファイルの整合性を確認してください。")}
        {recipe && ui(" 仍显示上次读取的题单。", " The previous selection is still shown.", " 仍顯示上次讀取的題單。", " 이전 목록을 표시합니다.", " 直前の一覧を表示しています。")}
      </p>}
      {recipe && totals && (
        <>
          <div className="analysis-pane public-distribution" data-recipe-summary>
            <div className="analysis-head">
              <h4 className="analysis-title"><StudioIcon name="file" size={16}/>
                {ui("题单编号核对", "Selection by ID", "題單編號核對", "문제 ID 확인", "問題 ID の照合")}
              </h4>
              <bdi dir="ltr" className="analysis-badge">{recipe.fingerprint.slice(0, 12)}</bdi>
            </div>
            <dl className="distribution-counts">
              {rows.map(({s}, i) => <div key={s.id}><dt><bdi>{s.name}</bdi></dt><dd>{totals.perLanguage[i]}</dd></div>)}
              {rows.length === 2 && <div><dt>{ui("同题对照", "Paired items", "同題對照", "동일 문제", "共通問題")}</dt><dd>{totals.paired}</dd></div>}
              <div><dt>{ui("独立来源", "Distinct sources", "獨立來源", "독립 출처", "個別の出典")}</dt><dd>{totals.sources}</dd></div>
            </dl>
            {!!totals.unmatched && <p role="status" className="analysis-badge" data-tone="warn">
              {ui(`${totals.unmatched} 题缺少另一语言版本，不可作为同题对照。`,
                totals.unmatched === 1 ? "One item lacks a translation. Exclude it from paired comparisons." : `${totals.unmatched} items lack a translation. Exclude them from paired comparisons.`,
                `${totals.unmatched} 題缺少另一語言版本，不可作為同題對照。`,
                `${totals.unmatched}개 문제는 번역본이 없어 동일 문제로 비교할 수 없습니다.`,
                `${totals.unmatched} 問は対訳がないため、同一問題として比較できません。`)}
            </p>}
            <p className="analysis-note">
              {ui(`按编号计数。选用时核对题文和顺序，两款模型一轮 ${recipe.items.length * 2} 次。`,
                `Counts use IDs. Selection checks text and order. ${recipe.items.length * 2} calls per round for two models.`,
                `按編號計數。選用時核對題文和順序，兩款模型一輪 ${recipe.items.length * 2} 次。`,
                `ID 기준입니다. 선택 시 내용과 순서를 확인합니다. 모델 2개로 한 번에 ${recipe.items.length * 2}회 호출합니다.`,
                `ID から集計。選択時に本文と順序を確認します。2モデルで1周 ${recipe.items.length * 2} 回です。`)}
            </p>
          </div>
          <div className="space-y-2 [overflow-wrap:anywhere]" data-public-recovery>
            {rows.map(({ s, status, requested }) => (
              <div key={s.id} className="space-y-1 rounded border border-white/15 p-3">
                <p className="font-semibold">
                  {s.repo} · <bdi>{s.name}</bdi> ·{" "}
                  {
                    {
                      match: ui("已匹配", "Verified locally", "已匹配", "로컬 일치", "ローカルで一致"),
                      missing: ui("缺失", "Missing", "缺失", "누락", "不足"),
                      different: ui("修订不同", "Revision mismatch", "修訂不同", "버전 불일치", "版が異なります"),
                      damaged: ui("已损坏", "Damaged", "已損壞", "손상됨", "破損"),
                    }[status]
                  }
                </p>
                <p className="text-xs">
                  {s.file} · {s.license} · {(s.bytes / 1e6).toFixed(2)} MB · {ui("修订", "Revision", "修訂", "버전", "版")}{" "}
                  <bdi dir="ltr" title={s.revision}>
                    {s.revision.slice(0, 12)}
                  </bdi>
                </p>
                <details className="text-xs">
                  <summary className="cursor-pointer">
                    {ui("核对完整修订和文件摘要", "Check full revision and file digest", "核對完整修訂與檔案摘要", "전체 버전과 파일 해시 확인", "版とファイルのハッシュをすべて確認")}
                  </summary>
                  <bdi dir="ltr">
                    {s.revision} · SHA-256 {s.sha256}
                  </bdi>
                </details>
                {status === "different" && (
                  <p className="text-xs">
                    {ui("题单要求", "Required", "題單要求", "필요", "必要な値")} SHA-256 {requested}
                    <br />
                    {ui("当前目录", "Catalog", "目前目錄", "현재 목록", "現在のカタログ")} SHA-256 {s.sha256}
                  </p>
                )}
                {!different && status !== "match" && (
                  <div className="flex flex-wrap items-center gap-3">
                    {!offline && (
                      <PublicFileAction
                        {...transfer}
                        context={identity}
                        action="install"
                        shard={s}
                        label={ui("只下载此分片", "Download just this file", "只下載此分片", "이 파일만 다운로드", "このファイルのみダウンロード")}
                      />
                    )}
                    <PublicFileAction
                      {...transfer}
                      context={identity}
                      action="import"
                      shard={s}
                      label={ui("从本机补齐原件", "Use original from disk", "從本機補齊原件", "로컬 원본 사용", "ローカルの原本を使用")}
                    />
                    {!!partial[s.id] && (
                      <p>
                        {ui("可续传字节", "Resumable bytes", "可續傳位元組", "이어서 받을 바이트", "再開可能なバイト数")} {partial[s.id]}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ))}
            {different ? (
              <p role="alert">
                {ui("请使用题单指定修订。不会改用其他版本。", "Use the exact revision. No substitutions are allowed.", "請使用題單指定修訂，不會替換版本。", "지정된 버전만 사용하세요. 다른 버전으로 대체하지 않습니다.", "指定された版を使用してください。他の版には置き換えません。")}
              </p>
            ) : (
              missing.length > 0 && (
                <p>
                  {ui("请先补齐以上文件。不会自动联网。", "Install these files above first. No downloads started.", "請先補齊以上檔案，不會自動連線。", "먼저 위 파일을 설치하세요. 자동으로 다운로드하지 않습니다.", "先に上記のファイルを用意してください。自動ダウンロードは行いません。")}{" "}
                  {ui("完整分片所需空间", "Space for full files", "完整分片所需空間", "전체 파일에 필요한 공간", "全ファイルの必要容量")}{" "}
                  {(missing.reduce((n, r) => n + r.s.bytes, 0) / 1e6).toFixed(2)} MB
                </p>
              )
            )}
            {!different && (
              <PublicEnvironment
                key={identity}
                english={english}
                recipe={recipe}
                comparison={comparison}
                observe={
                  missing.length
                    ? undefined
                    : async (value, signal) =>
                        parseEnvironment(
                          (await postSelection({ action: "local-environment", recipe, comparison: value }, signal))
                            .environment,
                          recipe.fingerprint,
                        )
                }
              />
            )}
          </div>
          {!different && !missing.length && (
            <p className="text-xs">
              {ui("选用后默认一轮，预算按两侧各答一次设置。请在保存前再次核对。", "Selecting resets the budget to one round on both sides. Check again before saving.", "選用後預設一輪，預算按雙方各答一次設定。請在儲存前再次核對。", "선택하면 두 모델에서 한 번씩 응답하도록 예산을 설정합니다. 저장 전에 확인하세요.", "選択すると両モデルで各 1 回の予算に戻ります。保存前に確認してください。")}
            </p>
          )}
          {!different && !missing.length && (
            <button
              type="button"
              className="text-cyan-200 underline"
              ref={verify}
              disabled={blocked || pending}
              onClick={() => void read()}
            >
              {ui("本机核验并选用", "Verify and select locally", "本機核驗並選用", "로컬 확인 후 선택", "ローカルで確認して選択")}
            </button>
          )}
        </>
      )}
    </details>
  );
}
