import { LANDING_EXPERIMENT, landingExperimentProperties, type LandingAssignment, type LandingEnvironment } from "./landingExperiment";

export async function recordLandingRegistration(assignment: LandingAssignment, environment: Exclude<LandingEnvironment, "local">) {
    const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim().replace(/\/+$/, "");
    const key = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();
    if (!host || !key) return;
    try {
        const response = await fetch(host + "/i/v0/e/", {
            method: "POST", headers: { "Content-Type": "application/json" },
            cache: "no-store", signal: AbortSignal.timeout(2500),
            body: JSON.stringify({ api_key: key, event: LANDING_EXPERIMENT.registrationEvent,
                properties: { distinct_id: assignment.id, ...landingExperimentProperties(assignment, environment) } }),
        });
        await response.body?.cancel();
        if (!response.ok) console.warn("[LANDING_AB] Registration capture failed:", response.status);
    } catch { console.warn("[LANDING_AB] Registration capture failed."); }
}
