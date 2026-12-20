"use client";

import { useEffect, useRef } from "react";
import { capturePosthogLightweight } from "@/lib/api/instrumentation-client";
import {
    LANDING_REVAMP, LANDING_EXPERIMENT, landingExperimentEnvironment, landingExperimentProperties,
    readLandingAssignment, isLandingExperimentExcluded, type LandingAssignment,
} from "@/lib/analytics/landingExperiment";

export default function LandingExposure({ assignment }: { assignment: LandingAssignment }) {
    const recorded = useRef(false);
    useEffect(() => {
        const environment = landingExperimentEnvironment(window.location.hostname);
        // Fragments are invisible to the server. Never enroll a signup callback or a prefetch.
        if (!environment || /access_token|type=signup|error_description/.test(window.location.hash)) return;
        const current = () => readLandingAssignment(document.cookie, LANDING_REVAMP.cookie);
        try {
            if (isLandingExperimentExcluded(document.cookie)) return;
            if (!current()) {
                document.cookie = LANDING_REVAMP.cookie + "=" + assignment.id +
                    "; Path=/; Max-Age=7776000; SameSite=Lax" + (window.location.protocol === "https:" ? "; Secure" : "");
            }
            if (current()?.id !== assignment.id || environment === "local") return;
        } catch { return; }

        const heading = document.querySelector("h1");
        if (!heading) return;
        let visible = false;
        const capture = () => {
            if (!visible || recorded.current || document.visibilityState !== "visible" || current()?.id !== assignment.id) return;
            recorded.current = true;
            capturePosthogLightweight(LANDING_EXPERIMENT.exposureEvent, assignment.id,
                landingExperimentProperties({ ...assignment, experimentId: LANDING_REVAMP.id }, environment));
        };
        const observer = typeof IntersectionObserver === "undefined" ? null :
            new IntersectionObserver(entries => { visible = entries.some(entry => entry.isIntersecting); capture(); });
        if (observer) observer.observe(heading);
        else { visible = true; capture(); }
        document.addEventListener("visibilitychange", capture);
        return () => { observer?.disconnect(); document.removeEventListener("visibilitychange", capture); };
    }, [assignment]);
    return null;
}
