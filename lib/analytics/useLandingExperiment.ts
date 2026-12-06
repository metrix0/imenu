"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { capturePosthogLightweight } from "@/lib/api/instrumentation-client";
import { LANDING_EXPERIMENT, landingExperimentEnabled, landingExperimentEnvironment,
    landingExperimentProperties, readLandingAssignment, isLandingExperimentExcluded, type LandingAssignment } from "./landingExperiment";

export function useLandingExperiment(assignment: LandingAssignment | null) {
    const eligible = useRef(false);
    const [element, setElement] = useState<HTMLElement | null>(null);
    const recorded = useRef(false);
    const attach = useCallback((node: HTMLHeadingElement | null) => setElement(node), []);
    useEffect(() => {
        eligible.current = false;
        if (!assignment) return;
        const environment = landingExperimentEnvironment(window.location.hostname);
        if (!environment || !landingExperimentEnabled(environment)) return;
        // URL fragments never reach the server. Only persist on a real landing visit,
        // not a signup confirmation callback or a prefetched server response.
        const hash = window.location.hash;
        if (hash.includes("access_token") || hash.includes("type=signup") || hash.includes("error_description")) return;
        try {
            if (isLandingExperimentExcluded(document.cookie)) return;
            const existing = readLandingAssignment(document.cookie);
            if (existing && existing.id !== assignment.id) return;
            if (!existing) {
                document.cookie = LANDING_EXPERIMENT.cookie + "=" + assignment.id +
                    "; Path=/; Max-Age=7776000; SameSite=Lax" + (window.location.protocol === "https:" ? "; Secure" : "");
            }
            eligible.current = readLandingAssignment(document.cookie)?.id === assignment.id;
        } catch { /* Storage unavailable: keep the rendered variant without attribution. */ }
    }, [assignment]);
    useEffect(() => {
        if (!assignment || !element || !eligible.current) return;
        const environment = landingExperimentEnvironment(window.location.hostname);
        if (!environment || environment === "local") return;
        let visible = false;
        const capture = () => {
            if (!visible || recorded.current || document.visibilityState !== "visible" || readLandingAssignment(document.cookie)?.id !== assignment.id) return;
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
