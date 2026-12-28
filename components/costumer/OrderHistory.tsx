"use client";

import { createContext, useContext } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faBagShopping } from "@fortawesome/free-solid-svg-icons";
import TextButton from "@/components/ui/TextButton";
import Badge, { type BadgeVariant } from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import ListLoader from "@/components/ui/ListLoader";
import { useHistoryStore, type HistoryOrder } from "@/lib/stores/costumer/historyStore";
import { CollapsibleChevron, CollapsibleContent, useCollapsible } from "@/components/ui/CollapsibleSection";
import { formatPrice } from "@/lib/utils/formatPrice";

function formatPhone(value: string): string {
    let digits = value.replace(/\D/g, "");
    if (/^55\d{10,11}$/.test(digits)) digits = digits.slice(2);
    digits = digits.slice(0, 11);
    if (digits.length <= 2) return digits ? `(${digits}` : "";
    if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    const split = digits.length === 10 ? 6 : 7;
    return `(${digits.slice(0, 2)}) ${digits.slice(2, split)}-${digits.slice(split)}`;
}

const orderStatuses: Record<string, { label: string; variant: BadgeVariant }> = {
    pending_online_payment: { label: "Aguardando pagamento", variant: "warning" },
    pending_physical_payment: { label: "Aguardando confirmação", variant: "warning" },
    paid: { label: "Aguardando confirmação", variant: "warning" },
    preparing: { label: "Preparando", variant: "info" },
    delivering: { label: "Em andamento", variant: "purple" },
    done: { label: "Concluído", variant: "success" },
    canceled: { label: "Cancelado", variant: "danger" },
};

export function HistoryPhoneLookup({ restaurantId, loyalty = false, compact = false }: {
    restaurantId: string;
    loyalty?: boolean;
    compact?: boolean;
}) {
    const { customer_phone, setPhone, fetchHistory, loading, error } = useHistoryStore();
    const valid = [10, 11].includes(customer_phone.replace(/\D/g, "").length);
    return (
        <form className={compact ? "space-y-2" : "space-y-4"} onSubmit={event => {
            event.preventDefault();
            if (valid && !loading) void fetchHistory(restaurantId);
        }}>
            {!loyalty && !compact && <p className="text-center font-medium text-[var(--im-menu-muted,#4b5563)]">Digite seu WhatsApp para consultar seus pedidos.</p>}
            <div className={compact ? "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2" : "space-y-4"}>
                <Input
                    label={loyalty ? "Use seu número do celular para consultar suas compras." : undefined}
                    placeholder={compact ? "Seu WhatsApp" : "(00) 00000-0000"}
                    value={customer_phone}
                    onChange={event => setPhone(formatPhone(event.target.value))}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    maxLength={15}
                    disabled={loading}
                    aria-label={loyalty ? undefined : "Número do celular"}
                    className={compact ? "min-h-11 !py-2.5 text-base" : loyalty ? undefined : "text-center text-lg tracking-widest"}
                />
                {!compact && error && <p role="alert" className="text-center text-sm text-[var(--im-menu-error-text,#ef4444)]">{error}</p>}
                <Button type="submit" loading={loading} disabled={!valid || loading} className={compact ? "min-h-11 !px-3 text-sm disabled:opacity-50" : "mt-4 w-full disabled:opacity-50"}>
                    {compact ? "Consultar" : loyalty ? "Consultar minhas compras" : "Consultar pedidos"}
                </Button>
            </div>
            {compact && error && <p role="alert" className="text-xs text-[var(--im-menu-error-text,#ef4444)]">{error}</p>}
            {!compact && <p className="px-4 text-center text-xs text-[var(--im-menu-subtle,#9ca3af)]">
                O número é usado somente para localizar seus pedidos{loyalty ? " e seu saldo" : ""} neste restaurante.
            </p>}
        </form>
    );
}

export const ReorderContext = createContext<((orderId: string) => void) | null>(null);

