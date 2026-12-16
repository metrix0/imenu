"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { CollapsibleChevron } from "@/components/ui/CollapsibleSection";
import { useAnchoredPopover } from "@/components/ui/useAnchoredPopover";
import { useRestaurantDirectory } from "@/components/common/RestaurantDirectoryProvider";

export default function Footer({ compactDesktop = false }: { compactDesktop?: boolean } = {}) {
    const desktopClasses = (base: string, enlarged: string) => compactDesktop ? base : `${base} ${enlarged}`;
    const linkClass = desktopClasses("w-fit cursor-pointer text-left text-sm font-normal leading-5 text-[color:var(--panel-muted)] transition-colors hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand", "2xl:text-xl 2xl:leading-7");
    const headingClass = desktopClasses("font-semibold text-[color:var(--panel-text)]", "2xl:text-xl");
    const containerClass = desktopClasses("mx-4 px-6 md:mx-24", "2xl:mx-32");
    const restaurantCities = useRestaurantDirectory();
    const [cityMenuOpen, setCityMenuOpen] = useState(false);
    const cityMenuId = useId();
    const { mounted, trigger, popup, style, className, onTransitionEnd } = useAnchoredPopover(cityMenuOpen, setCityMenuOpen, 768, 360);

    useEffect(() => {
        if (!cityMenuOpen) return;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setCityMenuOpen(false);
                trigger.current?.focus();
            }
        };
        document.addEventListener("keydown", handleKeyDown);
        return () => document.removeEventListener("keydown", handleKeyDown);
    }, [cityMenuOpen, trigger]);

    return (
        <footer className={desktopClasses("w-full border-t border-[var(--panel-border)] mt-20 pt-12 pb-6 bg-white", "2xl:pb-10")}>
            <div className={desktopClasses(containerClass + " grid grid-cols-1 gap-8 sm:grid-cols-3 md:gap-10", "2xl:gap-20")}>
                <div className={desktopClasses("flex min-w-0 flex-col gap-2", "2xl:gap-4")}>
                    <h3 className={headingClass}>iMenu</h3>
                    <Link href="/" className={linkClass}>Página Inicial</Link>
                    {restaurantCities.length > 0 && (
                        <div className="relative w-fit max-w-full">
                            <button
                                ref={trigger}
                                type="button"
                                aria-expanded={cityMenuOpen}
                                aria-controls={cityMenuId}
                                onClick={() => setCityMenuOpen(current => !current)}
                                className={linkClass + " inline-flex items-center gap-1.5"}
                            >
                                <span>Cardápios por cidade</span>
                                <CollapsibleChevron expanded={cityMenuOpen} size="sm" />
                            </button>
                            <div
                                id={cityMenuId}
                                ref={popup}
                                style={style}
                                aria-hidden={!cityMenuOpen}
                                inert={!cityMenuOpen}
                                onTransitionEnd={onTransitionEnd}
                                className={className + " z-[70] overflow-y-auto rounded-[10px] border border-[var(--panel-border)] bg-white p-4 shadow-lg " + (mounted ? "" : "hidden")}
                            >
                                <nav aria-label="Cardápios por cidade" className="grid max-h-72 grid-cols-1 gap-x-8 gap-y-3 overflow-y-auto pr-2 sm:grid-cols-2 lg:grid-cols-3">
                                    {restaurantCities.map(city => (
                                        <Link key={city.slug} href={"/restaurantes/" + city.slug} className={linkClass} onClick={() => setCityMenuOpen(false)}>
                                            {city.name}{city.state ? ", " + city.state : ""}
                                            <span className="ml-1">({city.menuCount})</span>
                                        </Link>
                                    ))}
                                </nav>
                            </div>
                        </div>
                    )}
                </div>
                <div className={desktopClasses("flex min-w-0 flex-col gap-2", "2xl:gap-4")}>
                    <h3 className={headingClass}>Descubra</h3>
                    <Link href="/cardapio-digital-gratuito" className={linkClass}>Cardápio digital grátis</Link>
                    <Link href="/cardapio-digital" className={linkClass}>Top 5 Cardápios Digitais Grátis</Link>
                    <Link href="/blog" className={linkClass}>Blog</Link>
                    <Link href="/blog/programa-de-afiliados-imenu" className={linkClass}>Torne-se um afiliado</Link>
                    <Link href="/ferramentas" className={linkClass}>Ferramentas grátis</Link>
                </div>
                <div className={desktopClasses("flex min-w-0 flex-col gap-2", "2xl:gap-4")}>
                    <h3 className={headingClass}>Contato</h3>
                    <a href="mailto:suporte@imenu.com.br" className={linkClass + " break-all"}>suporte@imenu.com.br</a>
                    <a href="https://wa.me/5519997235394" className={linkClass}>Fale Conosco</a>
                </div>
            </div>
            <hr className="my-10 border-[var(--panel-border)]" />
            <div className={desktopClasses(containerClass + " flex flex-col items-start justify-between gap-4 text-sm text-[color:var(--panel-muted)] sm:flex-row sm:items-center", "2xl:text-xl")}>
                <div className={desktopClasses("flex items-center gap-5", "2xl:gap-10")}>
                    <span className={desktopClasses("flex h-12 w-12 shrink-0 items-center", "2xl:h-24 2xl:w-24")}>
                        <img src="/logos/LogoMark_Brand.png" alt="iMenu Logo" width={48} height={48} className="w-full" />
                    </span>
                    <p className="max-w-md leading-relaxed font-normal">© 2025 iMenu — Todos os direitos reservados.</p>
                </div>
                <div className={desktopClasses("flex flex-wrap gap-4", "2xl:gap-8")}>
                    <Link href="/restaurante/dados/termos" replace className={linkClass}>Termos e Condições</Link>
                    <Link href="/restaurante/dados/privacidade" replace className={linkClass}>Privacidade</Link>
                </div>
            </div>
        </footer>
    );
}
