export const LANDING_EXPERIMENT = {
    id: "landing-ai-features-v3",
    cookie: "imenu_landing_ab_v2",
    exclusionCookie: "imenu_ab_internal",
    exposureEvent: "imenu_ab_exposure",
    registrationEvent: "imenu_ab_registration",
    windowDays: 7,
    variants: { A: "Registrar Grátis", B: "Criar Cardápio Grátis" },
    headlines: { A: ["O novo Cardápio Digital", "100% Gratuito"], B: ["Cardápio Digital Grátis", "com Inteligência Artificial"] },
} as const;

export type LandingVariant = keyof typeof LANDING_EXPERIMENT.variants;
export type LandingAssignment = { id: string; variant: LandingVariant };
export type LandingEnvironment = "production" | "preview" | "local";
export type LandingExperimentResult = {
    variant: LandingVariant; visitors: number; registrations: number;
    matureVisitors: number; matureRegistrations: number;
};

export function landingExperimentEnvironment(host: string): LandingEnvironment | null {
    if (host === "imenuapp.com.br" || host === "www.imenuapp.com.br") return "production";
    if (host === "preview.imenuapp.com.br") return "preview";
    if (host === "localhost" || host === "127.0.0.1") return "local";
    return null;
}

// Production activation requires NEXT_PUBLIC_LANDING_AB_ENABLED=true at build time.
export function landingExperimentEnabled(environment: LandingEnvironment) {
    return environment !== "production" || process.env.NEXT_PUBLIC_LANDING_AB_ENABLED === "true";
}

export function landingAssignment(id: string): LandingAssignment | null {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) return null;
    return { id, variant: parseInt(id.slice(-1), 16) % 2 === 0 ? "A" : "B" };
}

export function isLandingExperimentExcluded(cookies: string): boolean {
    return cookies.split(/;\s*/).some(cookie => cookie === LANDING_EXPERIMENT.exclusionCookie + "=1");
}

// Share the opt-out across the platform's preview and production hostnames,
// without storing personal data or affecting other analytics.
export function excludeInternalLandingTraffic(): void {
    const environment = landingExperimentEnvironment(window.location.hostname);
    if (!environment) return;
    const domain = environment === "local" ? "" : "; Domain=imenuapp.com.br";
    document.cookie = LANDING_EXPERIMENT.exclusionCookie + "=1; Path=/; Max-Age=31536000; SameSite=Lax" +
        domain + (window.location.protocol === "https:" ? "; Secure" : "");
}

export function readLandingAssignment(cookies: string): LandingAssignment | null {
    if (isLandingExperimentExcluded(cookies)) return null;
    const prefix = LANDING_EXPERIMENT.cookie + "=";
    const cookie = cookies.split(/;\s*/).find(value => value.startsWith(prefix));
    return cookie ? landingAssignment(cookie.slice(prefix.length)) : null;
}

// Resolve before rendering, retaining the same UUID and variant for returning visitors.
export function resolveLandingAssignment(host: string, cookies: string, createId: () => string): LandingAssignment | null {
    const environment = landingExperimentEnvironment(host);
    if (!environment || !landingExperimentEnabled(environment) || isLandingExperimentExcluded(cookies)) return null;
    return readLandingAssignment(cookies) ?? landingAssignment(createId());
}

export function landingExperimentProperties(assignment: LandingAssignment, environment: LandingEnvironment) {
    return {
        experiment_id: LANDING_EXPERIMENT.id, assignment_id: assignment.id,
        variant: assignment.variant, environment, $process_person_profile: false,
    };
}

export function conversionRate(visitors: number, registrations: number): number | null {
    return visitors > 0 ? registrations / visitors : null;
}
