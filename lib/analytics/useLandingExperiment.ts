"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { capturePosthogLightweight } from "@/lib/api/instrumentation-client";
import { LANDING_EXPERIMENT, landingAssignment, landingExperimentEnabled, landingExperimentEnvironment,
    landingExperimentProperties, readLandingAssignment, isLandingExperimentExcluded, type LandingAssignment } from "./landingExperiment";

export function useLandingExperiment() {
    const [assignment, setAssignment] = useState<LandingAssignment | null>(null);
    const [element, setElement] = useState<HTMLElement | null>(null);
    const recorded = useRef(false);
    const attach = useCallback((node: HTMLHeadingElement | null) => setElement(node), []);
    useEffect(() => {
        const environment = landingExperimentEnvironment(window.location.hostname);
        if (!environment || !landingExperimentEnabled(environment)) return;
        // Do not assign users who only arrive on the signup confirmation callback.
        if (window.location.hash.includes("access_token") || window.location.hash.includes("type=signup")) return;
        try {
            if (isLandingExperimentExcluded(document.cookie)) return;
            let value = readLandingAssignment(document.cookie);
            if (!value) {
                value = landingAssignment(crypto.randomUUID());
                if (!value) return;
                document.cookie = LANDING_EXPERIMENT.cookie + "=" + value.id +
                    "; Path=/; Max-Age=7776000; SameSite=Lax" + (window.location.protocol === "https:" ? "; Secure" : "");
                if (readLandingAssignment(document.cookie)?.id !== value.id) return;
            }
            setAssignment(value);
        } catch { /* Storage unavailable: keep the original CTA. */ }
    }, []);
    useEffect(() => {
        if (!assignment || !element) return;
        const environment = landingExperimentEnvironment(window.location.hostname);
        if (!environment || environment === "local") return;
        let visible = false;
        const capture = () => {
            if (!visible || recorded.current || document.visibilityState !== "visible" || isLandingExperimentExcluded(document.cookie)) return;
            recorded.current = true;
            capturePosthogLightweight(LANDING_EXPERIMENT.exposureEvent, assignment.id,
                landingExperimentProperties(assignment, environment));
        };
        const observer = typeof IntersectionObserver === "undefined" ? null :
            new IntersectionObserver(entries => { visible = entries.some(entry => entry.isIntersecting); capture(); }, { threshold: 0.1 });
        if (observer) observer.observe(element);
        else { visible = true; capture(); }
        document.addEventListener("visibilitychange", capture);
        return () => { observer?.disconnect(); document.removeEventListener("visibilitychange", capture); };
    }, [assignment, element]);
    return { variant: assignment?.variant ?? "A", attach } as const;
}
