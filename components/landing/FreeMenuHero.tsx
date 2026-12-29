import type { ReactNode } from "react";
import Link from "next/link";
import Script from "next/script";
import { ArrowRight, MousePointerClick } from "lucide-react";
import { PUBLIC_DEMO_RESTAURANT } from "@/lib/services/whatsappPublicDemo";

const signup = "/restaurante/registrar";
const exampleMenu = `/${PUBLIC_DEMO_RESTAURANT.slug}`;
const primaryLink = "inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-[#d93d00] px-5 py-3 font-semibold text-white transition-colors hover:bg-[#c43700] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#d93d00]";
const secondaryLink = "inline-flex min-h-12 items-center justify-center rounded-lg border border-[#e2e5e9] bg-white px-5 py-3 font-semibold text-[#1d1d1d] transition-colors hover:bg-[#f1f3f5] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#626973]";

export function FreeMenuSignupLink({ children, className = "" }: { children: ReactNode; className?: string }) {
    return (
        <Link href={signup} className={`${primaryLink} ${className}`}>
            {children}
            <ArrowRight aria-hidden="true" size={18} />
        </Link>
    );
}

export default function FreeMenuHero({ heading, description, signupLabel, comparisonHref }: {
    heading: ReactNode;
    description: string;
    signupLabel: string;
    comparisonHref?: string;
}) {
    return (
        <section className="bg-[#fff4ed] text-[#1d1d1d]">
            <div className="relative mx-auto grid max-w-6xl items-center gap-5 px-5 pt-6 pb-8 sm:px-8 md:grid-cols-2 md:gap-8 lg:gap-16">
                <div className="min-w-0">
                    <h1 className="max-w-2xl text-balance text-[clamp(2.25rem,5vw,4rem)] font-extrabold leading-[1.04] tracking-[-0.045em]">
                        {heading}
                    </h1>
                    <p className="mt-5 max-w-md text-lg leading-relaxed text-gray-700">
                        {description}
                    </p>
                    <div className="mt-7 grid gap-3 xl:flex xl:flex-wrap">
                        <FreeMenuSignupLink>{signupLabel}</FreeMenuSignupLink>
                        {comparisonHref ? (
                            <a href={comparisonHref} className={secondaryLink}>Comparar preços e limites</a>
                        ) : (
                            <Link href={exampleMenu} target="_blank" rel="noopener" className={secondaryLink}>
                                Abrir cardápio de exemplo
                            </Link>
                        )}
                    </div>
                </div>
                <figure className="mx-auto w-full min-w-0 max-w-[28rem] md:mx-0">
                    <figcaption
                        id="free-menu-demo-hint"
                        className="mb-3 flex items-center justify-center gap-2 font-bold text-[#c43700]"
                    >
                        <MousePointerClick aria-hidden="true" size={20} />
                        Escolha uma pizza para testar
                    </figcaption>
                    <iframe
                        id="free-menu-demo"
                        src={exampleMenu}
                        title="Cardápio da Pizzaria La Grucia"
                        aria-describedby="free-menu-demo-hint"
                        className="block h-[30rem] w-full rounded-2xl max-[360px]:-mx-5 max-[360px]:w-[calc(100%+2.5rem)] max-[360px]:rounded-none border border-[#e2e5e9] bg-white shadow-[0_20px_55px_-36px_rgba(144,47,9,0.5)] sm:h-[37rem]"
                    />
                </figure>
                <Script id="free-menu-demo-scrollbar" strategy="afterInteractive">{`
                    (() => {
                        const hideDemoScrollbar = (frame) => {
                            if (frame?.id !== "free-menu-demo") return;
                            try {
                                const doc = frame.contentDocument;
                                if (!doc?.head || doc.getElementById("demo-scrollbar")) return;
                                const style = doc.createElement("style");
                                style.id = "demo-scrollbar";
                                style.textContent = "html { scrollbar-gutter: auto; scrollbar-width: none; }";
                                doc.head.appendChild(style);
                            } catch { /* The frame may be navigating. */ }
                        };
                        document.addEventListener("load", (event) => hideDemoScrollbar(event.target), true);
                        hideDemoScrollbar(document.getElementById("free-menu-demo"));
                    })();
                `}</Script>
            </div>
        </section>
    );
}
