"use client";

import { createContext, useContext, useState } from "react";
import type { prepareReorder } from "@/lib/menu/reorder";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faRotateRight } from "@fortawesome/free-solid-svg-icons";
import Loader from "@/components/ui/Loader";
import TextButton from "@/components/ui/TextButton";
import Badge, { type BadgeVariant } from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import ListLoader from "@/components/ui/ListLoader";
import { useHistoryStore } from "@/lib/stores/costumer/historyStore";
import type { Order } from "@/lib/types/types";
import { formatPrice, promotionPrice } from "@/lib/utils/formatPrice";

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

type Review = Awaited<ReturnType<typeof prepareReorder>>;
export const ReorderContext = createContext<{
    prepare: (phone: string, orderId: string) => Promise<Review>;
    add: (items: Review["items"]) => void;
} | null>(null);

function RepeatOrder({ orderId }: { orderId: string }) {
    const reorder = useContext(ReorderContext);
    const phone = useHistoryStore(state => state.customer_phone);
    const [loading, setLoading] = useState(false);
    const [failed, setFailed] = useState(false);
    const [review, setReview] = useState<Review | null>(null);
    if (!reorder) return null;

    if (!review) return <div className="mt-0.5 -mb-1 flex flex-col items-start">
        {failed && <p role="alert" className="text-sm text-[var(--im-menu-error-text,#b91c1c)]">Não foi possível consultar o pedido.</p>}
        <TextButton unstyled disabled={loading} aria-busy={loading}
            className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded text-xs font-medium text-[var(--im-menu-link,#f14400)] hover:underline focus-visible:outline-2 disabled:cursor-wait"
            leftIcon={loading ? <Loader className="!size-3 !border-2" /> : <FontAwesomeIcon icon={faRotateRight} className="text-[11px]" />}
            onClick={async () => {
                setLoading(true);
                setFailed(false);
                try {
                    setReview(await reorder.prepare(phone, orderId));
                } catch {
                    setFailed(true);
                } finally {
                    setLoading(false);
                }
            }}>
            {loading ? "Conferindo itens…" : failed ? "Tentar novamente" : "Pedir novamente"}
        </TextButton>
    </div>;

    return <div className="mt-2 space-y-2 border-t border-[var(--im-menu-border,#e5e7eb)] pt-2 text-sm">
        {review.items.map(item => <div key={item.id}>
            <p className="flex justify-between gap-2 font-medium">
                <span>{item.qty}× {item.name}</span>
                <span className="shrink-0">{formatPrice(promotionPrice(item) ?? item.total_cents)}</span>
            </p>
            {item.selectedSubitems.map(extra => <p key={extra.subitemId} className="text-xs text-[var(--im-menu-muted,#626973)]">
                {extra.quantity ?? 1}× {extra.subitemName}
            </p>)}
        </div>)}
        {review.skipped.length > 0 && <p role="status" className="text-xs text-[var(--im-menu-warning-text,#92400e)]">
            {review.skipped.join(", ")} — {review.skipped.length === 1 ? "indisponível" : "indisponíveis"} com as opções escolhidas.
        </p>}
        {review.items.length ? (
            <p className="text-xs text-[var(--im-menu-muted,#626973)]">Preços atuais. Observações anteriores não incluídas.</p>
        ) : <p>Nenhum item disponível para repetir.</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
            <TextButton unstyled className="min-h-9 cursor-pointer text-sm font-medium text-[var(--im-menu-muted,#626973)] hover:underline" onClick={() => setReview(null)}>Voltar</TextButton>
            {review.items.length > 0 && <Button type="button" className="text-sm" onClick={() => reorder.add(review.items)}>Adicionar à sacola</Button>}
        </div>
    </div>;
}

export function HistoryOrderList({ orders, showLoyalty = false }: { orders: Order[]; showLoyalty?: boolean }) {
    if (!orders.length) return <p className="rounded-lg border border-dashed border-[var(--im-menu-border,#e5e7eb)] px-3 py-4 text-center text-sm text-[var(--im-menu-muted,#6b7280)]">Nenhum pedido encontrado.</p>;

    return <ul className="divide-y divide-[var(--im-menu-border,#e5e7eb)] rounded-lg border border-[var(--im-menu-border,#e5e7eb)]">
        {orders.map(order => {
            const status = orderStatuses[order.status];
            return <li key={order.id} className="px-3 py-2">
                <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium">Pedido #{order.display_id ?? order.id.slice(0, 4)}</p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--im-menu-muted,#6b7280)]">
                        <span>{new Date(order.created_at).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span>
                        {showLoyalty && (order.loyalty_points_used > 0 ? <Badge variant="info">Trocou {order.loyalty_points_used} pts</Badge>
                            : order.loyalty_credited ? <Badge variant="brand">+1 Selo</Badge>
                            : <span>Não pontuou</span>)}
                    </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-sm font-semibold">{formatPrice(order.total_cents)}</span>
                    {status && <Badge variant={status.variant}>{status.label}</Badge>}
                </div>
                </div>
                {order.status === "done" && <RepeatOrder orderId={order.id} />}
            </li>;
        })}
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
