import { faWhatsapp } from "@fortawesome/free-brands-svg-icons";
import { faChevronRight } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

export type RestaurantWhatsapp = { href: string; formatted: string };

export default function RestaurantWhatsappBadge({ whatsapp, fullWidth = false }: { whatsapp: RestaurantWhatsapp; fullWidth?: boolean }) {
    return (
        <a
            href={whatsapp.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Abrir WhatsApp da loja no número ${whatsapp.formatted}`}
            className={`inline-flex items-center gap-2 border px-3 py-2 text-sm font-medium transition hover:border-[var(--im-menu-success-border,#bbf7d0)] hover:bg-[var(--im-menu-success-bg,#f0fdf4)] hover:text-[var(--im-menu-success-text,#15803d)] 2xl:text-lg ${fullWidth
                ? "min-h-11 w-full justify-between rounded-lg border-[var(--im-menu-success-border,#bbf7d0)] bg-[var(--im-menu-success-bg,#f0fdf4)] text-[var(--im-menu-success-text,#15803d)] hover:bg-[var(--im-menu-success-raised,#dcfce7)]"
                : "rounded-full border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-soft,#f9fafb)] text-[var(--im-menu-text-soft,#374151)]"}`}
        >
            <span className="inline-flex shrink-0 items-center gap-2">
                <FontAwesomeIcon icon={faWhatsapp} className="text-lg text-[var(--im-menu-success-text,#16a34a)] 2xl:text-xl" />
                {fullWidth ? "WhatsApp" : whatsapp.formatted}
            </span>
            {fullWidth && <span className="inline-flex items-center gap-2 text-right text-xs 2xl:text-sm">{whatsapp.formatted}<FontAwesomeIcon icon={faChevronRight} className="shrink-0 text-[10px]" aria-hidden="true" /></span>}
        </a>
    );
}
