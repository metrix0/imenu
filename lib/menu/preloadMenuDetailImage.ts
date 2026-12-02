import { menuImageVariantUrl } from "./itemImages";

type Connection = { saveData?: boolean; effectiveType?: string; downlink?: number };
const inFlight = new Map<string, Promise<void>>();
const loaded = new Set<string>();
const pending: { url: string; resolve: () => void }[] = [];
let active = 0;

function canPreload() {
    const connection = (navigator as Navigator & { connection?: Connection }).connection;
    return !connection?.saveData && !["slow-2g", "2g", "3g"].includes(connection?.effectiveType ?? "") &&
        (connection?.downlink === undefined || connection.downlink >= 1.5);
}

function drain() {
    while (active < 2 && pending.length) {
        const job = pending.shift()!;
        if (!canPreload() || document.visibilityState === "hidden") {
            inFlight.delete(job.url);
            job.resolve();
            continue;
        }
        active++;
        const image = new window.Image();
        image.fetchPriority = "low";
        const finish = (success: boolean) => {
            image.onload = image.onerror = null;
            active--;
            inFlight.delete(job.url);
            if (success) {
                loaded.add(job.url);
                if (loaded.size > 60) loaded.delete(loaded.values().next().value!);
            }
            job.resolve();
            drain();
        };
        image.onload = () => finish(true);
        image.onerror = () => finish(false);
        image.src = job.url;
    }
}

export function preloadMenuDetailImage(url: string | null | undefined): Promise<void> {
    if (typeof window === "undefined" || !url || menuImageVariantUrl(url, 480) === url ||
        !canPreload() || loaded.has(url) || document.visibilityState === "hidden") return Promise.resolve();
    const existing = inFlight.get(url);
    if (existing) return existing;
    // Keep intent requests bounded even when a pointer moves over many items.
    if (pending.length >= 10) return Promise.resolve();
    const promise = new Promise<void>(resolve => pending.push({ url, resolve }));
    inFlight.set(url, promise);
    drain();
    return promise;
}

export function scheduleMenuDetailPreload(urls: (string | null | undefined)[]) {
    let cancelled = false;
    let timer: number | undefined;
    let idle: number | undefined;
    const candidates = [...new Set(urls)].filter(url => url && menuImageVariantUrl(url, 480) !== url).slice(0, 10);
    const run = async () => {
        for (let i = 0; i < candidates.length && !cancelled && canPreload(); i += 2) {
            if (document.visibilityState === "hidden") break;
            await Promise.all(candidates.slice(i, i + 2).map(preloadMenuDetailImage));
        }
    };
    const begin = () => {
        timer = window.setTimeout(() => {
            // Wait for the visible catalog images, not for off-screen lazy images.
            const visible = [...document.images].filter(image => {
                const bounds = image.getBoundingClientRect();
                return bounds.bottom > 0 && bounds.top < window.innerHeight && !image.complete;
            });
            if (visible.length) {
                timer = window.setTimeout(begin, 500);
                return;
            }
            if ("requestIdleCallback" in window) idle = window.requestIdleCallback(() => { if (!cancelled) void run(); });
            else if (!cancelled) void run();
        }, 1200);
    };
    if (candidates.length && canPreload()) {
        if (document.readyState === "complete") begin();
        else window.addEventListener("load", begin, { once: true });
    }
    return () => {
        cancelled = true;
        window.removeEventListener("load", begin);
        if (timer !== undefined) window.clearTimeout(timer);
        if (idle !== undefined) window.cancelIdleCallback(idle);
    };
}
