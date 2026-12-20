import { NextResponse } from "next/server";
import { authorize } from "@/lib/dev/authorize";
import { runPostHogQuery } from "@/lib/analytics/posthogQuery";
import { revampEnabled } from "@/lib/analytics/landingExperimentServer";
import { LANDING_REVAMP, LANDING_EXPERIMENT, landingExperimentEnvironment, type LandingExperimentResult } from "@/lib/analytics/landingExperiment";
import { AB_TEST_HISTORY } from "@/lib/dev/abTestHistory";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
    const denied = await authorize(request);
    if (denied) return denied;
    if (new URL(request.url).searchParams.get("view") === "history") {
        return NextResponse.json({ experiments: AB_TEST_HISTORY }, { headers: { "Cache-Control": "no-store" } });
    }
    const host = (request.headers.get("host") || "").split(":")[0].toLowerCase();
    const environment = landingExperimentEnvironment(host) === "production" ? "production" : "preview";
    const revamp = new URL(request.url).searchParams.get("experiment") === "revamp";
    const id = revamp ? LANDING_REVAMP.id : LANDING_EXPERIMENT.id;
    const { exposureEvent, registrationEvent, windowDays } = LANDING_EXPERIMENT;
    const hogql = `
        SELECT variant, count() AS visitors,
            countIf(converted) AS registrations,
            countIf(exposed_at <= now() - INTERVAL ${windowDays} DAY) AS mature_visitors,
            countIf(converted AND exposed_at <= now() - INTERVAL ${windowDays} DAY) AS mature_registrations
        FROM (
            SELECT variant, exposed_at,
                has_registration AND registered_at >= exposed_at
                    AND registered_at <= exposed_at + INTERVAL ${windowDays} DAY AS converted
            FROM (
                SELECT toString(properties.variant) AS variant,
                    toString(properties.assignment_id) AS assignment_id,
                    minIf(timestamp, event = '${exposureEvent}') AS exposed_at,
                    minIf(timestamp, event = '${registrationEvent}') AS registered_at,
                    countIf(event = '${registrationEvent}') > 0 AS has_registration,
                    countIf(event = '${exposureEvent}') AS exposures
                FROM events
                WHERE timestamp >= toDateTime('2026-12-02 00:00:00', 'UTC')
                    AND event IN ('${exposureEvent}', '${registrationEvent}')
                    AND properties.experiment_id = '${id}'
                    AND properties.environment = '${environment}'
                    AND properties.variant IN ('A', 'B')
                    AND notEmpty(toString(properties.assignment_id))
                GROUP BY variant, assignment_id
                HAVING exposures > 0
            )
        ) GROUP BY variant
    `;
    try {
        const result = await runPostHogQuery(hogql);
        const rows: LandingExperimentResult[] = (["A", "B"] as const).map(variant => {
            const row = result.find(item => item[0] === variant);
            return { variant, visitors: Number(row?.[1]) || 0, registrations: Number(row?.[2]) || 0,
                matureVisitors: Number(row?.[3]) || 0, matureRegistrations: Number(row?.[4]) || 0 };
        });
        return NextResponse.json({ rows, environment, enabled: revamp && revampEnabled(environment) },
            { headers: { "Cache-Control": "no-store" } });
    } catch {
        return NextResponse.json({ error: "Não foi possível carregar os resultados do experimento." }, { status: 502 });
    }
}
