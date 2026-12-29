import { capturePosthogLightweight } from "@/lib/api/instrumentation-client";
import { supabase } from "@/lib/database/supabaseClient";
import { landingExperimentEnvironment } from "./landingExperiment";

export type SetupExit = "deferred" | "completed" | "closed";
export type SetupStage = "welcome" | "phone" | "marketing" | "bot" | "menu" | "explore";
type Action = "opened" | "started" | "step_viewed" | "phone_changed" | "phone_kept" | SetupExit;

// One activation can revisit a step. Record each milestone once, even in Strict Mode.
export function createPlusSetupTracker(restaurantId: string | null) {
    const sent = new Set<string>();
    let finished = false;
    let setupId: string;
    let owner: Promise<string | undefined> | undefined;

    function capture(action: Action, step: SetupStage) {
        const key = action + ":" + step;
        if (!restaurantId || finished || sent.has(key)) return;
        sent.add(key);
        try {
            setupId ??= crypto.randomUUID();
            owner ??= supabase.auth.getSession().then(({ data }) => data.session?.user.id);
            void owner.then(id => {
                if (id) capturePosthogLightweight("imenu_plus_setup", id, {
                    restaurant_id: restaurantId, setup_id: setupId,
                    environment: landingExperimentEnvironment(window.location.hostname),
                    action, step,
                });
            }).catch(() => {});
        } catch {
            // Analytics must never block setup or dismissal.
        }
    }

    return {
        capture,
        finish(outcome: SetupExit, step: SetupStage) {
            capture("step_viewed", step);
            capture(outcome, step);
            finished = true;
        },
    };
}
