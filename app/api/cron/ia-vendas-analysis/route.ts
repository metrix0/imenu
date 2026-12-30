import { authorizeAnalysis, processDueAnalyses } from "@/lib/ia-vendas/analysis";
import { failure } from "@/lib/ia-vendas/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Allow the initial analysis and up to two immediate retries.
export const maxDuration = 780;

export async function GET(request: Request) {
  try {
    authorizeAnalysis(request, true);
    return Response.json({ processed: await processDueAnalyses() });
  } catch (e) { return failure(e); }
}
