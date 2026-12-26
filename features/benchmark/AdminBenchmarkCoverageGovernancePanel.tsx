import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";

function coverageRows(t: ReturnType<typeof interfaceText>) {
  return [
    {
      id: "latency-throughput",
      label: t("首字等待、总耗时与吞吐", "First token, total time and throughput", "首字等待、總耗時與吞吐量", "첫 토큰, 총 시간 및 처리량", "初回トークン、合計時間と処理量"),
      workloads: ["latency-smoke"], publicCoverage: false, internalCoverage: true,
      note: t("沿用内部推理服务回归测试。", "Use the internal inference service regression test.", "沿用內部推論服務回歸測試。", "내부 추론 서비스 회귀 테스트를 사용합니다.", "内部の推論サービスの回帰テストを使用します。"),
    },
    {
      id: "instruction-following",
      label: t("指令与格式遵循", "Instruction and format adherence", "指令與格式遵循", "지시 및 형식 준수", "指示と書式の遵守"),
      workloads: ["instruction-following-lite", "ifeval-starter"], publicCoverage: true, internalCoverage: true,
      note: t("已包含 IFEval 示例题。", "Includes IFEval examples.", "已包含 IFEval 範例題。", "IFEval 예제 문제가 포함됩니다.", "IFEval のサンプル問題を含みます。"),
    },
    {
      id: "chinese-knowledge",
      label: t("中文知识与专业理解", "Chinese knowledge and domain understanding", "中文知識與專業理解", "중국어 지식 및 전문 분야 이해", "中国語の知識と専門分野の理解"),
      workloads: ["ceval-cs-starter", "cmmlu-cs-starter"], publicCoverage: true, internalCoverage: false,
      note: t("仍需扩大样本覆盖。", "More samples are needed.", "仍需擴大樣本涵蓋範圍。", "표본을 더 확보해야 합니다.", "サンプルの拡充が必要です。"),
    },
    {
      id: "tool-calling",
      label: t("工具调用与参数格式", "Tool calls and argument format", "工具呼叫與參數格式", "도구 호출과 인수 형식", "ツール呼び出しと引数の書式"),
      workloads: ["bfcl-starter"], publicCoverage: true, internalCoverage: true,
      note: t("尚未覆盖多步工具调用。", "Multi-step tool calls still need coverage.", "尚未涵蓋多步驟工具呼叫。", "다단계 도구 호출은 아직 포함되지 않습니다.", "複数段階のツール呼び出しは未対応です。"),
    },
    {
      id: "long-context",
      label: t("长上下文材料问答", "Long-context document questions", "長上下文資料問答", "긴 문맥의 자료 기반 질의응답", "長い文脈での資料に基づく質問応答"),
      workloads: ["longbench-starter"], publicCoverage: true, internalCoverage: false,
      note: t("可按需补充代码仓库长上下文测试。", "Consider long-context repository tasks when needed.", "可依需求補充程式碼儲存庫的長上下文測試。", "필요하면 긴 문맥의 코드 저장소 테스트를 추가하세요.", "必要に応じて長いコンテキストのリポジトリ課題を追加します。"),
    },
    {
      id: "grounded-rag",
      label: t("资料问答、引用与低置信度处理", "Grounded answers, citations and low-confidence handling", "資料問答、引用與低信心度處理", "자료 기반 답변, 인용 및 낮은 신뢰도 처리", "資料に基づく回答、引用、低信頼時の対応"),
      workloads: ["grounded-kb-qa"], publicCoverage: false, internalCoverage: true,
      note: t("可补充 CRAG 或 RAGBench。", "Consider CRAG or RAGBench.", "可補充 CRAG 或 RAGBench。", "CRAG 또는 RAGBench를 검토하세요.", "CRAG または RAGBench を検討できます。"),
    },
    {
      id: "repo-qa",
      label: t("代码仓库检索问答", "Repository questions", "程式碼儲存庫檢索問答", "코드 저장소 검색 및 질의응답", "リポジトリの検索と質問応答"),
      workloads: ["code-rag-repo-qa"], publicCoverage: false, internalCoverage: true,
      note: t("可补充 RepoBench。", "Consider RepoBench.", "可補充 RepoBench。", "RepoBench를 검토하세요.", "RepoBench を検討できます。"),
    },
    {
      id: "agent-workflow",
      label: t("智能体规划、记忆、恢复与状态保存", "Agent planning, memory, recovery and saved state", "代理程式規劃、記憶、復原與狀態儲存", "에이전트 계획, 메모리, 복구 및 상태 저장", "エージェントの計画、記憶、復元と状態保存"),
      workloads: ["agent-flow-lite"], publicCoverage: false, internalCoverage: true,
      note: t("可补充 tau-bench 或 ToolSandbox。", "Consider tau-bench or ToolSandbox.", "可補充 tau-bench 或 ToolSandbox。", "tau-bench 또는 ToolSandbox를 검토하세요.", "tau-bench または ToolSandbox を検討できます。"),
    },
    {
      id: "codegen",
      label: t("代码生成", "Code generation", "程式碼生成", "코드 생성", "コード生成"),
      workloads: ["humaneval-starter", "mbppplus-starter"], publicCoverage: true, internalCoverage: false,
      note: t("代码仓库修复可补充 SWE-bench Lite。", "Consider SWE-bench Lite for repository fixes.", "修復程式碼儲存庫可補充 SWE-bench Lite。", "저장소 수정에는 SWE-bench Lite를 검토하세요.", "リポジトリ修正には SWE-bench Lite を検討できます。"),
    },
  ];
}

