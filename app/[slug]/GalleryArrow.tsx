import { faChevronRight } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { icons } from "@/lib/utils/fontawesome";

export default function GalleryArrow({ direction, label, disabled, onClick, compact = false }: {
    direction: -1 | 1;
    label: string;
    disabled: boolean;
    onClick: () => void;
    compact?: boolean;
}) {
    const position = direction === -1
        ? (compact ? "left-0" : "left-3")
        : (compact ? "right-0" : "right-3");

    return (
        <button
            type="button"
            aria-label={label}
            disabled={disabled}
            className={`absolute top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full pointer-events-auto disabled:pointer-events-none ${position}`}
            onClick={onClick}
        >
            <span className={`pointer-events-none flex h-7 w-7 items-center justify-center rounded-full text-base text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.4)] motion-safe:transition-[opacity,scale] motion-safe:duration-200 motion-safe:ease-out ${compact ? "bg-black/50" : ""} ${disabled ? "opacity-0 scale-75" : "opacity-100 scale-100"}`}>
                <FontAwesomeIcon icon={direction === -1 ? icons.faChevronLeft : faChevronRight} />
            </span>
        </button>
    );
}
