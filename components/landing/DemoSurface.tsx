"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { PageLoader } from "@/components/ui/Loader";
import styles from "./LandingRevamp.module.css";

const PublicWhatsAppDemo = dynamic(() => import("./PublicWhatsAppDemo"), { loading: () => <PageLoader /> });

export default function DemoSurface({ children }: { children: ReactNode }) {
    const ref = useRef<HTMLDivElement>(null);
    const [ready, setReady] = useState(false);

    useEffect(() => {
        if (!ref.current || !("IntersectionObserver" in window)) {
            setReady(true);
            return;
        }
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) return;
            setReady(true);
            observer.disconnect();
        }, { rootMargin: "360px" });
        observer.observe(ref.current);
        return () => observer.disconnect();
    }, []);

    return <div ref={ref} className={styles.surface}>
        {ready ? children : <PageLoader />}
    </div>;
}

export function WhatsAppDemoSurface() {
    return <DemoSurface><PublicWhatsAppDemo suggestMessages /></DemoSurface>;
}
