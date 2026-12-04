"use client";

import MenuProductCard from "@/components/restaurant-owner/mesas/MenuProductCard";
import { IA_PLUS_PRICE_LABEL, IA_PLUS_BENEFITS, IA_PLUS_BONUSES } from "@/lib/addons/products";
import { getCouponPriceLabel } from "@/lib/addons/promoQr";

export default function IaPlusProductCard({ active, onLearnMore, presentation = "default", coupon, actionLabel }: { active: boolean; onLearnMore: () => void; presentation?: "default" | "plans"; coupon?: string; actionLabel?: string }) {
    const promoPrice = getCouponPriceLabel(coupon);
    return (
        <MenuProductCard
            presentation={presentation}
            actionLabel={actionLabel}
            variant="addon"
            cardClickable={false}
            name="iMenu Plus"
            logo="/logos/PlusCombinationMarkLogo_Brand.png"
            description={presentation === "plans" ? <>Usuários iMenu Plus vendem <strong>3 vezes</strong> mais que outros restaurantes.</> : "Venda mais com iMenu Plus."}
            priceLabel={promoPrice ?? IA_PLUS_PRICE_LABEL}
            originalPriceLabel={promoPrice ? IA_PLUS_PRICE_LABEL : undefined}
            priceSuffix={promoPrice ? "1º mês via Pix" : undefined}
            features={IA_PLUS_BENEFITS.map((benefit) => benefit.title)}
            featureDetails={presentation === "plans" ? IA_PLUS_BENEFITS : undefined}
            bonuses={IA_PLUS_BONUSES.map((bonus) => bonus.title)}
            bonusDetails={presentation === "plans" ? IA_PLUS_BONUSES : undefined}
            active={active}
            onLearnMore={onLearnMore}
        />
    );
}
