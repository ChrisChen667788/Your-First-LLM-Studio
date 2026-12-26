import { redirect } from "next/navigation";
import { BENCHMARK_RESCUE_PATH } from "@/features/benchmark/contracts";

export default function AdminRescuePage() {
  redirect(BENCHMARK_RESCUE_PATH);
}
