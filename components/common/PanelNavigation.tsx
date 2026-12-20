"use client";

import { useEffect, useRef, useState, type ReactNode, type MouseEvent } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { ArrowRight, TriangleAlert, PanelLeftClose, PanelLeftOpen, Menu as LucideMenu, X as LucideX, Crown as LucideCrown } from "lucide-react";

import { PanelIcon, type PanelIconSource } from "@/components/ui/PanelIcon";
import { CollapsibleContent } from "@/components/ui/CollapsibleSection";
import Badge from "@/components/ui/Badge";
import { PageSaveStatusProvider } from "@/components/ui/SaveStatus";
import "@/app/painel/mobile.css";


type PanelMenuSection = { label: string; id: string };

export type PanelMenuItem =
    | { type: "divider" }
    | { label: string; icon: PanelIconSource; href: string; sections?: PanelMenuSection[]; openInNewTab?: boolean; isNew?: boolean; pill?: string; notification?: string; notificationTitle?: string; type?: undefined };

type FooterAction = { label: string; icon: PanelIconSource; onClick: () => void; disabled?: boolean; error?: string };
type RenewalNotice = { days: number; href: string };

function renewalCountdown(days: number): string {
    if (days === 0) return "Vence hoje";
    return `Vence em ${days} ${days === 1 ? "dia" : "dias"}`;
}

function RenewalFooter({ notice, expanded = true, mobile = false }: {
    notice: RenewalNotice;
    expanded?: boolean;
    mobile?: boolean;
}) {
    const countdown = renewalCountdown(notice.days);
    const label = `Renovar iMenu Plus. ${countdown}.`;
    return (
        <div className={`shrink-0 border-t border-gray-200 panel-border-standard p-2.5 ${mobile ? "pb-[max(10px,env(safe-area-inset-bottom))]" : ""}`}>
            <a
                href={notice.href}
                aria-label={label}
                title={!expanded ? label : undefined}
                className={`group flex min-h-11 overflow-hidden rounded-lg border border-[color:color-mix(in_srgb,var(--im-menu-warning-text,#7b4d00)_22%,transparent)] bg-[var(--im-menu-warning-bg,#fff8eb)] text-[var(--im-menu-warning-text,#7b4d00)] transition-colors hover:border-current focus-visible:outline-2 focus-visible:outline-offset-2 ${expanded ? "items-start gap-2 px-2.5 py-2.5" : "items-center justify-center"}`}
            >
                <PanelIcon icon={TriangleAlert} iconSize={17} className={`shrink-0 ${expanded ? "mt-px" : ""}`} aria-hidden="true" />
                {expanded && (
                    <span className="min-w-0 flex-1 whitespace-nowrap leading-tight">
                        <span className="block text-[13px] font-medium panel-weight-medium group-hover:underline group-hover:underline-offset-2">Renovar iMenu Plus</span>
                        <span className="mt-1 flex items-center justify-between text-xs panel-type-xs">
                            {countdown}
                            <PanelIcon icon={ArrowRight} iconSize={14} className="shrink-0" aria-hidden="true" />
                        </span>
                    </span>
                )}
            </a>
        </div>
    );
}

function isInsideHorizontalScroller(target: EventTarget | null, boundary: HTMLElement) {
    let element = target instanceof Element ? target : null;

    while (element && element !== boundary) {
        if (element instanceof HTMLElement) {
            const overflowX = window.getComputedStyle(element).overflowX;
            const isHorizontalScroller =
                element.scrollWidth > element.clientWidth &&
                (overflowX === "auto" ||
                    overflowX === "scroll" ||
                    overflowX === "overlay");

            if (isHorizontalScroller) return true;
        }

        element = element.parentElement;
    }

    return false;
}

