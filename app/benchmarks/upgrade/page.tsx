import { UpgradeStudio } from "@/features/benchmark/UpgradeStudio";
import { readUpgradeEntry } from "@/features/benchmark/upgrade-entry";

export default async function UpgradePage({ searchParams }: { searchParams: Promise<{ id?: string; reuse?: string; example?: string; from?: string; pick?: string }> }) {
  const { id, reuse, example, from, pick } = await searchParams;
  return <UpgradeStudio id={id} resume={reuse === "1"} showExample={example === "1"}
    entry={example === "1" ? undefined : readUpgradeEntry(from, pick)} />;
}
