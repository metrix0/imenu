"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { ArrowRight, Trophy } from "lucide-react";

import { AUTO_POPUP_PRIORITY, useAutoPopup } from "@/components/common/AutoPopupProvider";
import { ORDER_REALTIME_EVENT } from "@/components/restaurant-owner/OrderSoundProvider";
import { PanelIcon } from "@/components/ui/PanelIcon";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { IA_PLUS_BENEFITS } from "@/lib/addons/products";
import { supabase } from "@/lib/database/supabaseClient";
import { hasQrTableAccess } from "@/lib/qr-table/types";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";

const MIN_COMPLETED_ORDERS = 15;
const MAX_COMPLETED_ORDERS = 20;

export function isPlusOrderMilestoneEligible(completedOrders: number | null, hasPlus: boolean): boolean {
    return completedOrders !== null &&
        completedOrders >= MIN_COMPLETED_ORDERS &&
        completedOrders <= MAX_COMPLETED_ORDERS &&
        !hasPlus;
}

export default function OrderMilestonePlusPopup() {
    const router = useRouter();
    const restaurantId = useCreationStore(state => state.restaurantId);
    const [eligible, setEligible] = useState<{ restaurantId: string; orders: number } | null>(null);
    const shownRef = useRef<string | null>(null);

    useEffect(() => {
        setEligible(null);
        if (!restaurantId) return;

        let active = true;
        let checking = false;
        const shownKey = `imenu:plus-order-milestone-shown:v1:${restaurantId}`;

        const check = async () => {
            if (!active || checking || shownRef.current === restaurantId) return;
            checking = true;
            try {
                try {
                    if (window.localStorage.getItem(shownKey) === "true") {
                        setEligible(null);
                        return;
                    }
                } catch {
                    // The popup can still run without browser storage.
                }

                const [orders, plus] = await Promise.all([
                    supabase.from("orders").select("id", { count: "exact", head: true })
                        .eq("restaurant_id", restaurantId).eq("status", "done"),
                    supabase.from("restaurant_addons").select("status,current_period_ends_at")
                        .eq("restaurant_id", restaurantId).eq("product_key", "ia_plus").maybeSingle(),
                ]);
                if (!active || orders.error || plus.error) return;

                const count = orders.count;
                setEligible(isPlusOrderMilestoneEligible(count, hasQrTableAccess(plus.data))
                    ? { restaurantId, orders: count! }
                    : null);
            } finally {
                checking = false;
            }
        };

        const onOrdersChanged = () => { void check(); };
        const onFocus = () => {
            if (document.visibilityState === "visible") void check();
        };
        const onStorage = (event: StorageEvent) => {
            if (event.key === shownKey && event.newValue === "true") setEligible(null);
        };

        void check();
        window.addEventListener(ORDER_REALTIME_EVENT, onOrdersChanged);
        window.addEventListener("focus", onFocus);
        window.addEventListener("storage", onStorage);
        return () => {
            active = false;
            window.removeEventListener(ORDER_REALTIME_EVENT, onOrdersChanged);
            window.removeEventListener("focus", onFocus);
            window.removeEventListener("storage", onStorage);
        };
    }, [restaurantId]);

    const popup = useAutoPopup({
        id: `plus-order-milestone:${restaurantId || "none"}`,
        priority: AUTO_POPUP_PRIORITY.promotion - 1,
        enabled: Boolean(restaurantId && eligible?.restaurantId === restaurantId),
    });

    useEffect(() => {
        if (!popup.open || !restaurantId || shownRef.current === restaurantId) return;
        shownRef.current = restaurantId;
        try {
            window.localStorage.setItem(`imenu:plus-order-milestone-shown:v1:${restaurantId}`, "true");
        } catch {
            // Still only show once during this mount.
        }
    }, [popup.open, restaurantId]);

    const close = () => {
        popup.dismiss();
        setEligible(null);
    };

    return (
        <Modal height={520} open={popup.open} onClose={close} showCloseButton className="max-w-[480px] [&>[data-ui=modal-close]]:!rounded-full">
            <div className="border-b border-[#f3d7c7] bg-[linear-gradient(115deg,#fffaf6_0%,#fff1e8_54%,#ffdfca_100%)] px-6 pb-5 pt-6 sm:px-7">
                <div className="flex items-center gap-3 pr-7">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-[#c43700]">
                        <PanelIcon icon={Trophy} iconSize={22} aria-hidden="true" />
                    </span>
                    <h2 className="text-lg panel-type-lg font-bold panel-weight-medium text-gray-900 panel-text-primary">
                        Parabéns pelos seus {eligible?.orders ?? MIN_COMPLETED_ORDERS} pedidos!
                    </h2>
                </div>
                <div className="relative mt-5 h-8 w-32">
                    <Image src="/logos/PlusCombinationMarkLogo_Brand.png" alt="iMenu Plus" fill sizes="128px" className="object-contain object-left" />
                </div>
                <p className="mt-2 !text-[25px] font-bold !leading-[1.2] tracking-tight text-gray-900 panel-text-primary">
                    Restaurantes iMenu Plus vendem <strong className="font-bold text-[#c43700] whitespace-nowrap">3 vezes mais</strong>.
                </p>
                <p className="mt-2 text-[11px] leading-4 text-gray-500 panel-text-secondary">
                    Comparação de médias baseada em dados reais do iMenu.
                </p>
            </div>
            <div className="px-6 py-5 sm:px-7">
                <p className="text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">
                    Transforme seus primeiros pedidos em ainda mais vendas:
                </p>
                <ul className="mt-3 space-y-3">
                    {IA_PLUS_BENEFITS.filter(benefit => ["marketing", "sales", "whatsapp_ai"].includes(benefit.id)).map(benefit => (
                        <li key={benefit.id} className="flex items-center gap-3 text-sm panel-type-sm text-gray-700 panel-text-primary">
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-[#c43700]">
                                <PanelIcon icon={benefit.icon} iconSize={18} aria-hidden="true" />
                            </span>
                            {benefit.title}
                        </li>
                    ))}
                </ul>
                <Button
                    type="button"
                    className="mt-5 w-full"
                    rightIcon={<PanelIcon icon={ArrowRight} aria-hidden="true" />}
                    onClick={() => {
                        close();
                        router.push("/painel/planos");
                    }}
                >
                    Quero iMenu Plus
                </Button>
            </div>
        </Modal>
    );
}
