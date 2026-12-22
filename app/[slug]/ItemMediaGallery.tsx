"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Loader from "@/components/ui/Loader";
import { menuImageVariantUrl } from "@/lib/menu/itemImages";
import { faChevronRight } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { icons } from "@/lib/utils/fontawesome";
import type { PublicItemMedia } from "@/lib/menu/itemMedia";

const photoSizes = "(min-width: 768px) 50vw, 100vw";

function ProgressiveCover({ src, alt, className }: { src: string; alt: string; className: string }) {
    const preview = menuImageVariantUrl(src, 480);
    const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
    const [slow, setSlow] = useState(false);
    const [previewFailed, setPreviewFailed] = useState(false);

    useEffect(() => {
        if (!preview || preview === src || state !== "loading") return;
        const timer = window.setTimeout(() => setSlow(true), 200);
        return () => window.clearTimeout(timer);
    }, [preview, src, state]);

    if (!preview || preview === src) {
        return <Image src={src} alt={alt} fill sizes={photoSizes} loading="eager" className={className} draggable={false} />;
    }

    return (
        <>
            <Image src={previewFailed ? "/placeholders/item.png" : preview} alt="" aria-hidden="true" fill sizes={photoSizes} loading="eager" className={className} draggable={false} onError={() => setPreviewFailed(true)} />
            <Image
                src={src}
                alt={alt}
                fill
                sizes={photoSizes}
                loading="eager"
                fetchPriority="high"
                draggable={false}
                className={`${className} ${slow ? "motion-safe:transition-opacity motion-safe:duration-200" : ""} ${state === "ready" ? "opacity-100" : "opacity-0"}`}
                onLoad={() => setState("ready")}
                onError={() => setState("failed")}
            />
            {slow && state === "loading" && (
                <div role="status" aria-label="Carregando foto em alta resolução" className="pointer-events-none absolute top-7 right-16 flex h-8 w-8 items-center justify-center rounded-full bg-black/50">
                    <Loader className="!h-4 !w-4 !border-2" />
                </div>
            )}
        </>
    );
}

export default function ItemMediaGallery({ name, image, media = [] }: {
    name: string;
    image?: string | null;
    media?: PublicItemMedia[];
}) {
    const cover = image || "/placeholders/item.png";
    const videoSlide = media.find(slide => slide.type === "video");
    const photos: PublicItemMedia[] = [{ type: "image", url: cover }, ...media.filter(slide => slide.type === "image")];
    const slides = videoSlide ? [videoSlide, ...photos] : photos;
    const firstPhotoIndex = videoSlide ? 1 : 0;
    const container = useRef<HTMLDivElement>(null);
    const video = useRef<HTMLVideoElement>(null);
    const interacted = useRef(false);
    const [{ active, viewed }, setSlide] = useState({ active: 0, viewed: new Set([0]) });
    const [videoFailed, setVideoFailed] = useState(false);
    const activeVideoUrl = slides[active]?.type === "video" ? slides[active].url : null;

    const goTo = (index: number) => {
        const strip = container.current;
        if (!strip || !slides[index]) return;
        interacted.current = true;
        const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
        strip.scrollTo({ left: index * strip.clientWidth, behavior });
    };

    useEffect(() => {
        const element = video.current;
        if (!element) return;

        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
        const updatePlayback = () => {
            if (activeVideoUrl && !document.hidden && (!reducedMotion.matches || interacted.current)) {
                element.play().catch(() => undefined);
            } else {
                element.pause();
            }
        };
        updatePlayback();
        document.addEventListener("visibilitychange", updatePlayback);
        return () => document.removeEventListener("visibilitychange", updatePlayback);
    }, [activeVideoUrl]);

    const coverClass = "object-cover md:rounded-br-4xl";
    if (slides.length === 1) {
        return <ProgressiveCover key={cover} src={cover} alt={name} className={coverClass} />;
    }

    return (
        <>
            <div
                ref={container}
                aria-label={`Mídias de ${name}`}
                className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] md:rounded-br-4xl"
                onPointerDown={() => { interacted.current = true; }}
                onWheel={event => { if (event.deltaX) interacted.current = true; }}
                onScroll={event => {
                    const strip = event.currentTarget;
                    if (!strip.clientWidth) return;
                    const index = Math.max(0, Math.min(slides.length - 1, Math.round(strip.scrollLeft / strip.clientWidth)));
                    setSlide(previous => previous.active === index
                        ? previous
                        : { active: index, viewed: previous.viewed.has(index) ? previous.viewed : new Set([...previous.viewed, index]) });
                }}
            >
                {slides.map((slide, index) => (
                    <div key={index} className="relative h-full w-full shrink-0 snap-center">
                        {slide.type === "image" || videoFailed ? (
                            viewed.has(index) && (
                                index <= firstPhotoIndex
                                    ? <ProgressiveCover key={cover} src={cover} alt={name} className="object-cover" />
                                    : <Image src={slide.url} alt={`Foto ${index - firstPhotoIndex + 1} de ${name}`} fill sizes={photoSizes} loading="eager" className="object-cover" draggable={false} />
                            )
                        ) : (
                            <video
                                ref={video}
                                src={slide.url}
                                poster={cover}
                                preload="auto"
                                muted
                                playsInline
                                loop
                                aria-label={`Vídeo de ${name}`}
                                className="pointer-events-none h-full w-full object-cover"
                                onError={() => setVideoFailed(true)}
                            />
                        )}
                    </div>
                ))}
            </div>
            {[-1, 1].map(direction => {
                const label = direction === -1 ? "Mídia anterior" : "Próxima mídia";
                return (
                    <button type="button" key={direction} aria-label={label} disabled={!slides[active + direction]} className={`absolute top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full disabled:pointer-events-none ${direction === -1 ? "left-3" : "right-3"}`} onClick={() => goTo(active + direction)}>
                        <span className={`pointer-events-none flex h-7 w-7 items-center justify-center text-base text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.4)] motion-safe:transition-[opacity,scale] motion-safe:duration-200 motion-safe:ease-out ${slides[active + direction] ? "opacity-100 scale-100" : "opacity-0 scale-75"}`}>
                            <FontAwesomeIcon icon={direction === -1 ? icons.faChevronLeft : faChevronRight} />
                        </span>
                    </button>
                );
            })}
            <div className="absolute right-4 bottom-4 flex items-center px-1">
                {slides.map((slide, index) => (
                    <button key={index} type="button" aria-label={slide.type === "video" ? "Ver vídeo" : `Ver foto ${index - firstPhotoIndex + 1}`} aria-current={active === index} className="grid h-7 w-5 cursor-pointer place-items-center" onClick={() => goTo(index)}>
                        <span className={`h-1.5 w-1.5 rounded-full shadow-[0_0_2px_1px_rgba(0,0,0,0.65)] ${active === index ? "bg-white" : "bg-white/60"}`} />
                    </button>
                ))}
            </div>
        </>
    );
}
