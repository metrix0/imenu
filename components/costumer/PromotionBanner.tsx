import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faTag } from "@fortawesome/free-solid-svg-icons";
import Badge from "@/components/ui/Badge";
import {
  promotionDescription,
  type AutomaticPromotion,
  type PromotionProduct,
} from "@/lib/promotions/automatic";

export function PromotionBadge({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <Badge variant="success" className={`[&&]:!bg-[var(--im-menu-success-raised,#f0fdf4)] [&&]:!text-[var(--im-menu-success-text,#15803d)] [&&]:!ring-[var(--im-menu-success-border,#bbf7d0)] ${className}`}>
      {children}
    </Badge>
  );
}

export default function PromotionBanner({
  promotion,
  products,
  categories = [],
  applied = false,
}: {
  promotion: AutomaticPromotion;
  products: Pick<PromotionProduct, "id" | "name">[];
  categories?: { id: string; name: string }[];
  applied?: boolean;
}) {
  const description = promotionDescription(promotion, products, categories);
  return (
    <div
      className={`flex min-w-0 items-start gap-3 rounded-2xl panel-radius-card border panel-control-border p-3 transition-colors duration-300 ${applied ? "border-[var(--im-menu-success-border,#bbf7d0)] bg-[var(--im-menu-success-bg,#f0fdf4)]" : "border-[var(--im-menu-accent-border,#f1440033)] bg-[var(--im-menu-accent-soft,#f144000d)]"}`}
    >
      <span
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl panel-radius-card text-white transition-colors duration-300 ${applied ? "bg-[var(--im-menu-success-fill,#16a34a)]" : "bg-[var(--im-menu-action,#f14400)]"}`}
      >
        <FontAwesomeIcon icon={faTag} />
      </span>
      <div className="min-w-0 break-words">
        <div className="flex min-h-5 flex-wrap items-center gap-2">
          <p
            className={`text-xs panel-type-sm font-semibold panel-weight-medium tracking-wide sm:text-sm ${applied ? "text-[var(--im-menu-success-text,#15803d)]" : "text-[var(--im-menu-link,#f14400)]"}`}
          >
            PROMOÇÃO
          </p>
          {applied && (
            <PromotionBadge className="relative -top-px">Aplicada</PromotionBadge>
          )}
        </div>
        <div className="md:min-h-[1.625rem]">
          <p className="text-base panel-type-base font-semibold panel-weight-medium leading-snug text-[var(--im-menu-text,#111827)] sm:text-lg md:inline">
            {description.benefits.charAt(0).toUpperCase() +
              description.benefits.slice(1)}
          </p>
          <p className="mt-1 whitespace-pre-line text-sm panel-type-sm leading-relaxed text-[var(--im-menu-muted,#4b5563)] md:mt-0 md:inline">
            <span className="hidden md:inline" aria-hidden="true">&nbsp;·&nbsp;</span>
            Válida {description.conditions}.
          </p>
        </div>
      </div>
    </div>
  );
}
