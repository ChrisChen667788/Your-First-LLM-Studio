import { runCompare } from "@/features/compare/application";

export const runtime = "nodejs";

export function POST(request: Request) {
  return runCompare(request, "compare-studio");
}
