import { startAnalysis } from "@/lib/ia-vendas/analysis";

export const runtime = "nodejs";
export const maxDuration = 300;

// Legacy test alias for the same protected immediate analysis entry point.
export async function POST(request: Request) { return startAnalysis(request); }