export function AdminBenchmarkCoverageGovernancePanel({ locale }: { locale: AppLocale }) {
  const t = interfaceText(locale);
  const rows = coverageRows(t);
  const publicLabel = t("公开", "Public", "公開", "공개", "公開");
  const internalLabel = t("内部", "Internal", "內部", "내부", "内部");
  return (
    <details className="rounded-2xl border border-white/10 bg-black/20 px-3.5 py-3">
      <summary className="cursor-pointer text-sm font-semibold text-slate-200">
        {t("评测覆盖范围", "Benchmark coverage", "評測涵蓋範圍", "평가 범위", "評価の対象範囲")}
        <span className="ml-2 inline-block text-xs font-normal tabular-nums text-slate-400">
          {publicLabel} {rows.filter(row => row.publicCoverage).length}/{rows.length}
          {" · "}{internalLabel} {rows.filter(row => row.internalCoverage).length}/{rows.length}
        </span>
      </summary>
      <p className="mt-2 text-xs leading-5 text-slate-400">
        {t("按已有题组统计。示例题可用于检查流程，不能代表完整基准成绩。", "Counts reflect available task sets. Examples check the workflow and cannot establish full benchmark scores.", "依現有題組統計。範例題可檢查流程，無法代表完整基準成績。", "등록된 문제 묶음 기준입니다. 예제로는 평가 절차를 확인할 수 있지만 전체 벤치마크 점수를 판단할 수 없습니다.", "登録済みの問題セットを集計します。例題で手順は確認できますが、完全なベンチマークの点数は判断できません。")}
      </p>
      <ul className="mt-3 grid gap-2 xl:grid-cols-2">
        {rows.map(row => (
          <li key={row.id} className="min-w-0 space-y-2 rounded-xl border border-white/10 bg-slate-950/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-slate-100">{row.label}</h3>
              <div className="flex flex-wrap gap-1.5 text-xs">
                {row.publicCoverage && <span className="rounded-md border border-emerald-300/20 bg-emerald-400/10 px-2 py-0.5 text-emerald-100">{publicLabel}</span>}
                {row.internalCoverage && <span className="rounded-md border border-cyan-300/20 bg-cyan-400/10 px-2 py-0.5 text-cyan-100">{internalLabel}</span>}
              </div>
            </div>
            <p className="font-mono text-xs text-slate-400 [overflow-wrap:anywhere]">{row.workloads.join(" · ")}</p>
            <p className="text-xs leading-5 text-slate-300">{row.note}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}
