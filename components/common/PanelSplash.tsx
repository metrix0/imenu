export default function PanelSplash({ active }: { active: boolean }) {
    return (
        <div
            data-panel-splash
            data-active={active}
            role={active ? "status" : undefined}
            aria-label={active ? "Carregando o iMenu" : undefined}
            aria-hidden={!active}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-white"
        >
            <div className="flex flex-col items-center gap-6">
                <img
                    src="/logos/CombinationMarkLogo_Brand.png"
                    alt=""
                    width={168}
                    height={57}
                    fetchPriority="high"
                    className="panel-splash-logo h-auto w-[168px]"
                />
                <div aria-hidden="true" className="h-1 w-20 overflow-hidden rounded-full bg-[#fff1ea]">
                    <div className="panel-splash-progress h-full w-1/2 rounded-full bg-brand" />
                </div>
            </div>
            <style>{`
                [data-panel-splash] {
                    opacity: 0;
                    visibility: hidden;
                    pointer-events: none;
                    transition: opacity 180ms ease, visibility 180ms;
                }
                [data-panel-splash][data-active="true"] {
                    animation: panel-splash-show 0s 200ms both;
                }
                @keyframes panel-splash-show {
                    from { opacity: 0; visibility: hidden; pointer-events: none; }
                    to { opacity: 1; visibility: visible; pointer-events: auto; }
                }
                [data-panel-splash][data-active="false"] {
                    opacity: 0;
                    visibility: hidden;
                    pointer-events: none;
                }
                .panel-splash-logo {
                    animation: panel-splash-reveal 480ms cubic-bezier(.2,.75,.2,1) 200ms both;
                }
                .panel-splash-progress {
                    animation: panel-splash-progress 1050ms ease-in-out 200ms infinite backwards;
                }
                @keyframes panel-splash-reveal {
                    from { clip-path: inset(0 78% 0 0); transform: translateX(39%); }
                    to { clip-path: inset(0); transform: translateX(0); }
                }
                @keyframes panel-splash-progress {
                    0% { transform: translateX(-100%); }
                    100% { transform: translateX(200%); }
                }
                [data-panel-splash][data-active="false"] .panel-splash-progress {
                    animation-play-state: paused;
                }
                @media (prefers-reduced-motion: reduce) {
                    [data-panel-splash] { transition: none; }
                    .panel-splash-logo, .panel-splash-progress { animation: none; }
                    .panel-splash-progress { transform: translateX(50%); }
                }
            `}</style>
        </div>
    );
}