export default function PanelNavigation({ children, base, menuItems, onNavigate, status, collapsedStatus, headerAction, footerAction, overlay, collapsePath, hasPlus, renewalNotice, contentAs = "main" }: {
    children: ReactNode;
    base: string;
    menuItems: PanelMenuItem[];
    onNavigate?: (item: Exclude<PanelMenuItem, { type: "divider" }>) => void;
    status?: ReactNode;
    collapsedStatus?: ReactNode;
    headerAction?: ReactNode;
    footerAction?: FooterAction;
    overlay?: ReactNode;
    collapsePath?: string;
    hasPlus?: boolean;
    renewalNotice?: RenewalNotice;
    contentAs?: "main" | "div";
}) {
    const pathname = usePathname();
    const [expanded, setExpanded] = useState(true);
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
    const [expandedSectionHref, setExpandedSectionHref] = useState<string | null>(null);
    const sectionScrollTimerRef = useRef<number | null>(null);
    const [activeSection, setActiveSection] = useState("");
    const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
    const menuButtonRef = useRef<HTMLButtonElement>(null);
    const mobileSidebarRef = useRef<HTMLElement>(null);
    const Content = contentAs;
    const trackPanelTabOpen = (item: Exclude<PanelMenuItem, { type: "divider" }>) => {
        if (!item.openInNewTab) onNavigate?.(item);
    };
    const isItemActive = (item: Exclude<PanelMenuItem, { type: "divider" }>) =>
        !item.openInNewTab && (item.href === base || item.href === `${base}/`
            ? pathname === base || pathname === `${base}/`
            : pathname?.startsWith(item.href));

    const activeItem = menuItems.find(item => item.type !== "divider" && isItemActive(item));
    const sectionIds = activeItem?.type !== "divider" ? activeItem?.sections?.map(section => section.id).join(" ") || "" : "";

    const activeSectionHref = activeItem?.type !== "divider" ? activeItem?.href : undefined;
    useEffect(() => {
        setExpandedSectionHref(sectionIds ? activeSectionHref ?? null : null);
    }, [activeSectionHref, sectionIds]);

    // Reveal newly expanded groups inside their own menu, without scrolling the page.
    useEffect(() => {
        if (!expandedSectionHref || expandedSectionHref !== activeSectionHref) return;
        const mobile = window.matchMedia("(max-width: 767px)").matches;
        if (mobile ? !mobileMenuOpen : !expanded) return;

        const section = document.getElementById((mobile ? "mobile" : "desktop") + "-sections-" + expandedSectionHref);
        const group = section?.parentElement;
        const nav = section?.closest("nav");
        if (!section || !group || !nav) return;

        const reveal = () => {
            if (!nav.clientHeight) return;
            const bounds = nav.getBoundingClientRect();
            const rect = group.getBoundingClientRect();
            const top = bounds.top + nav.clientTop;
            const bottom = top + nav.clientHeight;
            if (rect.height > nav.clientHeight || rect.top < top) {
                nav.scrollTop += rect.top - top;
            } else if (rect.bottom > bottom - 32) {
                nav.scrollTop += Math.min(rect.bottom - bottom + 32, rect.top - top);
            }
        };

        // The collapsible grows over 200ms; follow its height only during opening.
        const observer = new ResizeObserver(reveal);
        observer.observe(group);
        const frame = window.requestAnimationFrame(reveal);
        const timer = window.setTimeout(() => {
            observer.disconnect();
            reveal();
        }, 350);
        return () => {
            observer.disconnect();
            window.cancelAnimationFrame(frame);
            window.clearTimeout(timer);
        };
    }, [activeSectionHref, expandedSectionHref, expanded, mobileMenuOpen, sectionIds]);

    // Only pages with registered sections need scroll tracking.
    useEffect(() => {
        if (!sectionIds) return;
        const ids = sectionIds.split(" ");
        let frame = 0;
        const update = () => {
            frame = 0;
            if (sectionScrollTimerRef.current !== null) return;
            const targets = ids.map(id => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
            if (!targets.length) return;
            const offset = window.matchMedia("(max-width: 767px)").matches ? 100 : 48;
            let current = targets[0];
            for (const target of targets) {
                if (target.getBoundingClientRect().top <= offset) current = target;
            }
            const root = document.scrollingElement;
            if (root && root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 2) {
                current = targets[targets.length - 1];
            }
            setActiveSection(previous => previous === current.id ? previous : current.id);
        };
        const schedule = () => { if (!frame) frame = window.requestAnimationFrame(update); };
        const releaseScrollLock = () => {
            if (sectionScrollTimerRef.current === null) return;
            window.clearTimeout(sectionScrollTimerRef.current);
            sectionScrollTimerRef.current = null;
        };
        const onScroll = () => {
            if (sectionScrollTimerRef.current !== null) {
                window.clearTimeout(sectionScrollTimerRef.current);
                sectionScrollTimerRef.current = window.setTimeout(releaseScrollLock, 300);
                return;
            }
            schedule();
        };
        const observer = new ResizeObserver(schedule);
        const content = document.querySelector(".panel-mobile-content");
        if (content) observer.observe(content);
        window.addEventListener("scroll", onScroll, { passive: true });
        window.addEventListener("wheel", releaseScrollLock, { passive: true });
        window.addEventListener("touchstart", releaseScrollLock, { passive: true });
        window.addEventListener("resize", schedule, { passive: true });
        schedule();
        return () => {
            window.removeEventListener("scroll", onScroll);
            window.removeEventListener("wheel", releaseScrollLock);
            window.removeEventListener("touchstart", releaseScrollLock);
            releaseScrollLock();
            window.removeEventListener("resize", schedule);
            observer.disconnect();
            if (frame) window.cancelAnimationFrame(frame);
        };
    }, [pathname, sectionIds]);

    useEffect(() => {
        if (!sectionIds) return;
        const id = window.location.hash.slice(1);
        if (!sectionIds.split(" ").includes(id)) return;
        const frame = window.requestAnimationFrame(() => {
            document.getElementById(id)?.scrollIntoView({ block: "start" });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [pathname, sectionIds]);

    const sectionIsOpen = (item: Exclude<PanelMenuItem, { type: "divider" }>) =>
        isItemActive(item) && expandedSectionHref === item.href;

    const handleMenuClick = (item: Exclude<PanelMenuItem, { type: "divider" }>, mobile: boolean, event: MouseEvent<HTMLAnchorElement>) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (item.sections?.length) {
            if (isItemActive(item)) {
                event.preventDefault();
                if (!mobile && !expanded) {
                    setExpanded(true);
                    setExpandedSectionHref(item.href);
                } else {
                    setExpandedSectionHref(previous => previous === item.href ? null : item.href);
                }
                return;
            }
            setExpandedSectionHref(item.href);
        }
        if (mobile && item.openInNewTab) setMobileMenuOpen(false);
        trackPanelTabOpen(item);
    };

    const renderSections = (item: Exclude<PanelMenuItem, { type: "divider" }>, mobile: boolean) => {
        if (!item.sections?.length || (!mobile && !expanded)) return null;
        const open = sectionIsOpen(item);
        return (
            <CollapsibleContent id={(mobile ? "mobile" : "desktop") + "-sections-" + item.href} expanded={open}>
                <div className="ml-[27px] mr-2 my-0.5 md:ml-[17px]">
                    {item.sections.map(section => {
                        const selected = isItemActive(item) && (sectionIds.split(" ").includes(activeSection) ? activeSection : item.sections?.[0]?.id) === section.id;
                        return (
                            <Link key={section.id} href={item.href + "#" + section.id}
                                aria-current={selected ? "location" : undefined}
                                onClick={event => {
                                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                                    if (mobile) setMobileMenuOpen(false);
                                    if (isItemActive(item)) {
                                        event.preventDefault();
                                        window.history.replaceState(window.history.state, "", item.href + "#" + section.id);
                                        if (sectionScrollTimerRef.current !== null) window.clearTimeout(sectionScrollTimerRef.current);
                                        // Keep the clicked section selected while the smooth scroll is in motion.
                                        sectionScrollTimerRef.current = window.setTimeout(() => {
                                            sectionScrollTimerRef.current = null;
                                        }, 1000);
                                        setActiveSection(section.id);
                                        window.requestAnimationFrame(() => document.getElementById(section.id)?.scrollIntoView({
                                            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
                                            block: "start",
                                        }));
                                    } else {
                                        trackPanelTabOpen(item);
                                    }
                                }}
                                className={"relative flex min-h-8 items-center gap-3 py-1 pr-1 text-[13px] font-normal leading-5 transition-colors md:min-h-[30px] " + (selected ? "text-brand panel-accent" : "text-gray-600 panel-text-secondary hover:text-gray-900")}
                            >
                                <svg aria-hidden="true" viewBox="0 0 2 10" preserveAspectRatio="none" className={"h-[18px] w-0.5 shrink-0 transition-colors " + (selected ? "stroke-brand" : "stroke-gray-200")}>
                                    <line x1="1" y1="1" x2="1" y2="9" strokeWidth="2" strokeLinecap="round" />
                                </svg>
                                {section.label}
                            </Link>
                        );
                    })}
                </div>
            </CollapsibleContent>
        );
    };

    useEffect(() => {
        setMobileMenuOpen(false);
        if (collapsePath && pathname?.startsWith(collapsePath)) {
            setExpanded(false);
        }
    }, [pathname, collapsePath]);

    useEffect(() => {
        const hasOpenModal = () => Array.from(document.querySelectorAll('[aria-modal="true"]')).some(
            dialog => dialog !== mobileSidebarRef.current && !dialog.closest('[inert], [aria-hidden="true"]')
        );

        const handleTouchStart = (event: TouchEvent) => {
            if (!window.matchMedia("(max-width: 767px)").matches || hasOpenModal()) {
                swipeStartRef.current = null;
                return;
            }

            const touch = event.touches[0];
            swipeStartRef.current = { x: touch.clientX, y: touch.clientY };
        };

        const handleTouchEnd = (event: TouchEvent) => {
            const start = swipeStartRef.current;
            swipeStartRef.current = null;
            if (!start || hasOpenModal()) return;

            const touch = event.changedTouches[0];
            const horizontalDistance = touch.clientX - start.x;
            const verticalDistance = Math.abs(touch.clientY - start.y);

            if (
                !mobileMenuOpen &&
                horizontalDistance >= 70 &&
                verticalDistance < 50
            ) {
                setMobileMenuOpen(true);
            }

            if (
                mobileMenuOpen &&
                horizontalDistance <= -70 &&
                verticalDistance < 50
            ) {
                setMobileMenuOpen(false);
            }
        };

        const handleTouchCancel = () => { swipeStartRef.current = null; };
        document.addEventListener("touchcancel", handleTouchCancel, { passive: true });
        document.addEventListener("touchstart", handleTouchStart, {
            passive: true,
        });
        document.addEventListener("touchend", handleTouchEnd, {
            passive: true,
        });

        return () => {
            document.removeEventListener("touchstart", handleTouchStart);
            document.removeEventListener("touchend", handleTouchEnd);
            document.removeEventListener("touchcancel", handleTouchCancel);
        };
    }, [mobileMenuOpen]);

    useEffect(() => {
        if (!mobileMenuOpen) return;

        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";

        return () => {
            document.body.style.overflow = previousOverflow;
        };
    }, [mobileMenuOpen]);

    const toggleSidebar = () => {
        setExpanded((current) => !current);
    };

    useEffect(() => {
        const content = document.querySelector<HTMLElement>(
            ".panel-mobile-content"
        );
        if (!content) return;

        const stopSidebarSwipe = (event: TouchEvent) => {
            if (isInsideHorizontalScroller(event.target, content)) {
                event.stopPropagation();
            }
        };

        content.addEventListener("touchstart", stopSidebarSwipe, {
            passive: true,
        });
        content.addEventListener("touchend", stopSidebarSwipe, {
            passive: true,
        });

        return () => {
            content.removeEventListener("touchstart", stopSidebarSwipe);
            content.removeEventListener("touchend", stopSidebarSwipe);
        };
    }, []);

    useEffect(() => {
        const media = window.matchMedia("(min-width: 768px)");
        const resize = () => { if (media.matches) setMobileMenuOpen(false); };
        media.addEventListener("change", resize);
        return () => media.removeEventListener("change", resize);
    }, []);

    useEffect(() => {
        if (!mobileMenuOpen) return;
        const escape = (event: KeyboardEvent) => {
            if (event.key === "Escape") { setMobileMenuOpen(false); menuButtonRef.current?.focus(); }
        };
        document.addEventListener("keydown", escape);
        return () => document.removeEventListener("keydown", escape);
    }, [mobileMenuOpen]);

    return (
            <div className="min-h-screen bg-gray-50 panel-bg-canvas md:flex">
            <style jsx global>{`
                @media (min-width: 768px) {
                    .panel-essencial .panel-sidebar .panel-nav-link {
                        border-color: var(--panel-brand);
                    }
                    .panel-essencial .panel-sidebar .panel-nav-link[aria-current="page"] {
                        border-left: 3px solid var(--panel-brand);
                        padding-left: 11px;
                    }
                }
            `}</style>
                {overlay}

                <header className="panel-mobile-header sticky top-0 z-30 flex h-16 items-center justify-between border-b border-gray-200 panel-border-standard bg-white px-4 md:hidden">
                    <button
                        ref={menuButtonRef}
                        type="button"
                        aria-expanded={mobileMenuOpen}
                        onClick={() => setMobileMenuOpen(true)}
                        className="relative flex h-10 w-10 items-center justify-center rounded-lg panel-radius-card text-gray-700 transition-colors hover:bg-gray-100"
                        aria-label="Abrir menu"
                        aria-description={renewalNotice ? `iMenu Plus. ${renewalCountdown(renewalNotice.days)}.` : undefined}
                    >
                        <PanelIcon icon={LucideMenu} className="text-xl panel-type-xl" />
                        {renewalNotice && <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-2 rounded-full bg-[#d97706] ring-2 ring-white" />}
                    </button>

                    <Link href={base} aria-label="Ir para o painel">
                        <Image
                            src="/logos/CombinationMarkLogo_Brand.png"
                            alt="Logo"
                            width={104}
                            height={35}
                        />
                    </Link>

                    {headerAction || <span className="h-10 w-10" aria-hidden="true" />}
                </header>

                <div
                    className={`fixed inset-0 z-40 bg-black/40 transition-opacity duration-200 md:hidden ${
                        mobileMenuOpen
                            ? "opacity-100"
                            : "pointer-events-none opacity-0"
                    }`}
                    onClick={() => setMobileMenuOpen(false)}
                    aria-hidden="true"
                />

                <aside
                    ref={mobileSidebarRef}
                    className={`fixed inset-y-0 left-0 z-50 flex w-[min(84vw,20rem)] flex-col border-r border-gray-200 panel-border-standard bg-white shadow-xl transition-transform duration-200 md:hidden ${
                        mobileMenuOpen
                            ? "translate-x-0"
                            : "-translate-x-full"
                    }`}
                    role={mobileMenuOpen ? "dialog" : undefined}
                    aria-label="Menu de navegação"
                    aria-modal={mobileMenuOpen || undefined}
                    inert={!mobileMenuOpen}
                    aria-hidden={!mobileMenuOpen}
                >
                    <div className="flex h-16 items-center justify-between border-b border-gray-100 panel-border-standard px-4">
                        <Link href={base} aria-label="Ir para o painel">
                            <Image
                                src="/logos/CombinationMarkLogo_Brand.png"
                                alt="Logo"
                                width={112}
                                height={38}
                            />
                        </Link>
                        <button
                            type="button"
                            onClick={() => setMobileMenuOpen(false)}
                            className="flex h-10 w-10 items-center justify-center rounded-lg panel-radius-card text-gray-600 panel-text-secondary hover:bg-gray-100"
                            aria-label="Fechar menu"
                        >
                            <PanelIcon icon={LucideX} className="text-xl panel-type-xl" />
                        </button>
                    </div>

                    {status && <div className="px-4 py-4">{status}</div>}

                    <nav className="flex-1 overflow-y-auto px-2 pb-4">
                        {menuItems.map((item, index) => {
                            if (item.type === "divider") {
                                return (
                                    <hr
                                        key={`mobile-divider-${index}`}
                                        className="my-2 border-gray-100 panel-border-standard"
                                    />
                                );
                            }

                            const active = isItemActive(item);
                            return (
                                <div key={`mobile-${item.href}`} className="shrink-0">
                                <Link
                                    href={item.href}
                                    target={item.openInNewTab ? "_blank" : undefined}
                                    rel={item.openInNewTab ? "noopener noreferrer" : undefined}
                                    prefetch={item.openInNewTab ? false : undefined}
                                    onClick={event => handleMenuClick(item, true, event)}
                                    aria-expanded={item.sections?.length ? sectionIsOpen(item) : undefined}
                                    aria-controls={item.sections?.length ? "mobile-sections-" + item.href : undefined}
                                    aria-current={active ? "page" : undefined}
                                    className={`panel-nav-link flex items-center gap-3 rounded-lg panel-radius-card px-4 py-3 text-sm panel-type-sm transition-colors ${
                                        active
                                            ? "bg-brand/10 font-medium text-brand panel-accent"
                                            : "text-gray-600 panel-text-secondary hover:bg-gray-50 hover:text-gray-900"
                                    }`}
                                >
                                    <span className="flex h-6 w-6 items-center justify-center">
                                        <PanelIcon
                                            icon={item.icon}
                                            className={
                                                active
                                                    ? "text-brand panel-accent"
                                                    : "text-gray-400"
                                            }
                                        />
                                    </span>
                                    <span>{item.label}</span>
                                    {item.notification && (
                                        <Badge mode="pill" className="ml-auto" title={item.notificationTitle}>{item.notification}</Badge>
                                    )}
                                    {(item.isNew || item.pill) && (
                                        <Badge mode="pill" className="ml-auto">{item.isNew ? "Novo" : item.pill}</Badge>
                                    )}
                                </Link>
                                {renderSections(item, true)}
                                </div>
                            );
                        })}

                        {footerAction && <>
                        <button
                            type="button"
                            disabled={footerAction.disabled}
                            onClick={() => {
                                setMobileMenuOpen(false);
                                footerAction.onClick();
                            }}
                            className="flex w-full items-center gap-3 rounded-lg panel-radius-card px-4 py-3 text-left text-sm panel-type-sm text-gray-600 panel-text-secondary hover:bg-gray-50 hover:text-gray-900"
                        >
                            <span className="flex h-6 w-6 items-center justify-center">
                                <PanelIcon
                                    icon={footerAction.icon}
                                    className="text-gray-400"
                                />
                            </span>
                            {footerAction.label}
                        </button>
                        {footerAction.error && <p role="alert" className="px-4 text-xs panel-type-xs text-red-700">{footerAction.error}</p>}
                        </>}
                    </nav>
                    {renewalNotice && <RenewalFooter notice={renewalNotice} mobile />}
                </aside>

                <aside
                    data-expanded={expanded}
                    className={`panel-sidebar fixed z-20 hidden h-full flex-col border-r border-gray-200 panel-border-standard bg-white transition-[width] duration-300 md:flex ${
                        expanded ? "w-60 2xl:w-70" : "w-[4.5rem] 2xl:w-20"
                    }`}
                >
                    <div className="panel-sidebar-header">
                        <Link
                            href={base}
                            aria-label="Ir para o painel"
                            aria-hidden={!expanded}
                            tabIndex={expanded ? 0 : -1}
                            className={`panel-sidebar-logo relative origin-left overflow-hidden transition-[width,transform,opacity] duration-300 ${
                                expanded
                                    ? `${hasPlus ? "w-32" : "w-[108px]"} scale-100 opacity-100`
                                    : "pointer-events-none w-0 scale-75 opacity-0"
                            }`}
                        >
                            <Image
                                src="/logos/CombinationMarkLogo_Brand.png"
                                alt="iMenu"
                                width={104}
                                height={40}
                            />
                            {hasPlus && (
                                <span role="img" aria-label="iMenu Plus ativo" title="iMenu Plus ativo"
                                    className="absolute -bottom-px left-28 flex text-[#ff4200]"
                                >
                                    <PanelIcon icon={LucideCrown} aria-hidden="true" className="h-4! w-4! fill-current" />
                                </span>
                            )}
                        </Link>
                        <button type="button" onClick={toggleSidebar}
                            aria-label={expanded ? "Recolher menu lateral" : "Expandir menu lateral"}
                            aria-expanded={expanded} className="panel-sidebar-toggle cursor-pointer bg-white">
                            <Image
                                className={`panel-sidebar-mark transition-opacity duration-300 ${
                                    expanded ? "opacity-0" : "opacity-100"
                                }`}
                                src="/logos/LogoMark_Brand.png"
                                alt=""
                                width={32}
                                height={32}
                            />
                            {expanded ? <PanelIcon icon={PanelLeftClose} iconSize={20} aria-hidden="true" /> : <PanelIcon icon={PanelLeftOpen} iconSize={20} aria-hidden="true" />}
                        </button>
                    </div>

                    {status && (
                    <div
                        className={`panel-sidebar-status mt-1 pb-2 transition-[width,padding] duration-300 2xl:mt-6 ${
                            expanded
                                ? "w-full px-4"
                                : "w-[4.5rem] self-start 2xl:w-20"
                        }`}
                    >
                        {collapsedStatus != null ? (
                            <>
                                <div className="panel-sidebar-status-expanded" aria-hidden={!expanded} inert={!expanded}>{status}</div>
                                <div className="panel-sidebar-status-collapsed" aria-hidden={expanded} inert={expanded}>{collapsedStatus}</div>
                            </>
                        ) : <div className="panel-sidebar-status-persistent">{status}</div>}
                    </div>
                    )}

                    <nav className="panel-sidebar-nav thin-scrollbar flex flex-1 flex-col overflow-y-auto">
                        {menuItems.map((item, index) => {
                            if (item.type === "divider") {
                                return (
                                    <hr
                                        key={`desktop-divider-${index}`}
                                        className="mx-4 my-3 border-gray-100 panel-border-standard"
                                    />
                                );
                            }

                            const active = isItemActive(item);
                            return (
                                <div key={item.href} className="shrink-0">
                                <Link
                                    href={item.href}
                                    target={item.openInNewTab ? "_blank" : undefined}
                                    rel={item.openInNewTab ? "noopener noreferrer" : undefined}
                                    prefetch={item.openInNewTab ? false : undefined}
                                    onClick={event => handleMenuClick(item, false, event)}
                                    aria-expanded={item.sections?.length && expanded ? sectionIsOpen(item) : undefined}
                                    aria-controls={item.sections?.length && expanded ? "desktop-sections-" + item.href : undefined}
                                    title={!expanded ? (item.notification ? (item.notificationTitle || item.label) : item.label) : ""}
                                    aria-current={active ? "page" : undefined}
                                    style={{ outlineColor: "#d93d00" }}
                                    className={`panel-nav-link group relative flex cursor-pointer items-center transition-colors duration-200 ${(item.isNew || item.pill) && expanded ? "!gap-1.5" : ""}`}
                                >
                                    <div className="relative flex h-6 w-6 shrink-0 items-center justify-center 2xl:h-10 2xl:w-12">
                                        <PanelIcon
                                            icon={item.icon}
                                            className={`text-lg panel-type-lg transition-colors 2xl:text-2xl ${
                                                active
                                                    ? "text-brand panel-accent"
                                                    : "text-gray-400 group-hover:text-gray-600"
                                            }`}
                                        />
                                        {item.isNew && !expanded && (
                                            <span
                                                aria-label="Novo"
                                                className="absolute bottom-0 right-0 h-1.5 w-1.5 rounded-full bg-brand panel-primary-action"
                                            />
                                        )}
                                        {item.notification && !expanded && (
                                            <span role="img" aria-label={item.notificationTitle || item.notification} className="absolute bottom-0 right-0 h-1.5 w-1.5 rounded-full bg-brand panel-primary-action" />
                                        )}
                                    </div>
                                    <span
                                        className={`overflow-hidden whitespace-nowrap text-sm panel-type-sm transition-[width,opacity] duration-300 2xl:text-lg ${
                                            expanded
                                                ? `ml-0 w-auto opacity-100 ${(item.isNew || item.pill) ? "shrink-0" : ""}`
                                                : "ml-0 w-0 opacity-0"
                                        }`}
                                    >
                                        {item.label}
                                    </span>
                                    {(item.isNew || item.pill) && expanded && (
                                        <Badge mode="pill" className="ml-auto">{item.isNew ? "Novo" : item.pill}</Badge>
                                    )}
                                    {item.notification && expanded && (
                                        <Badge mode="pill" className="ml-auto" title={item.notificationTitle}>{item.notification}</Badge>
                                    )}
                                </Link>
                                {renderSections(item, false)}
                                </div>
                            );
                        })}

                        {footerAction && <>
                        <button
                            type="button"
                            disabled={footerAction.disabled}
                            onClick={() => footerAction.onClick()}
                            title={!expanded ? footerAction.label : ""}
                            className="panel-nav-link group relative flex cursor-pointer items-center transition-colors duration-200"
                        >
                            <div className="flex h-6 w-6 shrink-0 items-center justify-center 2xl:h-10 2xl:w-12">
                                <PanelIcon
                                    icon={footerAction.icon}
                                    className="text-lg panel-type-lg text-gray-400 transition-colors group-hover:text-gray-600 2xl:text-2xl"
                                />
                            </div>
                            <span
                                className={`overflow-hidden whitespace-nowrap text-sm panel-type-sm transition-[width,opacity] duration-300 2xl:text-lg ${
                                    expanded
                                        ? "w-auto opacity-100"
                                        : "w-0 opacity-0"
                                }`}
                            >
                                {footerAction.label}
                            </span>
                        </button>
                        {footerAction.error && expanded && <p role="alert" className="px-4 text-xs panel-type-xs text-red-700">{footerAction.error}</p>}
                        </>}
                    </nav>
                    {renewalNotice && <RenewalFooter notice={renewalNotice} expanded={expanded} />}
                </aside>

                <Content
                    data-panel-path={pathname || base}
                    data-sidebar-expanded={expanded}
                    className={`panel-mobile-content relative min-h-screen min-w-0 bg-gray-50 panel-bg-canvas transition-[margin-left] duration-300 md:flex-1 md:p-8 ${
                        expanded
                            ? "md:ml-60 2xl:ml-70"
                            : "md:ml-[4.5rem] 2xl:ml-20"
                    }`}
                >
                    <div className="w-full min-w-0 md:mx-auto md:max-w-7xl">
                        <PageSaveStatusProvider key={pathname}>{children}</PageSaveStatusProvider>
                    </div>
                </Content>
            </div>
    );
}
