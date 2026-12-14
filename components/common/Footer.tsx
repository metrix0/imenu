// components/Footer.tsx

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { PanelIcon } from "@/components/ui/PanelIcon";
import { useRestaurantDirectory } from "@/components/common/RestaurantDirectoryProvider";


export default function Footer({ compactDesktop = false }: { compactDesktop?: boolean } = {}) {
    const desktopClasses = (base: string, enlarged: string) => compactDesktop ? base : `${base} ${enlarged}`;

    const router = useRouter();
    const restaurantCities = useRestaurantDirectory();
    const [cityMenuOpen, setCityMenuOpen] = useState(false);
    const cityMenuRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!cityMenuOpen) return;

        const handlePointerDown = (event: PointerEvent) => {
            if (
                cityMenuRef.current &&
                !cityMenuRef.current.contains(event.target as Node)
            ) {
                setCityMenuOpen(false);
            }
        };
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                setCityMenuOpen(false);
            }
        };

        document.addEventListener("pointerdown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);

        return () => {
            document.removeEventListener("pointerdown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [cityMenuOpen]);

    return (
        <footer className={desktopClasses("w-full border-t border-[var(--panel-border)] mt-20 pt-12 pb-6 bg-white", "2xl:pb-10")}>
            <div className={desktopClasses("mx-24 px-6 grid grid-cols-1 sm:grid-cols-3 gap-10", "2xl:mx-32 2xl:gap-20")}>

                {/* Coluna 1 */}
                <div className={desktopClasses("flex flex-col gap-2", "2xl:gap-4")}>
                    <h3 className={desktopClasses("font-semibold text-[color:var(--panel-text)]", "2xl:text-xl")}>iMenu</h3>
                    <Link href="/" className={desktopClasses("text-[color:var(--panel-muted)] text-sm hover:text-[color:var(--panel-text)] cursor-pointer w-fit", "2xl:text-xl")}>Página Inicial</Link>

                    {restaurantCities.length > 0 && (
                        <div ref={cityMenuRef} className="relative w-fit">
                            <button
                                type="button"
                                aria-expanded={cityMenuOpen}
                                aria-controls="restaurant-city-menu"
                                onClick={() =>
                                    setCityMenuOpen((current) => !current)
                                }
                                className={desktopClasses("flex w-fit cursor-pointer items-center gap-1.5 text-sm font-medium text-brand transition-colors hover:text-brand/80", "2xl:text-xl")}
                            >
                                <span>Cardápios por cidade</span>
                                <span className={desktopClasses("flex h-5 w-5 items-center justify-center rounded-full bg-brand/10", "2xl:h-7 2xl:w-7")}>
                                    <PanelIcon
                                        icon={ChevronDown}
                                        className={`h-2.5 w-2.5 transition-transform duration-300 ${
                                            cityMenuOpen ? "rotate-180" : ""
                                        }`}
                                    />
                                </span>
                            </button>

                            <div
                                id="restaurant-city-menu"
                                className={`absolute -left-24 bottom-full z-50 mb-3 w-[calc(100vw-3rem)] origin-bottom-left rounded-xl border border-[var(--panel-border)] bg-white p-4 shadow-xl transition-all duration-300 ease-out md:left-0 md:w-[min(70vw,48rem)] ${compactDesktop ? "" : "2xl:p-6"} ${
                                    cityMenuOpen
                                        ? "visible translate-y-0 scale-100 opacity-100"
                                        : "invisible pointer-events-none translate-y-2 scale-[0.98] opacity-0"
                                }`}
                            >
                                <nav
                                    aria-label="Cardápios por cidade"
                                    className={desktopClasses("grid max-h-72 grid-cols-1 gap-x-8 gap-y-3 overflow-y-auto pr-2 text-sm sm:grid-cols-2 lg:grid-cols-3", "2xl:text-xl")}
                                >
                                    {restaurantCities.map((city) => (
                                        <Link
                                            key={city.slug}
                                            href={
                                                "/restaurantes/" + city.slug
                                            }
                                            className="w-fit text-[color:var(--panel-muted)] hover:text-[color:var(--panel-text)] hover:underline"
                                        >
                                            {city.name}
                                            {city.state
                                                ? ", " + city.state
                                                : ""}
                                            <span className="ml-1 text-[color:var(--panel-muted)]">
                                                ({city.menuCount})
                                            </span>
                                        </Link>
                                    ))}
                                </nav>
                            </div>
                        </div>
                    )}
                </div>

                {/* Coluna 2 */}
                <div className={desktopClasses("flex flex-col gap-2", "2xl:gap-4")}>
                    <h3 className={desktopClasses("font-semibold text-[color:var(--panel-text)]", "2xl:text-xl")}>Descubra</h3>
                    <Link href="/cardapio-digital" className={desktopClasses("text-blue-500 underline text-sm hover:text-blue-700 cursor-pointer w-fit", "2xl:text-xl")}>Top 5 Cardápios Digitais Grátis</Link>
                    <Link href="/blog" className={desktopClasses("w-fit text-sm font-semibold text-brand transition-colors hover:text-brand/80", "2xl:text-xl")}>Blog</Link>
                    <Link href="/blog/programa-de-afiliados-imenu" className={desktopClasses("w-fit text-sm font-semibold text-brand transition-colors hover:text-brand/80", "2xl:text-xl")}>Torne-se um afiliado</Link>
                    <Link href="/ferramentas" className={desktopClasses("w-fit text-sm font-semibold text-brand transition-colors hover:text-brand/80", "2xl:text-xl")}>Ferramentas grátis</Link>
                </div>

                {/* Coluna 3 */}
                <div className={desktopClasses("flex flex-col gap-2", "2xl:gap-4")}>
                    <h3 className={desktopClasses("font-semibold text-[color:var(--panel-text)]", "2xl:text-xl")}>Contato</h3>
                    <div className="flex items-center gap-4 text-[color:var(--panel-muted)]">
                        <a className={desktopClasses("text-[color:var(--panel-muted)] text-sm hover:text-[color:var(--panel-text)] cursor-pointer w-fit", "2xl:text-xl")}>suporte@imenu.com.br</a>

                    </div>
                    <a className={desktopClasses("text-[color:var(--panel-muted)] text-sm hover:text-[color:var(--panel-text)] cursor-pointer w-fit", "2xl:text-xl")} href="https://wa.me/5519997235394">Fale Conosco</a>
                </div>

            </div>


            <hr className={desktopClasses("my-16 md:my-10 border-[var(--panel-border)]", "2xl:my-16")} />

            <div className={desktopClasses("mx-4 md:mx-24 px-6 flex flex-col sm:flex-row justify-between items-start sm:items-center text-sm text-[color:var(--panel-muted)] gap-4", "2xl:text-xl")}>

                <div className={desktopClasses("flex items-center gap-5", "2xl:gap-10")}>
                    <span className={desktopClasses("h-12 w-12 flex items-center", "2xl:h-24 2xl:w-24")}>
                        <img src={"logos/LogoMark_Brand.png"} alt={"iMenu Logo"} width={48} height={48} className={"w-full"}></img>
                    </span>
                    <p className="max-w-md leading-relaxed font-light">
                        © 2025 iMenu — Todos os direitos reservados.
                        <br />
                        {/*CNPJ 00.000.000/0000-00 — Endereço Placeholder, 123 — Cidade, UF — CEP 00000-000*/}
                    </p>
                </div>

                <div className={desktopClasses("flex gap-4 text-sm flex-wrap w-full md:w-auto justify-center md:justify-end", "2xl:gap-8 2xl:text-xl")}>
                    <a className="hover:text-[color:var(--panel-text)] cursor-pointer" onClick={() => router.replace("/restaurante/dados/termos")}>Termos e Condições</a>
                    <a className="hover:text-[color:var(--panel-text)] cursor-pointer" onClick={() => router.replace("/restaurante/dados/privacidade")}>Privacidade</a>
                </div>

            </div>
        </footer>
    );
}
