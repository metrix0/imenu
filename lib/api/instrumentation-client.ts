type PosthogClient = typeof import("posthog-js")["default"];

let posthogPromise: Promise<PosthogClient | null> | null = null;

function sampleWebVitals(sessionId: unknown): boolean {
    if (typeof sessionId !== "string" || !sessionId) return false;

    // A stable hash keeps all measurements from each sampled session together.
    let hash = 2166136261;
    for (let index = 0; index < sessionId.length; index++) {
        hash = Math.imul(hash ^ sessionId.charCodeAt(index), 16777619);
    }
    return (hash >>> 0) / 2 ** 32 < 0.1;
}

export function getPosthog(): Promise<PosthogClient | null> {
    if (posthogPromise) return posthogPromise;

    const url = process.env.NEXT_PUBLIC_POSTHOG_HOST;
    const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;

    if (!url || !key) {
        return Promise.resolve(null);
    }

    posthogPromise = import("posthog-js")
        .then(({ default: posthog }) => {
            posthog.init(key, {
                api_host: url,
                autocapture: false,
                before_send: (event) => {
                    if (typeof window !== "undefined" && ["/motoboy", "/garcom"].includes(window.location.pathname)) return null;
                    if (
                        typeof window !== "undefined" &&
                        window.location.pathname.startsWith("/painel")
                    ) {
                        const pathname = window.location.pathname;
                        const allowedPath =
                            pathname === "/painel/mesas" ||
                            pathname === "/painel/configuracoes";
                        const allowedEvent =
                            event?.event.startsWith("qr_code_mesa_") ?? false;

                        return allowedPath && allowedEvent ? event : null;
                    }

                    if (event?.event === "$web_vitals" && !sampleWebVitals(event.properties.$session_id)) {
                        return null;
                    }

                    return event;
                },
            });
            return posthog;
        })
        .catch(() => {
            posthogPromise = null;
            return null;
        });

    return posthogPromise;
}


type LightweightPosthogProperty = string | number | boolean | null;

export function capturePosthogLightweight(
    event: string,
    distinctId: string,
    properties: Record<string, LightweightPosthogProperty> = {}
): void {
    void sendPosthogLightweight(event, distinctId, properties);
}

async function sendPosthogLightweight(
    event: string,
    distinctId: string,
    properties: Record<string, LightweightPosthogProperty> = {}
): Promise<boolean> {
    if (typeof window === "undefined") return false;

    const rawHost = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();
    const key = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();

    if (!rawHost || !key) return false;

    const host = rawHost.replace(/\/+$/, "");

    return fetch(`${host}/i/v0/e/`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
        body: JSON.stringify({
            api_key: key,
            event,
            properties: {
                distinct_id: distinctId,
                ...properties,
            },
        }),
        credentials: "omit",
        keepalive: true,
    }).then((response) => response.ok, () => false);
}

const panelVisitDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
const panelVisitDays = new Map<string, string>();

export async function capturePanelDashboardViewed(userId: string): Promise<void> {
    if (typeof window === "undefined") return;

    const storageKey = `imenu:panel-dashboard-viewed:${userId}`;
    const captureOnce = async () => {
        const day = panelVisitDate.format(new Date());
        if (panelVisitDays.get(userId) === day) return;

        let storage: Storage | undefined;
        try {
            storage = window.localStorage;
            if (storage.getItem(storageKey) === day) return;
        } catch {
            storage = undefined;
        }

        panelVisitDays.set(userId, day);
        if (!await sendPosthogLightweight("panel_dashboard_viewed", userId)) {
            if (panelVisitDays.get(userId) === day) panelVisitDays.delete(userId);
            return;
        }

        try {
            storage?.setItem(storageKey, day);
        } catch {
            // The in-memory marker still covers navigation in this tab.
        }
    };

    const locks = window.navigator.locks;
    if (locks) {
        await locks.request(storageKey, captureOnce).catch(captureOnce);
    } else {
        await captureOnce();
    }
}
