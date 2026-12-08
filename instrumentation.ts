function isMalformedRequest(error: unknown, request: unknown): boolean {
    if (!request || typeof request !== "object" || !("method" in request) || request.method !== "POST") return false;
    if (!(error instanceof Error)) return false;
    // The observed scanner uses the invalid action ID "x"; do not suppress
    // valid action IDs from stale deployments or unrelated application errors.
    if (/^Failed to find Server Action ["']x["']\./.test(error.message)) return true;
    return error instanceof TypeError && error.message === "Failed to parse body as FormData."
        && error.cause instanceof Error && error.cause.message === "no boundary found in multipart body";
}

export const onRequestError = async (error: unknown, request: unknown, context: { routePath: string }) => {
    if (process.env.NEXT_RUNTIME === "nodejs") {
        if (isMalformedRequest(error, request)) {
            console.warn("[DEV_HEALTH] Requisição malformada ignorada", { route: context.routePath });
            return;
        }
        const { recordDevAlert } = await import("@/lib/dev/health");
        await recordDevAlert({ source: context.routePath || "application", title: "Falha na aplicação", message: `Rota: ${context.routePath}` });
    }
};
