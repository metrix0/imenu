import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import LandingPage from "@/components/landing/LandingPage";
import LandingRevamp from "@/components/landing/LandingRevamp";
import LandingExposure from "@/components/landing/LandingExposure";
import { landingExperimentEnvironment } from "@/lib/analytics/landingExperiment";
import { resolveLandingAssignment } from "@/lib/analytics/landingExperimentServer";
import { PUBLIC_DEMO_RESTAURANT } from "@/lib/services/whatsappPublicDemo";

export default async function Page({ searchParams }: { searchParams: Promise<{ variant?: string }> }) {
    const request = await headers();
    const environment = landingExperimentEnvironment((request.get("host") ?? "").split(":")[0].toLowerCase());
    const { variant } = await searchParams;
    // Explicit previews never enroll the browser or override a production assignment.
    const preview = (environment === "local" || environment === "preview") && (variant === "A" || variant === "B") ? variant : null;
    const assignment = preview ? null : resolveLandingAssignment(environment, request.get("cookie") ?? "", randomUUID);
    return <>
        {assignment && <LandingExposure assignment={assignment} />}
        {(preview ?? assignment?.variant) === "B"
            ? <LandingRevamp exampleMenu={"/" + PUBLIC_DEMO_RESTAURANT.slug + "?origem=exemplo"} />
            : <LandingPage />}
    </>;
}
