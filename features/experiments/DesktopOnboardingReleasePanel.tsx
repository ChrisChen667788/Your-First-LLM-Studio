"use client";

import { preferredLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import { useCallback, useEffect, useState } from "react";

type Step = {
  id: string;
  label: string;
  status: "pass" | "watch" | "blocked";
  summary: string;
};

type Payload = {
  ok: true;
  version: string;
  status: "ga-ready" | "rc-ready" | "evidence-needed";
  localRcReady: boolean;
  gaReady: boolean;
  steps: Step[];
  totals: { pass: number; watch: number; blocked: number };
  gaBlockers: string[];
};

export function DesktopOnboardingReleasePanel({ locale }: { locale: string }) {
  const ui=interfaceText(preferredLocale(locale, []));
  const [payload, setPayload] = useState<Payload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (rehearse = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/desktop/onboarding-release", {
        method: rehearse ? "POST" : "GET",
        cache: "no-store",
      });
      const body = (await response.json()) as Payload & { evidence?: Payload; error?: string };
      if (!response.ok || !body.ok) throw new Error(body.error || "Failed to load desktop release evidence.");
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load desktop release evidence.");
    } finally {
      setPending(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const names: Record<string, string> = {
    "host-diagnosis": ui("首次启动环境","First-run environment","初次啟動環境","첫 실행 환경","初回起動環境"),
    "permission-repair": ui("目录权限","Folder permissions","資料夾權限","폴더 권한","フォルダ権限"),
    "data-lifecycle": ui("数据迁移、回退与卸载","Migration, rollback and removal","資料移轉、回復與移除","데이터 이전, 롤백 및 제거","データ移行、復元、削除"),
    "background-service": ui("后台服务恢复","Service recovery","背景服務復原","백그라운드 서비스 복구","バックグラウンドサービスの復旧"),
    "update-channel": ui("签名更新与回退","Signed updates and rollback","簽署更新與回復","서명된 업데이트 및 롤백","署名付き更新と復元"),
    "desktop-package": ui("桌面安装包","Desktop package","桌面安裝套件","데스크톱 설치 파일","デスクトップパッケージ"),
    "local-chat": ui("免终端本机对话","Local chat without Terminal","免終端機本機對話","터미널 없이 로컬 대화","ターミナル不要のローカル会話"),
    "clean-profile-install": ui("新用户环境安装","Clean profile installation","全新使用者環境安裝","새 사용자 환경 설치","新規プロファイルでのインストール"),
    "apple-distribution": ui("Apple 签名与公证","Apple signing and notarization","Apple 簽署與公證","Apple 서명 및 공증","Apple 署名と公証"),
    "external-acceptance": ui("其他 Mac 与独立验收","Independent testing on another Mac","其他 Mac 與獨立驗收","다른 Mac에서 독립 검증","別の Mac での独立検証"),
  };
  const state = {
    pass:ui("通过","Passed","通過","통과","合格"),
    watch:ui("待核实","Check needed","待確認","확인 필요","要確認"),
    blocked:ui("未放行","Blocked","尚未核准","차단","未承認"),
  };
  const original=ui("原始记录","Original record","原始記錄","원본 기록","元の記録");
  return <section className="desktop-checks" aria-busy={pending}>
    <div className="desktop-check-head">
      <div>
        <h3>{ui("桌面版安装与更新检查","Desktop installation and updates","桌面版安裝與更新檢查","데스크톱 설치 및 업데이트 검사","デスクトップ版のインストールと更新")}</h3>
        <p>{ui("这里显示候选版的历史检查记录。当前安装包和另一台 Mac 需分别验证。","These checks describe a previous release candidate. Verify the installed build and other Macs separately.","此處顯示候選版的歷史記錄。目前安裝包及其他 Mac 需分別驗證。","이전 후보 버전의 검사 기록입니다. 설치된 버전과 다른 Mac은 각각 확인하세요.","過去の候補版の確認記録です。インストール済みのビルドと別の Mac は個別に検証してください。")}</p>
      </div>
      <button type="button" className="up-secondary" disabled={pending} onClick={()=>void load(true)}>
        {pending?ui("检查中…","Checking…","檢查中…","검사 중…","確認中…"):ui("运行本机演练","Run local rehearsal","執行本機演練","로컬 점검 실행","ローカルで検証")}
      </button>
    </div>
    {error&&<div role="alert" className="desktop-check-error">
      <p>{ui("无法完成检查。请确认服务状态和数据目录权限。","Check the service and data folder permissions, then retry.","無法完成檢查。請確認服務與資料夾權限。","서비스 상태와 데이터 폴더 권한을 확인한 뒤 다시 시도하세요.","サービスとデータフォルダの権限を確認し、再試行してください。")}</p>
      <button type="button" className="up-secondary" disabled={pending} onClick={()=>void load()}>{ui("重新读取","Reload","重新讀取","다시 읽기","再読み込み")}</button>
      <details><summary>{original}</summary><pre dir="auto">{error}</pre></details>
    </div>}
    {payload&&<>
      <p className="desktop-check-meta" role="status">
        {error&&ui("上次记录","Last result","上次記錄","이전 기록","前回の記録")} {payload.version} · {state.pass} {payload.totals.pass} · {state.watch} {payload.totals.watch} · {state.blocked} {payload.totals.blocked}
      </p>
      <div className="desktop-check-list">
        {payload.steps.map(step=><details key={step.id}>
          <summary><span>{names[step.id]??step.label}</span><b data-state={step.status}>{state[step.status]}</b></summary>
          <p>{original}</p><p dir="auto">{step.summary}</p>
        </details>)}
      </div>
      {!!payload.gaBlockers.length&&<details className="desktop-check-errors">
        <summary>{ui("正式分发待核事项","Open distribution checks","正式發行待確認項目","정식 배포 확인 사항","正式配布の未確認事項")} · {payload.gaBlockers.length}</summary>
        <ul>{payload.gaBlockers.map((note,i)=><li key={i} dir="auto">{note}</li>)}</ul>
      </details>}
    </>}
  </section>;
}
