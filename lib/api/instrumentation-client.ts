type PosthogClient = typeof import("posthog-js")["default"];

let posthogPromise: Promise<PosthogClient | null> | null = null;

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
    if (typeof window === "undefined") return;

    const rawHost = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim();
    const key = process.env.NEXT_PUBLIC_POSTHOG_KEY?.trim();

    if (!rawHost || !key) return;

    const host = rawHost.replace(/\/+$/, "");

    void fetch(`${host}/i/v0/e/`, {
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
    }).catch(() => undefined);
}
