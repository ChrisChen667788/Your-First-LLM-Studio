import type { AppLocale } from "@/lib/i18n";
import type { StudioIconName } from "./StudioIcon";

type Copy = [string, string, string, string, string];
type Destination = { path: string; icon: StudioIconName; labels: Copy; keywords: string };
export const sections: Array<{ title: Copy; items: Destination[] }> = [
  {
    title: ["工作区", "Workspace", "工作區", "작업 공간", "ワークスペース"],
    items: [
      {
        path: "/",
        icon: "home",
        labels: ["工作台", "Overview", "工作台", "개요", "概要"],
        keywords: "home start 首页",
      },
      {
        path: "/models",
        icon: "models",
        labels: ["模型库", "Models", "模型庫", "모델", "モデル"],
        keywords: "install download weights 安装 下载 权重",
      },
      {
        path: "/agent",
        icon: "chat",
        labels: ["对话", "Chat", "對話", "채팅", "チャット"],
        keywords: "agent session tools 助手 会话 工具",
      },
      {
        path: "/compare",
        icon: "compare",
        labels: ["并排对比", "Compare", "並排比較", "나란히 비교", "並べて比較"],
        keywords: "side by side 回答 对照",
      },
    ],
  },
  {
    title: ["评测", "Evaluation", "評測", "평가", "評価"],
    items: [
      {
        path: "/benchmarks/upgrade",
        icon: "upgrade",
        labels: ["换模评测", "Evaluate upgrade", "換模評測", "모델 교체 평가", "モデル切替の評価"],
        keywords: "switch retest failures lm studio ollama 复测 旧错 换模型 私题",
      },
      {
        path: "/benchmarks",
        icon: "test",
        labels: ["模型评测", "Benchmarks", "模型評測", "벤치마크", "ベンチマーク"],
        keywords: "score dataset history 数据集 评测集 答卷",
      },
      {
        path: "/benchmarks/device-check",
        icon: "device",
        labels: ["设备与并发", "Device & load", "裝置與並行", "기기 및 부하", "デバイスと負荷"],
        keywords: "speed throughput latency 压测 等待 速度",
      },
      {
        path: "/experiments",
        icon: "history",
        labels: ["实验记录", "Experiments", "實驗記錄", "실험 기록", "実験履歴"],
        keywords: "timeline review runs 日志 活动 历史",
      },
    ],
  },
  {
    title: ["开发", "Development", "開發", "개발", "開発"],
    items: [
      {
        path: "/fine-tune",
        icon: "tune",
        labels: ["模型微调", "Fine-tuning", "模型微調", "미세 조정", "微調整"],
        keywords: "train adapter mlx LoRA 训练 适配器",
      },
      {
        path: "/retrieval",
        icon: "library",
        labels: ["知识库", "Retrieval", "知識庫", "지식 베이스", "ナレッジベース"],
        keywords: "documents RAG index 知识检索 索引 文档",
      },
      {
        path: "/workflows",
        icon: "flow",
        labels: ["工作流", "Workflows", "工作流程", "워크플로", "ワークフロー"],
        keywords: "debug nodes canvas 节点 调试",
      },
    ],
  },
  {
    title: ["系统", "System", "系統", "시스템", "システム"],
    items: [
      {
        path: "/admin",
        icon: "monitor",
        labels: ["监控与设置", "Monitoring", "監控與設定", "모니터링", "モニタリング"],
        keywords: "config settings providers runtime API 配置 服务商 运行时",
      },
      {
        path: "/release",
        icon: "release",
        labels: ["发布状态", "Releases", "發佈狀態", "출시 상태", "リリース"],
        keywords: "versions 版本",
      },
    ],
  },
];
export const destinations: Destination[] = [
  ...sections.flatMap((s) => s.items),
  {
    path: "/benchmarks/upgrade/portable",
    icon: "restore",
    labels: ["恢复评测归档", "Restore archive", "還原評測封存", "기록 복원", "アーカイブを復元"],
    keywords: "import 导入 跨设备",
  },
  {
    path: "/benchmarks/upgrade?example=1",
    icon: "play",
    labels: ["查看离线示例", "View offline example", "離線範例", "오프라인 예시", "オフラインの例"],
    keywords: "demo sample 演示",
  },
  {
    path: "/benchmarks/rescue",
    icon: "test",
    labels: ["简易评测", "Basic benchmark", "簡易評測", "간편 평가", "簡易評価"],
    keywords: "rescue",
  },
  {
    path: "/agent/rescue",
    icon: "chat",
    labels: ["简易对话", "Basic chat", "簡易對話", "간편 채팅", "簡易チャット"],
    keywords: "rescue",
  },
];

export function interfaceText(locale: AppLocale) {
  const i = { "zh-CN": 0, en: 1, "zh-TW": 2, ko: 3, ja: 4 }[locale];
  return (...copy: Copy) => copy[i];
}
