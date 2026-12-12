"use client";

import { useEffect } from "react";

// Serial, visibility-aware polling. Abort obsolete requests when the view closes.
export function useSupportPolling(load: (signal: AbortSignal, initial: boolean) => Promise<void>, enabled: boolean, interval: number, immediate = true) {
    useEffect(() => {
        if (!enabled) return;
        const controller = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        let running = false;
        let initial = immediate;
        function schedule() {
            if (!controller.signal.aborted && document.visibilityState === "visible") timer = setTimeout(run, interval);
        }
        async function run() {
            clearTimeout(timer);
            if (running || controller.signal.aborted || document.visibilityState !== "visible") return;
            running = true;
            try { await load(controller.signal, initial); }
            catch { /* Retry on the next poll without clearing existing data. */ }
            finally { running = false; initial = false; schedule(); }
        }
        function visibilityChanged() {
            clearTimeout(timer);
            if (document.visibilityState === "visible") void run();
        }
        document.addEventListener("visibilitychange", visibilityChanged);
        if (immediate) void run();
        else schedule();
        return () => {
            controller.abort();
            clearTimeout(timer);
            document.removeEventListener("visibilitychange", visibilityChanged);
        };
    }, [load, enabled, interval, immediate]);
}
