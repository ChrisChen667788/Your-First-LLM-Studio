import { UpgradeStudio } from "@/features/benchmark/UpgradeStudio";

export default async function UpgradePage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  return <UpgradeStudio id={id} />;
}
