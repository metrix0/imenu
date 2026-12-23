"use client";
import { useEffect, useLayoutEffect, useState } from "react";
import { usePanelModalCache } from "@/components/restaurant-owner/PanelModalProvider";
import { crmRequest } from "@/lib/api/crm";
import { normalizeCustomerPhone, purchaseHabitLabel, visiblePurchaseHabits, type PurchaseHabit } from "@/lib/services/crmRules";
import type { CustomerRow } from "@/lib/services/crm";
import DataTable from "@/components/ui/DataTable";
import Pagination from "@/components/ui/Pagination";
import HybridModal from "@/components/ui/HybridModal";
import { useModalExitSnapshot } from "@/components/ui/Modal";
import OrderDetailsModal from "@/components/restaurant-owner/pedidos/OrderDetailsModal";
import type { Order } from "@/components/restaurant-owner/pedidos/OrdersTable";
import ModalFlowStep from "@/components/ui/ModalFlowStep";
import CollapsibleSection from "@/components/ui/CollapsibleSection";
import ListLoader from "@/components/ui/ListLoader";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { CustomerWhatsAppConversation } from "@/components/restaurant-owner/clientes/WhatsAppInbox";
import { useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import Button from "@/components/ui/Button";
import TextButton from "@/components/ui/TextButton";
import Tooltip from "@/components/ui/Tooltip";
import InitialsAvatar from "@/components/ui/InitialsAvatar";
import { PanelIcon } from "@/components/ui/PanelIcon";

import { formatPrice } from "@/lib/utils/formatPrice";
import { formatPhone } from "@/lib/dev/dashboardFormat";
import { Ban, Trash2 as LucideTrash2, UserRound, MessageCircle } from "lucide-react";

type CustomerMetrics = Pick<CustomerRow, "order_count" | "spending_cents" | "average_ticket_cents">;
type CustomerSelection = Pick<CustomerRow, "name" | "blocked"> & { phone: string | null; chatId?: string } & Partial<CustomerMetrics>;

type Details = {
  customer: Pick<CustomerRow, "phone" | "name" | "address" | "opted_out_at"> | null;
  metrics: CustomerMetrics;
  favorites: { item_id: string; name: string; quantity: number }[];
  habits: PurchaseHabit[];
  orderTotal: number;
  orders: {
    id: string;
    display_id: number;
    status: Order["status"];
    total_cents: number;
    created_at: string;
  }[];
};
const FAVORITES_PAGE_SIZE = 5;
const date = (value: string | null) =>
  value ? new Date(value).toLocaleDateString("pt-BR") : "—";
const statuses: Record<string, string> = {
  created: "Recebido",
  canceled: "Cancelado",
  pending_online_payment: "PIX pendente",
  pending_physical_payment: "Pagamento na entrega",
  paid: "Pago",
  preparing: "Preparando",
  delivering: "Em entrega",
  done: "Concluído",
};

export function CustomerProfileButton({ name, onClick, showTooltip = true }: { name: string; onClick: () => void; showTooltip?: boolean }) {
  return (
    <Tooltip text="Ver perfil do cliente" disabled={!showTooltip} parentClassName="!inline-flex shrink-0" tooltipClassName="!z-[100]">
      <TextButton
        type="button"
        iconOnly
        aria-label={`Abrir perfil de ${name}`}
        leftIcon={<PanelIcon icon={UserRound} iconSize={16} />}
        onClick={event => { event.stopPropagation(); onClick(); }}
        onKeyDown={event => {
          if (event.key === "Enter" || event.key === " ") event.stopPropagation();
        }}
      />
    </Tooltip>
  );
}

export default function CustomerDetailsModal({ restaurantId, selected, open, onClose, onBlock, onDelete }: {
  restaurantId: string;
  open: boolean;
  selected: CustomerSelection;
  onClose: () => void;
  onBlock?: () => void;
  onDelete?: () => void;
}) {
  const plus = useRestaurantPlus(restaurantId);
  const [dialog, setDialog] = useState<"conversation" | "plus" | null>(null);
  const [navigated, setNavigated] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<Details["orders"][number] | null>(null);
  const orderOpen = open && selectedOrder !== null;
  const retainedOrder = useModalExitSnapshot(orderOpen, open ? selectedOrder : null);
  useEffect(() => {
    if (!open) { setDialog(null); setNavigated(false); setSelectedOrder(null); }
  }, [open]);
  const [favoritePage, setFavoritePage] = useState(0);
  const [orderPage, setOrderPage] = useState(0);
  const phone = normalizeCustomerPhone(selected.phone);
  const cache = usePanelModalCache(restaurantId);
  const cacheKey = `${phone}:${orderPage}`;
  const [details, setDetails] = useState<Details | null>(() => phone ? cache?.read<Details>("customer", cacheKey) ?? null : null);
  const [detailsLoading, setDetailsLoading] = useState(!details);
  const [detailsError, setDetailsError] = useState("");
  const metrics = details?.metrics ?? (
    selected.order_count !== undefined && selected.spending_cents !== undefined && selected.average_ticket_cents !== undefined
      ? { order_count: selected.order_count, spending_cents: selected.spending_cents, average_ticket_cents: selected.average_ticket_cents }
      : null
  );
  useLayoutEffect(() => {
    if (!open || !phone) return;
    setDetailsError("");
    const controller = new AbortController();
    const cached = cache?.read<Details>("customer", cacheKey) ?? null;
    setDetails(cached);
    setDetailsLoading(!cached);
    void crmRequest(
      `/api/customers?phone=${encodeURIComponent(phone)}&orderPage=${orderPage + 1}`,
      restaurantId,
      { signal: controller.signal },
    )
      .then(data => { if (!controller.signal.aborted) { cache?.write("customer", cacheKey, data); setDetails(data); } })
      .catch(e => { if (!controller.signal.aborted) { cache?.remove("customer", cacheKey); setDetails(null); setDetailsError(e.message); } })
      .finally(() => { if (!controller.signal.aborted) setDetailsLoading(false); });
    return () => controller.abort();
  }, [restaurantId, phone, orderPage, open, cache, cacheKey]);

  const activeDialog = dialog === "conversation" && plus === false ? "plus" : dialog;
  return (
    <>
      <HybridModal
        open={open && activeDialog !== "plus" && !retainedOrder}
        onClose={onClose}
        height={phone || activeDialog === "conversation" ? 0.75 : 0.38}
        handle={false} dragRegionHeight={12} xPadding={false}
        className={`md:[&>.panel-modal-body]:!overflow-hidden max-md:[&>[data-ui=modal-close]]:!top-3.5 ${!phone && activeDialog !== "conversation" ? "sm:!max-w-md" : ""}`}
        contentClassName="!p-0 !overflow-hidden"
      >
        <div className="h-full min-h-0 overflow-hidden">
        {activeDialog === "conversation" && (selected.chatId || phone) ? (
          <ModalFlowStep key="conversation" animate>
            <CustomerWhatsAppConversation restaurantId={restaurantId} selection={selected.chatId ? { chatId: selected.chatId } : { phone: phone! }}
              onBack={() => setDialog(null)} />
          </ModalFlowStep>
        ) : (
        <ModalFlowStep key="profile" reverse animate={navigated}>
        <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:auto] [scrollbar-gutter:stable_both-edges] [&::-webkit-scrollbar]:w-1.5">
        <div className="space-y-5 px-5 py-5 sm:px-6 sm:py-6">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 pr-9 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
            <InitialsAvatar name={details?.customer?.name || selected.name || "Cliente"} colorKey={selected.phone} size="lg" />
            <div className="min-w-0 flex-1">
              <h2 title={details?.customer?.name || selected.name || "Cliente"} className="truncate !pr-0 text-xl panel-type-xl font-bold panel-weight-medium">{(details?.customer?.name || selected.name) || "Cliente"}</h2>
              <p title={phone ? formatPhone(phone) : "Telefone não identificado"} className="mt-1 truncate text-sm panel-type-sm text-gray-500 panel-text-secondary">
                {phone ? formatPhone(phone) : "Telefone não identificado"}
              </p>
            </div>
            {(phone || selected.chatId) && <Button type="button" variant="secondary" className="max-sm:col-span-2 max-sm:justify-self-start" disabled={plus === null} leftIcon={<PanelIcon icon={MessageCircle} />} onClick={() => { if (plus) setNavigated(true); setDialog(plus ? "conversation" : "plus"); }}>Ver conversa</Button>}
          </div>
          {phone && <div className="grid grid-cols-3 gap-3 rounded-lg panel-radius-card bg-[var(--im-menu-soft,#f5f5f5)] px-3 py-4 sm:px-4">
            {[
              { label: "Pedidos", value: metrics ? String(metrics.order_count) : "—" },
              { label: "Total gasto", value: metrics ? formatPrice(metrics.spending_cents) : "—" },
              { label: "Ticket médio", value: metrics ? formatPrice(metrics.average_ticket_cents) : "—" },
            ].map(({ label, value }) => (
              <div key={label} className="min-w-0">
                <p className="text-xs panel-type-xs text-gray-600 panel-text-secondary">{label}</p>
                <p className="mt-1 break-words text-base sm:text-xl font-semibold tabular-nums tracking-tight text-gray-900 panel-text-primary">{value}</p>
              </div>
            ))}
          </div>}
          {!phone ? (
            <p className="text-sm text-gray-600 panel-text-secondary">O histórico de compras aparece quando o telefone do contato é identificado.</p>
          ) : detailsError ? (
            <p role="alert" className="text-sm panel-type-sm text-red-600">
              {detailsError}
            </p>
          ) : !details ? (
            <ListLoader lines={3} />
          ) : (
            <>
              <div>
                <h3 className="mb-2 font-semibold panel-weight-medium tracking-normal">Hábitos de consumo</h3>
                {details.habits.length ? (
                  <div className="divide-y divide-[var(--im-menu-border,#e2e5e9)]">
                    {visiblePurchaseHabits(details.habits).map((habit) => (
                      <div key={habit.kind}
                        className="flex flex-wrap items-baseline justify-between gap-1 py-2">
                        <p className="text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">
                          {purchaseHabitLabel(habit)}
                        </p>
                        <p className="text-xs panel-type-xs text-gray-500 panel-text-secondary">
                          {habit.count} dias com compras
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm panel-type-sm text-gray-500 panel-text-secondary">Nenhum hábito recorrente identificado.</p>
                )}
              </div>
              <div className="max-sm:[&_th]:!px-2 max-sm:[&_td]:!px-2">
                <h3 className="mb-3 font-semibold panel-weight-medium tracking-normal">Últimos pedidos</h3>
                <DataTable
                  loading={detailsLoading}
                  rows={details.orders}
                  rowKey={(r) => r.id}
                  onRowClick={setSelectedOrder}
                  columns={[
                    {
                      key: "id",
                      label: "Pedido",
                      render: (r) => `#${r.display_id || r.id.slice(0, 8)}`,
                    },
                    {
                      key: "date",
                      label: "Data",
                      render: (r) => date(r.created_at),
                    },
                    {
                      key: "status",
                      label: "Status",
                      render: (r) => statuses[r.status] || r.status,
                    },
                    {
                      key: "value",
                      label: "Valor",
                      render: (r) => formatPrice(r.total_cents),
                    },
                  ]}
                />
                {details.orderTotal > 10 && (
                  <Pagination
                    page={orderPage}
                    pageCount={Math.ceil(details.orderTotal / 10)}
                    onChange={setOrderPage}
                    disabled={detailsLoading}
                  />
                )}
              </div>
              <CollapsibleSection title="Mais informações" compactHeader inlineChevron>
              {details.customer?.address ? (
                <div>
                  <h3 className="font-semibold panel-weight-medium tracking-normal">Último endereço</h3>
                  <p className="mt-2 text-sm panel-type-sm text-gray-600 panel-text-secondary">
                    {details.customer.address.formatted ||
                      [
                        details.customer.address.rua,
                        details.customer.address.numero,
                        details.customer.address.bairro,
                        details.customer.address.cidade,
                        details.customer.address.estado,
                        details.customer.address.cep,
                        details.customer.address.complemento,
                      ]
                        .filter(Boolean)
                        .join(", ")}
                  </p>
                </div>
              ) : null}
              <div>
                <h3 className="mb-3 font-semibold panel-weight-medium tracking-normal">Produtos favoritos</h3>
                <DataTable
                  rows={details.favorites.slice(favoritePage * FAVORITES_PAGE_SIZE, (favoritePage + 1) * FAVORITES_PAGE_SIZE)}
                  rowKey={(r) => r.item_id || r.name}
                  emptyMessage="Ainda sem produtos comprados."
                  columns={[
                    { key: "name", label: "Produto", render: (r) => r.name },
                    {
                      key: "qty",
                      label: "Quantidade comprada",
                      render: (r) => r.quantity,
                    },
                  ]}
                />
                {details.favorites.length > FAVORITES_PAGE_SIZE && (
                  <Pagination
                    page={favoritePage}
                    pageCount={Math.ceil(details.favorites.length / FAVORITES_PAGE_SIZE)}
                    onChange={setFavoritePage}
                  />
                )}
              </div>
              </CollapsibleSection>
            </>
          )}
          {phone && onDelete && (
            <div className="flex flex-wrap justify-start gap-2">
              {onBlock && <Button variant="secondary" onClick={onBlock} leftIcon={<PanelIcon icon={Ban} />}>
                {selected.blocked ? "Desbloquear cliente" : "Bloquear cliente"}
              </Button>}
              <Button
                variant="secondary"
                onClick={onDelete}
                className="text-red-600 hover:bg-red-50 border-red-200"
               leftIcon={<PanelIcon icon={LucideTrash2} />}>
                 Excluir
              </Button>
            </div>
          )}
        </div>
        </div>
        </ModalFlowStep>
        )}
        </div>
      </HybridModal>
      {retainedOrder && (
        <OrderDetailsModal key={retainedOrder.id} isOpen={orderOpen} orderSummary={retainedOrder}
          onClose={() => setSelectedOrder(null)} onBackToProfile={() => setSelectedOrder(null)} />
      )}
      <IaPlusSalesModal open={open && activeDialog === "plus"} onClose={() => setDialog(null)} restaurantId={restaurantId}
        contextFeature="conversas" contextMessage="Consulte o histórico de conversas dos seus clientes pelo WhatsApp com o iMenu Plus."
        onPaid={() => window.location.reload()} />
    </>
  );
}
