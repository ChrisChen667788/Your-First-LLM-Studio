import type { Metadata } from "next";
import releaseState from "../release-state.json";
import "@/app/globals.css";
import { AppNav } from "@/components/layout/AppNav";
import { LocaleProvider } from "@/components/layout/LocaleProvider";

export const metadata: Metadata = {
  metadataBase: new URL("https://github.com/ChrisChen667788/Your-First-LLM-Studio"),
  title: {
    default: "First LLM Studio",
    template: "%s · First LLM Studio"
  },
  description:
    "A local-first LLM studio for Apple Silicon with MLX local runtimes, remote APIs, benchmark operations, Compare Lab, replay, trace review, and runtime recovery.",
  openGraph: {
    title: "First LLM Studio",
    description:
      "A local-first LLM studio for Apple Silicon with MLX local runtimes, remote APIs, benchmark operations, Compare Lab, replay, trace review, and runtime recovery.",
    images: ["/oss-cover.png"]
  },
  twitter: {
    card: "summary_large_image",
    title: "First LLM Studio",
    description:
      "A local-first LLM studio for Apple Silicon with MLX local runtimes, remote APIs, benchmark operations, Compare Lab, replay, trace review, and runtime recovery.",
    images: ["/oss-cover.png"]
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
