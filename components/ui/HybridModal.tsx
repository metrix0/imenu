import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Modal, { acquireModalScrollLock, useDialogFocus, useModalExitSnapshot, type DialogFocusProps } from "./Modal";
import ModalCloseButton from "./ModalCloseButton";
import { usePanelAppearance } from "./PanelAppearance";

const desktopQuery = "(min-width: 768px)";
function subscribeDesktop(callback: () => void) {
    const query = window.matchMedia(desktopQuery);
    query.addEventListener("change", callback);
    return () => query.removeEventListener("change", callback);
}
const getDesktopSnapshot = () => window.matchMedia(desktopQuery).matches;
const getServerDesktopSnapshot = () => false;

type DraggableModalProps =  React.HTMLAttributes<HTMLDivElement> & DialogFocusProps & {
    height?: number;
    handle?: boolean;
    dragRegionHeight?: number;
    open: boolean;
    onClose: () => void;
    xPadding?: boolean;
    contentClassName?: string;
    keepMounted?: boolean;
    compensateScrollbar?: boolean;
    notifyCloseImmediately?: boolean;
    mobileBackdropDuration?: 250 | 300;
    children: React.ReactNode;
};

export default function DraggableModal({
    height = 0.82,
    dialogLabel,
    dialogFooter,
    handle = true,
                                           dragRegionHeight,
                                           open,
                                           onClose,
                                           xPadding = true,
                                           contentClassName,
                                           keepMounted = false,
                                           compensateScrollbar = false,
                                           notifyCloseImmediately = false,
                                           mobileBackdropDuration = 300,
                                           children,
                                            ...props
                                       }: DraggableModalProps) {
    const panel = usePanelAppearance();
    const snapshot = useModalExitSnapshot(open, { height, handle, dragRegionHeight, xPadding, contentClassName, children, props });
    if (panel) ({ height, handle, dragRegionHeight, xPadding, contentClassName, children, props } = snapshot);
    const retainedOpen = useModalExitSnapshot(open, open);
    const useCompensatedScrollLock = panel || compensateScrollbar;
    const scrollOpen = useCompensatedScrollLock ? retainedOpen : open;
    const startY = useRef(0);
    const currentY = useRef(0);
    const closingRef = useRef(false);
    const pointerDrag = useRef<{ id: number; x: number; y: number; axis: 'x' | 'y' | null; distance: number } | null>(null);

    const [translateY, setTranslateY] = useState(1000);
    const [animating, setAnimating] = useState(false);
    const isDesktop = useSyncExternalStore(subscribeDesktop, getDesktopSnapshot, getServerDesktopSnapshot);
    const sheetRef = useRef<HTMLDivElement>(null);
    useDialogFocus(sheetRef, Boolean(dialogLabel && open && !isDesktop), onClose, dialogFooter);

    useEffect(() => {
        pointerDrag.current = null;
        if (open) {
            closingRef.current = false;
            const frame = requestAnimationFrame(() => {
                setAnimating(true);
                setTranslateY(0);
            });
            return () => cancelAnimationFrame(frame);
        } else {
            closingRef.current = true;
            setAnimating(true);
            setTranslateY(1000);
        }
    }, [open]);

    const handleStart = (clientY: number) => {
        if (closingRef.current) return;

        startY.current = clientY;
        currentY.current = 0;

        setAnimating(false);

        document.addEventListener("mousemove", onMove);
        document.addEventListener("mouseup", onEnd);
        document.addEventListener("touchmove", onMove as any, { passive: false });
        document.addEventListener("touchend", onEnd);
    };

    const onMouseStart = (e: React.MouseEvent<HTMLDivElement>) => {
        handleStart(e.clientY);
    };

    const onTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
        handleStart(e.touches[0].clientY);
    };

    const onPanelTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
        const touch = e.touches[0];
        const panelTop = e.currentTarget.getBoundingClientRect().top;

        if (touch.clientY - panelTop <= 28) {
            handleStart(touch.clientY);
        }
    };

    const onMove = (e: MouseEvent | TouchEvent) => {
        const y = "touches" in e ? e.touches[0].clientY : e.clientY;
        const diff = y - startY.current;

        if (diff > 0) {
            currentY.current = diff;
            setTranslateY(diff);
        }

        if ("cancelable" in e && e.cancelable) e.preventDefault();
    };

    const onEnd = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onEnd);
        document.removeEventListener("touchmove", onMove as any);
        document.removeEventListener("touchend", onEnd);

        if (currentY.current > 120) {
            dismiss();
        } else {
            setAnimating(true);
            setTranslateY(0);
        }
    };

    // Opt-in larger drag region: isolate pointer gestures from the legacy
    // document listeners, and never dismiss for horizontal or cancelled drags.
    const startPointerDrag = (event: React.PointerEvent<HTMLDivElement>) => {
        if (closingRef.current || !event.isPrimary || event.button !== 0) return;
        pointerDrag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, axis: null, distance: 0 };
        event.currentTarget.setPointerCapture(event.pointerId);
    };

    const movePointerDrag = (event: React.PointerEvent<HTMLDivElement>) => {
        const drag = pointerDrag.current;
        if (!drag || drag.id !== event.pointerId || closingRef.current) return;
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        if (!drag.axis) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
            drag.axis = Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
        }
        if (drag.axis !== 'y') return;
        drag.distance = Math.max(0, dy);
        setAnimating(false);
        setTranslateY(drag.distance);
    };

    const finishPointerDrag = (event: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
        const drag = pointerDrag.current;
        if (!drag || drag.id !== event.pointerId) return;
        pointerDrag.current = null;
        if (closingRef.current) return;
        if (!cancelled && drag.axis === 'y' && drag.distance > 120) {
            dismiss();
        } else {
            setAnimating(true);
            setTranslateY(0);
        }
    };

    const dismiss = () => {
        if (closingRef.current) return;

        closingRef.current = true;
        setAnimating(true);
        setTranslateY(1000);
        if (notifyCloseImmediately) onClose();
        else setTimeout(onClose, 250);
    };

    useEffect(() => {
        if (!scrollOpen || isDesktop) return;
        if (useCompensatedScrollLock) return acquireModalScrollLock(true);

        const body = document.body;
        const html = document.documentElement;
        const previousBodyOverflow = body.style.overflow;
        const previousBodyOverscroll = body.style.overscrollBehavior;
        const previousHtmlOverscroll = html.style.overscrollBehavior;

        body.style.overflow = "hidden";
        body.style.overscrollBehavior = "none";
        html.style.overscrollBehavior = "none";

        return () => {
            body.style.overflow = previousBodyOverflow;
            body.style.overscrollBehavior = previousBodyOverscroll;
            html.style.overscrollBehavior = previousHtmlOverscroll;
        };
    }, [scrollOpen, isDesktop, useCompensatedScrollLock]);

    return (
        <>{isDesktop ?
                    <Modal dialogLabel={dialogLabel} dialogFooter={dialogFooter} fixedHeight showCloseButton={panel || handle} keepMounted={keepMounted} open={open} onClose={onClose} height={`${height * 100}dvh`} className={props.className}>
                        {children}
                    </Modal>
            :
        <div
            className={`fixed inset-0 ${height <= 0.3 ? "z-[70]" : "z-[51]"} ${
                panel ? "bg-[#1d1d1d]/40" : ""
            } transition-opacity ${mobileBackdropDuration === 250 ? "duration-[250ms]" : "duration-300"} ${
                open ? "opacity-100" : "opacity-0 pointer-events-none"
            }`}
            style={{
                ...(panel ? {} : { background: "rgba(0,0,0,0.35)" }),
                overscrollBehavior: "none",
            }}
            onClick={dismiss}
            inert={!open}
        >
            <div
                {...props}
                ref={sheetRef}
                aria-label={dialogLabel ?? props["aria-label"]}
                tabIndex={dialogLabel ? -1 : props.tabIndex}
                data-ui="sheet"
                role="dialog"
                aria-modal={open || undefined}
                aria-hidden={!open}
                onClick={(e) => e.stopPropagation()}
                onTouchStart={dragRegionHeight === undefined ? onPanelTouchStart : undefined}
                className={`fixed left-0 right-0 mx-auto overflow-hidden bg-[var(--im-menu-surface,#fff)] ${
                    panel
                        ? "rounded-t-[10px] border panel-control-border border-[#e2e5e9]"
                        : "rounded-t-xl panel-radius-top"
                } ${props.className ?? ""}`}
                style={{
                    height: `${height * 100}dvh`,
                    bottom: 0,
                    transform: `translateY(${translateY}px)`,
                    transition: animating ? "transform 0.25s ease-out" : "none",
                    overscrollBehaviorY: "contain",
                    ...(props.style ?? {}),
                }}
            >
                {panel && <ModalCloseButton onClose={onClose} />}
                <div
                    data-ui="sheet-drag-region"
                    onMouseDown={dragRegionHeight === undefined ? onMouseStart : undefined}
                    onTouchStart={dragRegionHeight === undefined ? (e) => {
                        e.stopPropagation();
                        onTouchStart(e);
                    } : undefined}
                    onPointerDown={dragRegionHeight !== undefined ? startPointerDrag : undefined}
                    onPointerMove={dragRegionHeight !== undefined ? movePointerDrag : undefined}
                    onPointerUp={dragRegionHeight !== undefined ? event => finishPointerDrag(event) : undefined}
                    onPointerCancel={dragRegionHeight !== undefined ? event => finishPointerDrag(event, true) : undefined}
                    onLostPointerCapture={dragRegionHeight !== undefined ? event => finishPointerDrag(event, true) : undefined}
                    className="absolute left-0 top-0 w-full"
                    style={{
                        height: dragRegionHeight ?? 28,
                        zIndex: 30,
                        cursor: "grab",
                        touchAction: "none",
                    }}
                />

                {handle && (
                    <div className="w-full flex justify-center py-3">
                        <div className="w-12 h-1.5 bg-[var(--im-menu-raised,#d1d5db)] rounded-full" />
                    </div>
                )}

                <div
                    className={`overflow-y-auto h-full pb-32 ${
                        panel ? "[scrollbar-width:thin] [&::-webkit-scrollbar]:w-1" : ""
                    } ${xPadding ? "px-4" : ""} ${contentClassName ?? ""}`}
                    style={{ overscrollBehaviorY: "contain" }}
                >
                    {children}
                </div>
            </div>
        </div>}</>
    );
}
