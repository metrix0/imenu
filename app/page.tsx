import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import LandingPage from "@/components/landing/LandingPage";
import { resolveLandingAssignment } from "@/lib/analytics/landingExperiment";

export default async function Page() {
    const request = await headers();
    const host = (request.get("host") ?? "").split(":")[0].toLowerCase();
    const assignment = resolveLandingAssignment(host, request.get("cookie") ?? "", randomUUID);
    return <LandingPage assignment={assignment} />;
}
