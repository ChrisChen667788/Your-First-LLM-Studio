import type { Metadata } from "next";
import releaseState from "../release-state.json";
import "@/app/globals.css";
import "@/app/studio.css";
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
      <body>
        <LocaleProvider>
          <AppNav version={releaseState.sourceVersion} />
          {children}
        </LocaleProvider>
      </body>
    </html>
  );
}
