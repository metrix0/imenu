"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import Button from "@/components/ui/Button";

const FooterTarget = createContext<HTMLDivElement | null>(null);
const footerSteps = new Set(["cardapio", "disponibilidade", "loja", "localizacao", "plus"].map(step => `/restaurante/criar/${step}`));

export function CreationFooterHost({ children }: { children: ReactNode }) {
    const pathname = usePathname();
    const [target, setTarget] = useState<HTMLDivElement | null>(null);

    return (
        <FooterTarget.Provider value={target}>
            {children}
            {footerSteps.has(pathname) && (
                <div className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 panel-border-standard bg-white p-4" data-creation-footer>
                    <div ref={setTarget} className="peer empty:hidden" />
                    <div className={`mx-auto hidden items-center justify-between peer-empty:flex ${pathname === "/restaurante/criar/plus" ? "max-w-6xl" : "max-w-4xl 2xl:max-w-6xl"}`}>
                        <button type="button" disabled className="text-[13px] font-medium text-brand panel-accent disabled:opacity-50">Voltar</button>
                        <div className="flex items-center gap-3">
                            <button type="button" disabled className="text-[13px] font-medium text-gray-500 panel-text-secondary disabled:opacity-50">Pular</button>
                            <Button disabled className="px-8">Continuar</Button>
                        </div>
                    </div>
                </div>
            )}
        </FooterTarget.Provider>
    );
}

export default function CreationFooter({ children }: { children: ReactNode }) {
    const target = useContext(FooterTarget);
    return target ? createPortal(children, target) : null;
}
