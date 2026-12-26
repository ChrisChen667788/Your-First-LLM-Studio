import type { Metadata } from "next";
import releaseState from "../release-state.json";
import "@/app/globals.css";
import "@/app/studio.css";
import "@/app/navigation.css";
import "@/app/overview.css";
import "@/app/panels.css";
import "@/app/metric-plots.css";
import "@/app/upgrade.css";
import "@/app/model-workspace.css";
import "@/app/conversations.css";
import "@/app/workflow-editor.css";
import "@/app/workspace-detail.css";
import "@/app/parameter-editor.css";
import "@/app/workspace-layout.css";
import "@/app/interaction.css";
import "@/app/analysis.css";
import "@/app/analysis-alignment.css";
import "@/app/analysis-latency.css";
import "@/app/analysis-probe.css";
import "@/app/analysis-retest.css";
import "@/app/analysis-review.css";
import "@/app/analysis-device-compare.css";
import { AppNav } from "@/components/layout/AppNav";
import { LocaleProvider } from "@/components/layout/LocaleProvider";

const shareImage = "https://raw.githubusercontent.com/ChrisChen667788/Your-First-LLM-Studio/main/public/oss-cover.png";

export const metadata: Metadata = {
  metadataBase: new URL("https://github.com/ChrisChen667788/Your-First-LLM-Studio"),
  title: {
    default: "First LLM Studio",
    template: "%s · First LLM Studio"
  },
  description:
    "Compare local models, quantization and LoRA on your own tasks. Inspect each answer and retest past failures.",
  openGraph: {
    title: "First LLM Studio",
    description:
      "Compare local models, quantization and LoRA on your own tasks. Inspect each answer and retest past failures.",
    images: [shareImage]
  },
  twitter: {
    card: "summary_large_image",
    title: "First LLM Studio",
    description:
      "Compare local models, quantization and LoRA on your own tasks. Inspect each answer and retest past failures.",
    images: [shareImage]
  }
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        {/* Apply the user's palette before paint, including in the desktop webview. */}
        <script dangerouslySetInnerHTML={{ __html: `try{var m=localStorage.getItem('studio.appearance');if(m==='light'||m==='dark')document.documentElement.dataset.appearance=m}catch{}` }}/>
      </head>
      <body>
        <LocaleProvider>
          <AppNav version={releaseState.sourceVersion}>{children}</AppNav>
        </LocaleProvider>
      </body>
    </html>
  );
}
