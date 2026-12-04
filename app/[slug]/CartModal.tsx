"use client";

import type { ComponentProps } from "react";
import LegacyCartModal from "./CartModalLegacy";
import { useCheckoutStore } from "@/lib/stores/costumer/checkoutStore";
import { useCheckoutDeliveryConfig } from "@/components/costumer/CheckoutDeliveryFields";

type LegacyProps = Omit<ComponentProps<typeof LegacyCartModal>, "neighborhoodDeliveryRules" | "smallCityMode">;

export default function CartModal(props: LegacyProps) {
    const config = useCheckoutDeliveryConfig(props.restaurant, useCheckoutStore);
    return <LegacyCartModal {...props} {...config} />;
}
