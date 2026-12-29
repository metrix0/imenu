"use client";

import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import Loader from "@/components/ui/Loader";

const Scanner = dynamic(() => import("@/components/restaurant-owner/ScanMenuImageModal").then(module => module.GuestMenuScanner), {
    loading: () => <div className="grid min-h-[19rem] place-items-center"><Loader /></div>,
});

export default function MenuImportGuide({ children }: { children: ReactNode }) {
    return (
        <section id="scanner" aria-labelledby="scanner-title" className="min-w-0 scroll-mt-6 rounded-3xl border border-orange-200 bg-white p-5 shadow-[0_24px_70px_-38px_rgba(234,88,12,0.55)] sm:p-6">
            <h2 id="scanner-title" className="mb-4 text-lg font-bold text-gray-950 sm:text-xl">Escaneie seu cardápio</h2>
            <Scanner>{children}</Scanner>
        </section>
    );
}
