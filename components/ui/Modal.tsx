"use client";

import { ReactNode, isValidElement, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { PanelIcon, iconVariants } from "@/components/ui/PanelIcon";
import { icons } from "@/lib/utils/fontawesome";
import { usePanelAppearance } from "./PanelAppearance";
import ModalCloseButton from "./ModalCloseButton";
import { X as LucideX } from "lucide-react";

let activeScrollLocks = 0;
let originalBodyOverflow = "";
let originalHtmlOverflow = "";
let originalHtmlScrollbarGutter = "";
let originalBodyWidth = "";
let originalModalScrollbarWidth = "";
let activeOverscrollLocks = 0;
let originalBodyOverscroll = "";
let originalHtmlOverscroll = "";

/** Shared, reference-counted scroll lock for centered dialogs and panel sheets. */
export function acquireModalScrollLock(preventOverscroll = false): () => void {
    if (activeScrollLocks === 0) {
        const root = document.documentElement;
        const hasStableGutter = getComputedStyle(root).scrollbarGutter.includes("stable");
        const scrollbarWidth = window.innerWidth - (hasStableGutter
            ? root.getBoundingClientRect().width
            : root.clientWidth);
        originalBodyOverflow = document.body.style.overflow;
        originalHtmlOverflow = document.documentElement.style.overflow;
        originalHtmlScrollbarGutter = root.style.scrollbarGutter;
        originalBodyWidth = document.body.style.width;
        originalModalScrollbarWidth = document.documentElement.style.getPropertyValue("--modal-scrollbar-width");
        // The existing body-width compensation replaces the reserved gutter while locked.
        if (hasStableGutter) root.style.scrollbarGutter = "auto";
        if (scrollbarWidth > 0) document.body.style.width = `calc(100% - ${scrollbarWidth}px)`;
        document.documentElement.style.setProperty("--modal-scrollbar-width", `${scrollbarWidth}px`);
        document.body.style.overflow = "hidden";
        document.documentElement.style.overflow = "hidden";
    }
    activeScrollLocks += 1;

    if (preventOverscroll) {
        if (activeOverscrollLocks === 0) {
            originalBodyOverscroll = document.body.style.overscrollBehavior;
            originalHtmlOverscroll = document.documentElement.style.overscrollBehavior;
            document.body.style.overscrollBehavior = "none";
            document.documentElement.style.overscrollBehavior = "none";
        }
        activeOverscrollLocks += 1;
    }

    let released = false;
    return () => {
        if (released) return;
        released = true;
        if (preventOverscroll && --activeOverscrollLocks === 0) {
            document.body.style.overscrollBehavior = originalBodyOverscroll;
            document.documentElement.style.overscrollBehavior = originalHtmlOverscroll;
        }
        if (--activeScrollLocks === 0) {
            document.body.style.overflow = originalBodyOverflow;
            document.documentElement.style.overflow = originalHtmlOverflow;
            document.documentElement.style.scrollbarGutter = originalHtmlScrollbarGutter;
            document.body.style.width = originalBodyWidth;
            if (originalModalScrollbarWidth) {
                document.documentElement.style.setProperty("--modal-scrollbar-width", originalModalScrollbarWidth);
            } else {
                document.documentElement.style.removeProperty("--modal-scrollbar-width");
            }
        }
    };
}

/** Keep the last committed open content until the longest exit animation has finished. */
export function useModalExitSnapshot<T>(open: boolean, value: T): T {
    const lastOpen = useRef<{ value: T } | null>(null);
    const [retaining, setRetaining] = useState(open);

    useLayoutEffect(() => {
        if (open) lastOpen.current = { value };
    }, [open, value]);

    useLayoutEffect(() => {
        if (open) {
            setRetaining(true);
            return;
        }
        if (!lastOpen.current) return;
        const timer = window.setTimeout(() => { lastOpen.current = null; setRetaining(false); }, 350);
        return () => window.clearTimeout(timer);
    }, [open]);

    return open || !retaining || !lastOpen.current ? value : lastOpen.current.value;
}

export type ModalHeight = number | `${number}dvh`;

export type DialogFocusProps = {
    /** Opt in to keyboard containment and restore focus to the opener on close. */
    dialogLabel?: string;
    /** Fixed actions rendered outside the dialog, e.g. the cart bar. */
    dialogFooter?: React.RefObject<HTMLElement | null>;
};

export function useDialogFocus(
    ref: React.RefObject<HTMLElement | null>,
    enabled: boolean,
    onClose: () => void,
    footer?: DialogFocusProps["dialogFooter"],
) {
    const close = useRef(onClose);
    useLayoutEffect(() => { close.current = onClose; }, [onClose]);

    useLayoutEffect(() => {
        const dialog = ref.current;
        if (!enabled || !dialog) return;
        const opener = document.activeElement;
        const controls = () => [dialog, footer?.current].flatMap(root => root
            ? Array.from(root.querySelectorAll<HTMLElement>(
                'button, a[href], input, textarea, select, [tabindex], [contenteditable="true"]',
            )).filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest('[inert], [aria-hidden="true"]')
                && el.getClientRects().length && getComputedStyle(el).visibility !== "hidden")
            : []);

        (controls()[0] ?? dialog).focus({ preventScroll: true });
        const handleKey = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing || (event.key !== "Tab" && event.key !== "Escape")) return;
            // A nested sheet owns its own keyboard interaction.
            const dialogs = document.querySelectorAll('[role="dialog"][aria-modal="true"]:not([inert])');
            if (dialogs[dialogs.length - 1] !== dialog) return;
            event.preventDefault();
            if (event.key === "Escape") {
                close.current();
                return;
            }
            const items = controls();
            const index = items.findIndex(el => el === document.activeElement);
            const next = event.shiftKey
                ? (index <= 0 ? items.length - 1 : index - 1)
                : (index + 1 < items.length ? index + 1 : 0);
            (items[next] ?? dialog).focus();
        };
        document.addEventListener("keydown", handleKey);
        return () => {
            document.removeEventListener("keydown", handleKey);
            if (opener instanceof HTMLElement && opener.isConnected && !opener.closest("[inert]")) {
                opener.focus({ preventScroll: true });
            }
        };
    }, [enabled, ref, footer]);
}