function OrderDetails({ order }: { order: HistoryOrder }) {
    const delivery = Number(order.delivery_cents ?? 0);
    const serviceFee = Number(order.service_fee_cents) || 0;
    const discount = Number(order.subtotal_cents ?? 0) + delivery + serviceFee - order.total_cents;
    const fulfillment = order.is_delivery === "retirada" ? "Retirada" : order.is_delivery === "mesa" ? "Mesa" : "Balcão";

    return <div className="space-y-3 py-3 text-sm">
        {order.items?.length ? order.items.map(item => (
            <div key={item.id}>
                <p className="flex justify-between gap-2">
                    <span>{item.quantity}× {item.name}</span>
                    <span className="shrink-0">{formatPrice(item.total_cents)}</span>
                </p>
                {item.extras.map((extra, index) => (
                    <p key={index} className="text-xs text-[var(--im-menu-muted,#626973)]">
                        {extra.quantity ?? 1}× {extra.name}
                    </p>
                ))}
            </div>
        )) : <p className="text-xs">Detalhes dos itens indisponíveis.</p>}
        <div className="space-y-1 text-xs text-[var(--im-menu-muted,#626973)]">
            {order.subtotal_cents != null && <p className="flex justify-between">Subtotal <span>{formatPrice(order.subtotal_cents)}</span></p>}
            {order.is_delivery === "entrega" || delivery > 0
                ? <p className="flex justify-between">Entrega <span>{delivery ? formatPrice(delivery) : "Grátis"}</span></p>
                : order.is_delivery && <p>{fulfillment}</p>}
            {discount > 0 && <p className="flex justify-between">Desconto <span>−{formatPrice(discount)}</span></p>}
            {serviceFee > 0 && <p className="flex justify-between">Taxa de serviço <span>{formatPrice(serviceFee)}</span></p>}
        </div>
    </div>;
}

function HistoryRow({ order, showLoyalty }: { order: HistoryOrder; showLoyalty: boolean }) {
    const status = orderStatuses[order.status];
    const reorder = useContext(ReorderContext);
    const details = useCollapsible();

    return <li className="px-4 py-4 md:px-5">
        <button {...details.triggerProps} className="flex w-full cursor-pointer items-start justify-between gap-2 text-left">
            <span className="min-w-0 space-y-2">
                <span className="flex items-center gap-1.5 text-sm font-medium md:text-base">
                    Pedido #{order.display_id ?? order.id.slice(0, 4)}
                    <CollapsibleChevron expanded={details.expanded} size="sm" className="text-[var(--im-menu-muted,#626973)]" />
                </span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--im-menu-muted,#6b7280)]">
                    <span>{new Date(order.created_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span>
                    {showLoyalty && (order.loyalty_points_used > 0 ? <Badge variant="info">Trocou {order.loyalty_points_used} pts</Badge>
                        : order.loyalty_credited ? <Badge variant="brand">+1 Selo</Badge>
                        : <span>Não pontuou</span>)}
                </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-2">
                <span className="text-sm font-semibold md:text-base">{formatPrice(order.total_cents)}</span>
                {status && <Badge variant={status.variant}>{status.label}</Badge>}
            </span>
        </button>
        <CollapsibleContent id={details.contentId} expanded={details.expanded}>
            <OrderDetails order={order} />
        </CollapsibleContent>
        {order.status === "done" && reorder && (
            <TextButton unstyled className="mt-1 -mb-1 inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded text-xs font-medium text-[var(--im-menu-link,#f14400)] hover:underline focus-visible:outline-2 md:text-sm"
                onClick={() => reorder(order.id)} leftIcon={<FontAwesomeIcon icon={faBagShopping} />}>
                Pedir novamente
            </TextButton>
        )}
    </li>;
}

export function HistoryOrderList({ orders, showLoyalty = false }: { orders: HistoryOrder[]; showLoyalty?: boolean }) {
    if (!orders.length) return <p className="rounded-lg border border-dashed border-[var(--im-menu-border,#e5e7eb)] px-3 py-4 text-center text-sm text-[var(--im-menu-muted,#6b7280)]">Nenhum pedido encontrado.</p>;

    return <ul className="divide-y divide-[var(--im-menu-border,#e5e7eb)] rounded-lg border border-[var(--im-menu-border,#e5e7eb)]">
        {orders.map(order => <HistoryRow key={order.id} order={order} showLoyalty={showLoyalty} />)}
    </ul>;
}

export default function RestaurantOrderHistory({ restaurantId, onOpenHistory }: { restaurantId: string; onOpenHistory: () => void }) {
    const { restaurantId: loadedRestaurantId, step, loading, orders, reset } = useHistoryStore();
    const identified = loadedRestaurantId === restaurantId && step === "view_history";

    return <section className="space-y-3" aria-label="Histórico de pedidos">
        <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold 2xl:text-lg">Seus pedidos</h3>
            {identified && <button type="button" className="cursor-pointer text-xs font-medium text-[var(--im-menu-link,#f14400)]" onClick={reset}>Trocar número</button>}
        </div>
        {loading ? <div aria-busy="true" aria-label="Carregando pedidos"><ListLoader lines={2} /></div> : identified ? <>
            <HistoryOrderList orders={orders.slice(0, 2)} />
            {orders.length > 2 && <Button variant="secondary" type="button" className="w-full text-sm" onClick={onOpenHistory}>Ver todo o histórico</Button>}
        </> : <HistoryPhoneLookup restaurantId={restaurantId} compact />}
    </section>;
}
