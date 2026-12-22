"use client";

import Image from "next/image";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faPix } from "@fortawesome/free-brands-svg-icons";
import { faCreditCard, faMoneyBill } from "@fortawesome/free-solid-svg-icons";
import Badge from "@/components/ui/Badge";
import ModalMobile from "@/components/ui/HybridModal";
import { getOrderScheduleDate } from "@/lib/menu/orderAvailability";
import { isPhysicalPaymentMethod, normalizeAllowedPaymentMethods } from "@/lib/payments/deliveryMethods";
import type { Restaurant } from "@/lib/types/types";
import RestaurantWhatsappBadge, { type RestaurantWhatsapp } from "./RestaurantWhatsappBadge";
import RestaurantOrderHistory from "./OrderHistory";

const days = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
const paymentMethods = {
    pix: { label: "Pix", icon: faPix },
    "pix-entrega": { label: "Pix", icon: faPix },
    cartao: { label: "Cartão", icon: faCreditCard },
    "credito-entrega": { label: "Crédito", icon: faCreditCard },
    "debito-entrega": { label: "Débito", icon: faCreditCard },
    dinheiro: { label: "Dinheiro", icon: faMoneyBill },
} as const;

function PaymentMethods({ restaurant, tableOrder }: { restaurant: Restaurant; tableOrder: boolean }) {
    const allowed = normalizeAllowedPaymentMethods(restaurant.allowed_payment_methods);
    const online = allowed.filter(method => method === "pix" || method === "cartao");
    const physical = allowed.filter(isPhysicalPaymentMethod);
    const other = allowed.filter(method => !online.some(value => value === method) && !isPhysicalPaymentMethod(method));
    const groups = [
        { title: "Online", methods: online },
        { title: tableOrder ? "Na mesa" : restaurant.delivery_disabled ? "Na retirada" : "Na entrega", methods: physical },
        { title: "Outros", methods: other },
    ];

    return <section className="space-y-3" aria-label="Formas de pagamento">
        <h3 className="text-base font-semibold 2xl:text-lg">Formas de pagamento</h3>
        <div className="space-y-2.5">
            {groups.filter(group => group.methods.length).map(group => <div key={group.title} className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-start gap-1.5">
                <p className="py-1.5 text-xs font-medium text-[var(--im-menu-muted,#6b7280)]">{group.title}</p>
                <div className="flex min-w-0 flex-wrap gap-1.5">
                    {group.methods.map(method => {
                        const payment = paymentMethods[method as keyof typeof paymentMethods];
                        return <span key={method} className="inline-flex items-center gap-1.5 rounded-md border border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-surface,#fff)] px-2 py-1.5 text-xs font-medium text-[var(--im-menu-text-soft,#374151)]">
                            {payment && <FontAwesomeIcon icon={payment.icon} className="text-[var(--im-menu-muted,#6b7280)]" aria-hidden="true" />}
                            {payment?.label ?? method}
                        </span>;
                    })}
                </div>
            </div>)}
        </div>
    </section>;
}

export default function RestaurantInfoSheet({ open, onClose, restaurant, now, isOpen, nextOpening, whatsapp, tableOrder, showOrders, onOpenHistory }: {
    open: boolean;
    onClose: () => void;
    restaurant: Restaurant;
    now: Date;
    isOpen: boolean;
    nextOpening: string | null;
    whatsapp?: RestaurantWhatsapp | null;
    tableOrder: boolean;
    showOrders: boolean;
    onOpenHistory: () => void;
}) {
    const today = new Date(getOrderScheduleDate(now) + "T12:00:00Z").getUTCDay();

    return <ModalMobile open={open} onClose={onClose} height={0.93} handle xPadding={false}
        className="flex flex-col max-md:!bg-[var(--im-menu-soft,#f5f5f5)] md:!h-auto md:!max-w-lg md:!max-h-[86dvh]"
        contentClassName="!h-auto flex-1 min-h-0 bg-[var(--im-menu-surface,#fff)] !pb-0">
        <header className="flex items-center gap-3 border-b border-[var(--im-menu-border,#e5e7eb)] bg-[var(--im-menu-soft,#f5f5f5)] px-4 pb-4 pt-2 md:px-6 md:py-5 md:pr-14">
            {restaurant.logo_url && <Image src={restaurant.logo_url} alt="" width={48} height={48}
                className="size-12 shrink-0 rounded-full border border-[var(--im-menu-border,#e5e7eb)] object-cover" />}
            <div className="min-w-0 flex-1">
                <h2 className="break-words text-lg font-semibold leading-tight 2xl:text-xl">{restaurant.name}</h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Badge variant={isOpen ? "success" : "danger"}>{isOpen ? "Aberto agora" : "Fechado agora"}</Badge>
                    {!isOpen && nextOpening && <span className="text-xs text-[var(--im-menu-muted,#6b7280)]">{nextOpening}</span>}
                </div>
            </div>
        </header>

        <div className="space-y-6 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 md:px-6 md:pb-6">
            {!tableOrder && whatsapp && <RestaurantWhatsappBadge whatsapp={whatsapp} fullWidth />}

            {showOrders && <RestaurantOrderHistory restaurantId={restaurant.id} onOpenHistory={onOpenHistory} />}

            <section className="space-y-3" aria-label="Horários de atendimento">
                <h3 className="text-base font-semibold 2xl:text-lg">Horários de atendimento</h3>
                <div className="divide-y divide-[var(--im-menu-border,#e5e7eb)] overflow-hidden rounded-lg border border-[var(--im-menu-border,#e5e7eb)]">
                    {[1, 2, 3, 4, 5, 6, 0].map(day => {
                        const slots: { open: string; close: string }[] = Array.isArray(restaurant.availability_json?.[day]) ? restaurant.availability_json[day] : [];
                        return <div key={day} aria-current={day === today ? "date" : undefined}
                            className={`flex items-center justify-between gap-2 px-3 py-2 text-[13px] leading-5 ${day === today ? "bg-[var(--im-menu-soft,#f1f3f5)] font-semibold" : ""}`}>
                            <span className="shrink-0 text-[var(--im-menu-text-soft,#374151)]">{days[day]}{day === today && <span className="ml-1.5 text-[11px] font-medium text-[var(--im-menu-muted,#6b7280)]">Hoje</span>}</span>
                            <span className="min-w-0 text-right tabular-nums text-[var(--im-menu-muted,#4b5563)]">
                                {slots.length ? slots.map((slot, index) => <span key={index}>{index > 0 && " e "}<span className="whitespace-nowrap">{slot.open} – {slot.close}</span></span>) : "Fechado"}
                            </span>
                        </div>;
                    })}
                </div>
            </section>

            <PaymentMethods restaurant={restaurant} tableOrder={tableOrder} />
        </div>
    </ModalMobile>;
}
