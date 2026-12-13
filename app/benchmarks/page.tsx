import { BenchmarksStudioShell } from "@/features/benchmark/BenchmarksStudioShell";

export default async function BenchmarksPage({ searchParams }: {
  searchParams: Promise<{ targetId?: string | string[] }>;
}) {
  const { targetId } = await searchParams;
  return <BenchmarksStudioShell key={String(targetId || "")} requestedTargetId={typeof targetId === "string" ? targetId : undefined} />;
}