interface ModalProps extends DialogFocusProps {
    open: boolean;
    onClose: () => void;
    children: ReactNode;
    className?: string;
    bodyClassName?: string;
    showCloseButton?: boolean;
    fixedHeight?: boolean;
    /** Retain the hidden portal DOM for fast reopening. Default behavior is unchanged. */
    keepMounted?: boolean;
    /** Required per usage. Do not add a shared/default modal height. */
    height: ModalHeight;
}

export default function Modal({
    open,
    onClose,
    children,
    className = "",
    bodyClassName = "",
    dialogLabel,
    dialogFooter,
    showCloseButton = false,
    fixedHeight = false,
    keepMounted = false,
    height,
}: ModalProps) {
    const panel = usePanelAppearance();
    const [presence, setPresence] = useState<"unmounted" | "present" | "hidden">(open ? "present" : "unmounted");
    const closedPresence = keepMounted ? "hidden" : "unmounted";
    const [active, setActive] = useState(false);
    const releaseScrollLock = useRef<(() => void) | null>(null);
    const backdropRef = useRef<HTMLButtonElement>(null);
    const dialogRef = useRef<HTMLDivElement>(null);
    useDialogFocus(dialogRef, Boolean(dialogLabel && open && presence === "present"), onClose, dialogFooter);
    const layout = { children, className, bodyClassName, showCloseButton, fixedHeight, height };
    const lastOpenLayout = useRef(layout);
    useLayoutEffect(() => {
        if (open) lastOpenLayout.current = layout;
    }, [open, layout]);
    if (panel && !open && presence === "present") {
        ({ children, className, bodyClassName, showCloseButton, fixedHeight, height } = lastOpenLayout.current);
    }
    const requestedHeight = typeof height === "number" ? `${height}px` : height;
    const childUsesFixedPanelLayout =
        panel &&
        isValidElement<{ className?: string }>(children) &&
        typeof children.props.className === "string" &&
        children.props.className.split(/\s+/).includes("panel-complements");
    const useFixedHeight = fixedHeight || childUsesFixedPanelLayout;

    function lockPageScroll() {
        if (!releaseScrollLock.current) releaseScrollLock.current = acquireModalScrollLock();
    }

    function restorePageScroll() {
        releaseScrollLock.current?.();
        releaseScrollLock.current = null;
    }

    useEffect(() => {
        if (open) {
            setPresence("present");
            lockPageScroll();
            return;
        }

        setActive(false);
        setPresence(current => current === "present" ? current : closedPresence);
    }, [open, closedPresence]);

    useLayoutEffect(() => {
        if (open || presence !== "present") return;

        // Read the committed exit transitions on both layers, ignoring animations inside the dialog.
        const transitions = [
            ...(backdropRef.current?.getAnimations() ?? []),
            ...(dialogRef.current?.getAnimations() ?? []),
        ].filter(animation => "transitionProperty" in animation);
        let cancelled = false;
        const finishExit = () => {
            if (cancelled) return;
            setPresence(closedPresence);
            restorePageScroll();
        };

        if (transitions.length === 0) {
            finishExit();
            return;
        }
        void Promise.allSettled(transitions.map(transition => transition.finished)).then(finishExit);
        return () => { cancelled = true; };
    }, [open, presence, closedPresence]);

    useEffect(() => {
        if (keepMounted || !open || presence !== "present") return;

        setActive(false);

        let secondFrame = 0;
        const firstFrame = requestAnimationFrame(() => {
            secondFrame = requestAnimationFrame(() => setActive(true));
        });

        return () => {
            cancelAnimationFrame(firstFrame);
            if (secondFrame) cancelAnimationFrame(secondFrame);
        };
    }, [open, presence, keepMounted]);

    useEffect(() => {
        if (!open || dialogLabel) return;

        const handleEsc = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };

        window.addEventListener("keydown", handleEsc);
        return () => window.removeEventListener("keydown", handleEsc);
    }, [open, onClose, dialogLabel]);

    useEffect(
        () => () => {
            restorePageScroll();
        },
        []
    );

    if (presence === "unmounted") return null;
    const visible = open && (keepMounted || active);

    return createPortal(
        <div aria-hidden={!open} className={`${keepMounted && !open ? "pointer-events-none" : ""} ${panel ? "panel-essencial panel-modal" : ""} fixed inset-0 z-50 isolate flex min-h-[100dvh] w-screen items-center justify-center overflow-y-auto p-3 sm:p-6 ${panel ? "" : "2xl:p-8"}`}>
            {/* Backdrop blur disabled: causes major scroll FPS drops in Chrome without GPU acceleration. */}
            <button
                ref={backdropRef}
                type="button"
                aria-label="Fechar modal pelo fundo"
                onClick={open ? onClose : undefined}
                tabIndex={open ? undefined : -1}
                className={`fixed inset-0 min-h-[100dvh] w-screen ${
                    panel
                        ? "bg-[#1d1d1d]/40"
                        : "bg-black/40"
                } transition-opacity duration-200 ${
                    visible ? "opacity-100" : "opacity-0"
                }`}
            />

            <div
                ref={dialogRef}
                role="dialog"
                aria-label={dialogLabel}
                tabIndex={dialogLabel ? -1 : undefined}
                style={
                    panel
                        ? ({
                              "--modal-requested-height": requestedHeight,
                              ...(useFixedHeight ? { height: requestedHeight } : {}),
                          } as CSSProperties)
                        : { height }
                }
                inert={!open}
                aria-modal={open || undefined}
                onClick={(event: { stopPropagation(): void }) =>
                    event.stopPropagation()
                }
                className={`relative flex w-full max-w-2xl flex-col overflow-y-auto ${open ? "transition-all" : "transition-[transform,translate,scale,opacity]"} duration-200 ${panel ? "bg-white" : "bg-[var(--im-menu-surface,#fff)]"} ${
                    panel
                        ? "rounded-[10px] border panel-control-border border-[#e2e5e9] shadow-[0_20px_60px_#1d1d1d26] [scrollbar-width:thin] [&::-webkit-scrollbar]:w-1 max-h-[min(var(--modal-requested-height),calc(100dvh-24px))] sm:max-h-[min(var(--modal-requested-height),calc(100dvh-48px))]"
                        : "max-h-[92dvh] rounded-xl panel-radius-card shadow-2xl sm:max-h-[90dvh] sm:rounded-2xl 2xl:max-h-[88dvh]"
                } ${
                    visible
                        ? "translate-y-0 scale-100 opacity-100"
                        : "translate-y-3 scale-95 opacity-0"
                } ${className}`}
            >
                {panel && <ModalCloseButton onClose={onClose} />}
                {!panel && showCloseButton && (
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Fechar"
                        className="sticky top-3 z-30 -mb-12 ml-auto mr-3 mt-3 flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center text-[var(--im-menu-subtle,#9ca3af)] hover:text-[var(--im-menu-muted,#4b5563)]"
                    >
                        <PanelIcon
                            icon={iconVariants(LucideX, icons.faTimes)}
                            className="text-xl panel-type-xl"
                        />
                    </button>
                )}
                {panel ? <div className={`panel-modal-body [scrollbar-width:thin] [&::-webkit-scrollbar]:w-1 ${bodyClassName}`}>{children}</div> : children}
            </div>
        </div>,
        document.body
    );
}
