"use client";

import { useEffect, useRef, useState, type CSSProperties, type TransitionEvent } from "react";

/** Shared placement and enter/exit transition for panel date and color pickers. */
export function useAnchoredPopover(open: boolean, setOpen: (open: boolean) => void, desktopWidth = 320, mobileWidth = 360) {
    const [mounted, setMounted] = useState(false);
    const [popupActive, setPopupActive] = useState(false);
    const [position, setPosition] = useState<CSSProperties>({ position: "fixed" });
    const trigger = useRef<HTMLButtonElement>(null);
    const popup = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (open) {
            setMounted(true);
            let secondFrame = 0;
            const frame = requestAnimationFrame(() => { secondFrame = requestAnimationFrame(() => setPopupActive(true)); });
            return () => { cancelAnimationFrame(frame); cancelAnimationFrame(secondFrame); };
        }
        setPopupActive(false);
        const timer = window.setTimeout(() => setMounted(false), 280);
        return () => window.clearTimeout(timer);
    }, [open]);
    useEffect(() => {
        if (!mounted || !open) return;
        const locate = () => {
            const rect = trigger.current?.getBoundingClientRect();
            const panel = popup.current;
            if (!rect || !panel) return;
            const margin = 12;
            const gap = 8;
            const width = Math.min(window.innerWidth >= 768 ? desktopWidth : mobileWidth, window.innerWidth - margin * 2);
            // Measure the full popup at its final width, even when already scroll-constrained.
            panel.style.width = `${width}px`;
            const naturalHeight = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
            const height = Math.min(naturalHeight, window.innerHeight - margin * 2);
            const below = Math.max(0, window.innerHeight - rect.bottom - gap - margin);
            const above = Math.max(0, rect.top - gap - margin);
            const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
            let left = clamp(rect.left, margin, window.innerWidth - width - margin);
            let top: number;
            let maxHeight = height;

            if (below >= naturalHeight) {
                top = rect.bottom + gap;
            } else if (above >= naturalHeight) {
                top = rect.top - gap - height;
            } else if (rect.left - gap - margin >= width || window.innerWidth - rect.right - gap - margin >= width) {
                left = rect.left - gap - margin >= width ? rect.left - gap - width : rect.right + gap;
                top = clamp(rect.top, margin, window.innerHeight - height - margin);
            } else {
                // Narrow screens: preserve the trigger and scroll on the roomier vertical side.
                maxHeight = Math.min(height, Math.max(above, below));
                top = above > below ? rect.top - gap - maxHeight : rect.bottom + gap;
            }
            setPosition({ position: "fixed", width, left, top, maxHeight });
        };
        const outside = (event: PointerEvent) => { if (!trigger.current?.contains(event.target as Node) && !popup.current?.contains(event.target as Node)) setOpen(false); };
        locate(); window.addEventListener("resize", locate); window.addEventListener("scroll", locate, true); document.addEventListener("pointerdown", outside);
        return () => { window.removeEventListener("resize", locate); window.removeEventListener("scroll", locate, true); document.removeEventListener("pointerdown", outside); };
    }, [mounted, open, setOpen, desktopWidth, mobileWidth]);

    const style: CSSProperties = { ...position, animation: "none", scrollbarWidth: "none", transformOrigin: "top", transition: open ? "opacity 180ms cubic-bezier(0.4, 0, 0.2, 1), scale 180ms cubic-bezier(0.4, 0, 0.2, 1)" : "opacity 180ms ease-out, scale 180ms ease-out" };
    const className = `panel-essencial panel-date-picker [&::-webkit-scrollbar]:hidden ${open && popupActive ? "scale-100 opacity-100" : "pointer-events-none scale-[0.985] opacity-0"}`;
    const onTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
        if (!open && event.target === event.currentTarget && event.propertyName === "opacity") setMounted(false);
    };
    return { mounted, trigger, popup, style, className, onTransitionEnd };
}
