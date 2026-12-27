"use client";
import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { UpgradePack } from "./upgrade-planner";
import { permittedRoute, privateRoute, publicSelection, restrictedTask } from "./private-scope";

type Ui = ReturnType<typeof useInterfaceText>;
export function scopeMessage(text: string, t: Ui) {
  if (text.includes("LOCAL_SCOPE_BLOCKED:ARTIFACT")) return t(
    "无法核对模型文件。请检查模型盘、Ollama 模型目录或 MLX 权重与模板，文件变更后请重新建单。",
    "Model files could not be verified. Check the disk, Ollama folder or MLX weights and template. If files changed, create a new plan.",
    "無法核對模型檔案。請檢查模型磁碟、Ollama 目錄或 MLX 權重與範本。檔案變更後請重建計畫。",
    "모델 파일을 확인할 수 없습니다. 디스크, Ollama 폴더 또는 MLX 가중치와 템플릿을 확인하세요. 파일이 바뀌면 새 계획을 만드세요.",
    "モデルファイルを確認できません。ディスク、Ollama の保存先、MLX の重みとテンプレートを確認し、変更後は計画を作り直してください。"
  );
  return text.includes("LOCAL_SCOPE_BLOCKED") ? t(
    "未能核实本机模型。请检查服务、模型版本与发送范围，再重新确认。",
    "Local execution could not be verified. Check the service, model revision and scope before confirming again.",
    "未能核實本機模型。請檢查服務、模型版本與發送範圍，再重新確認。",
    "로컬 실행을 확인할 수 없습니다. 서비스, 모델 버전과 전송 범위를 검토한 후 다시 확인하세요.",
    "ローカル実行を確認できません。サービス、モデルの版と送信範囲を見直し、再確認してください。"
  ) : text;
}
export function PrivateScopeEditor({ pack, source, onChange }: { pack: UpgradePack; source: UpgradePack; onChange: (pack: UpgradePack)=>void }) {
  const t = useInterfaceText();
  const [backup, setBackup] = useState<{draft: UpgradePack; original: UpgradePack}>();
  const rows = pack.cases.filter(row=>!row.choiceRule);
  const count = pack.cases.filter(restrictedTask).length;
  const locked = new Set(source.cases.filter(restrictedTask).map(row => row.caseId));
  const publicPack = publicSelection(pack);
  const restore = backup?.draft === pack ? backup.original : null;
  const local = t("仅本机","Local only","僅本機","이 기기만","この端末のみ");
  function change(checked: boolean, id?: string) {
    onChange({...pack,cases: pack.cases.map(row=>{
      if (row.choiceRule || locked.has(row.caseId) || (id && row.caseId !== id)) return row;
      const next = {...row};
      if (checked) next.localOnly = true;
      else delete next.localOnly;
      return next;
    })});
  }
  if (!rows.length && !restore && !count) return null;
  return <details className="setting-row min-w-0" data-private-scope>
    <summary>{t("私题发送范围","Private task destinations","私題發送範圍","개인 문제 전송 범위","個人課題の送信範囲")} · {local} {count} / {pack.cases.length}</summary>
    <div className="grid min-w-0 gap-3 text-sm">
      <p>{t("聊天题和题单原有的本机限制不可解除。任一题受限时，整批只用可核实的本机模型，含试评和重试。",
        "Chat tasks and existing local-only tasks stay local. One restricted task keeps the whole batch on verified local models, including trials and retries.",
        "聊天題和題單原有的本機限制不可解除。任一題受限時，整批只用可核實的本機模型，含試評和重試。",
        "대화 문제와 기존 로컬 전용 문제는 제한을 해제할 수 없습니다. 한 문제만 제한해도 시험과 재시도까지 전체가 확인된 로컬 모델에서 실행됩니다.",
        "会話の課題と元から端末内限定の課題の制限は解除できません。1問でも制限すると、試行や再試行も含め全問が確認済みのローカルモデルに限られます。")}</p>
      {rows.some(row=>!locked.has(row.caseId)) && <div className="flex flex-wrap gap-2">
        <button type="button" className="rounded-md border px-3 py-1.5" onClick={()=>change(true)}>{t("全部限本机","Restrict all","全部限本機","모두 제한","すべて端末内")}</button>
        <button type="button" className="rounded-md border px-3 py-1.5" onClick={()=>change(false)}>{t("解除手动限制","Clear manual restrictions","解除手動限制","수동 제한 해제","手動制限を解除")}</button>
      </div>}
      {!!rows.length && <div className="max-h-56 overflow-y-auto overscroll-contain">
        {rows.map((row,i)=><label key={row.caseId} className="flex min-h-10 items-center gap-3 border-b border-current/10 px-1 py-2">
          <input type="checkbox" disabled={locked.has(row.caseId)} checked={restrictedTask(row)}
            onChange={e=>change(e.target.checked,row.caseId)}/>
          <span className="shrink-0">{i+1} · {local}</span><bdi dir="auto" className="min-w-0 truncate">{row.prompt}</bdi>
        </label>)}
      </div>}
      {!!rows.length && publicPack && <button type="button" className="justify-self-start underline underline-offset-4" onClick={()=>{
        const draft = publicPack;
        setBackup({original:pack,draft});
        onChange(draft);
      }}>{t("单独规划公开题","Plan public tasks separately","單獨規劃公開題","공개 문제만 계획","公開課題を別に計画")} · {publicPack.cases.length}</button>}
      {restore && <button type="button" className="justify-self-start underline underline-offset-4" onClick={()=>onChange(restore)}>
        {t("恢复原题单","Restore original tasks","恢復原題單","원래 문제 복원","元の課題に戻す")}</button>}
    </div>
  </details>;
}
export function LocalDestinations({routes}: {routes: ReturnType<typeof privateRoute>[]}) {
  const t = useInterfaceText();
  const label = (route: typeof routes[number]) => route==="network"
    ? t("网络服务","Network service","網路服務","네트워크 서비스","ネットワーク")
    : route==="unknown" ? t("无法核实","Unverified","無法核實","확인 불가","確認不可")
    : route==="mlx" ? "MLX" : "Ollama";
  const blocked = !routes.every(permittedRoute);
  return <div data-local-destinations className="grid gap-1 border-l-2 border-current/40 pl-3" role="status">
    <p className="font-medium">{t("整批仅本机","Local-only batch","整批僅本機","이 기기에서만 실행","全問を端末内で実行")} · A {label(routes[0])} / B {label(routes[1])}</p>
    {blocked ? <p>{t("无法保存。请选择本机已登记版本的 Ollama 或 MLX 模型。通用接口可能转发请求。",
      "Cannot save. Select a pinned local Ollama or MLX model. Generic endpoints may forward requests.",
      "無法儲存。請選擇本機已登記版本的 Ollama 或 MLX 模型。通用介面可能轉發請求。",
      "저장할 수 없습니다. 로컬 버전이 등록된 Ollama 또는 MLX 모델을 선택하세요. 일반 서비스는 요청을 전달할 수 있습니다.",
      "保存できません。版を確認できる端末内の Ollama または MLX モデルを選択してください。汎用接続は要求を転送する場合があります。")}</p>
      : <p>{t("启动和每次发送前重新核对模型版本。","Model revisions are checked at start and before every request.","啟動和每次發送前重新核對模型版本。","시작 시와 매번 전송 전에 모델 버전을 확인합니다.","開始時と送信のたびにモデルの版を確認します。")}</p>}
  </div>;
}
