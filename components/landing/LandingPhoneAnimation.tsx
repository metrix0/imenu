"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

const VIDEO = "/images/CellphoneVideo.webm";
const POSTER = "/images/CellphonePoster.jpg";
const FALLBACK = "/images/CellphoneAnimation.webp";

/** Decorative hero loop: keep video controls out of the page even when autoplay is denied. */
export default function LandingPhoneAnimation({ menuLoop = false }: { menuLoop?: boolean } = {}) {
    const containerRef = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const [status, setStatus] = useState<"loading" | "playing" | "fallback">("loading");

    useEffect(() => {
        const container = containerRef.current;
        const video = videoRef.current;
        if (!container || !video) return;
        if (menuLoop && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

        // The circular hero frames just the front-facing menu in this recording.
        const restartMenu = () => {
            if (video.currentTime >= 4 || video.currentTime < 1) video.currentTime = 1.05;
        };

        let inView = false;
        let failed = false;
        let disposed = false;
        let pending = false;
        let attempt = 0;
        let timer: number | undefined;

        const clearAttempt = () => {
            attempt++;
            pending = false;
            window.clearTimeout(timer);
        };
        const active = () => inView && !document.hidden && !failed && !disposed;
        const fallback = () => {
            if (failed || disposed) return;
            failed = true;
            clearAttempt();
            video.pause();
            setStatus("fallback");
        };
        const playing = () => {
            if (!active()) return;
            clearAttempt();
            setStatus("playing");
        };
        const start = () => {
            if (!active() || pending) return;
            if (!video.paused && video.readyState >= 2) {
                playing();
                return;
            }

            setStatus("loading");
            pending = true;
            const id = ++attempt;
            video.defaultMuted = true;
            video.muted = true;
            if (!video.getAttribute("src")) video.src = menuLoop ? VIDEO + "#t=1.05" : VIDEO;
            // Some browsers leave play() pending instead of rejecting autoplay.
            timer = window.setTimeout(() => {
                if (active() && id === attempt) fallback();
            }, 4000);
            void video.play().then(() => {
                if (id === attempt) playing();
            }).catch(() => {
                if (id === attempt && active()) fallback();
            });
        };
        const update = () => {
            if (failed || disposed) return;
            if (active()) {
                start();
            } else {
                clearAttempt();
                video.pause();
                setStatus("loading");
            }
        };
        const paused = () => {
            if (active()) start();
        };
        const observer = new IntersectionObserver(([entry]) => {
            inView = entry.isIntersecting && entry.intersectionRatio > 0;
            update();
        });
        if (menuLoop) video.addEventListener("timeupdate", restartMenu);
        video.addEventListener("playing", playing);
        video.addEventListener("pause", paused);
        video.addEventListener("error", fallback);
        document.addEventListener("visibilitychange", update);
        observer.observe(container);

        return () => {
            disposed = true;
            clearAttempt();
            observer.disconnect();
            document.removeEventListener("visibilitychange", update);
            video.removeEventListener("timeupdate", restartMenu);
            video.removeEventListener("playing", playing);
            video.removeEventListener("pause", paused);
            video.removeEventListener("error", fallback);
            video.pause();
        };
    }, [menuLoop]);

    return (
        <div ref={containerRef} className="pointer-events-none absolute inset-0" aria-hidden="true">
            {status !== "playing" && (
                <Image src={POSTER} alt="" fill loading={menuLoop ? "eager" : undefined} unoptimized sizes="100vw" className="object-cover" />
            )}
            {!menuLoop && status === "fallback" ? (
                <Image src={FALLBACK} alt="" fill unoptimized sizes="100vw" className="object-cover" />
            ) : (
                <video
                    ref={videoRef}
                    autoPlay
                    loop
                    muted
                    playsInline
                    preload="none"
                    disablePictureInPicture
                    disableRemotePlayback
                    className={`absolute inset-0 h-full w-full object-cover ${status === "playing" ? "opacity-100" : "opacity-0"}`}
                />
            )}
        </div>
    );
}
