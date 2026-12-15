"use client";
import { useEffect, useState } from "react";
import { crmRequest } from "@/lib/api/crm";
import { normalizeCustomerPhone, purchaseHabitLabel, visiblePurchaseHabits, type PurchaseHabit } from "@/lib/services/crmRules";
import type { CustomerRow } from "@/lib/services/crm";
import DataTable from "@/components/ui/DataTable";
import Pagination from "@/components/ui/Pagination";
import HybridModal from "@/components/ui/HybridModal";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Tooltip from "@/components/ui/Tooltip";
import InitialsAvatar from "@/components/ui/InitialsAvatar";
import { PanelIcon } from "@/components/ui/PanelIcon";

import { formatPrice } from "@/lib/utils/formatPrice";
import { formatPhone } from "@/lib/dev/dashboardFormat";
import { Trash2 as LucideTrash2, UserRound } from "lucide-react";

type CustomerMetrics = Pick<CustomerRow, "order_count" | "spending_cents" | "average_ticket_cents">;
type CustomerSelection = Pick<CustomerRow, "name"> & { phone: string | null } & Partial<CustomerMetrics>;

type Details = {
  customer: Pick<CustomerRow, "phone" | "name" | "address" | "opted_out_at"> | null;
  metrics: CustomerMetrics;
  favorites: { item_id: string; name: string; quantity: number }[];
  habits: PurchaseHabit[];
  orderTotal: number;
  orders: {
    id: string;
    display_id: number;
    status: string;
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
      <Button
        type="button"
        variant="secondary"
        iconOnly
        aria-label={`Abrir perfil de ${name}`}
        className="!border-transparent !bg-transparent !text-[#626973] hover:!bg-transparent hover:!text-[#1d1d1d]"
        leftIcon={<PanelIcon icon={UserRound} iconSize={18} />}
        onClick={event => { event.stopPropagation(); onClick(); }}
        onKeyDown={event => {
          if (event.key === "Enter" || event.key === " ") event.stopPropagation();
        }}
      />
    </Tooltip>
  );
}

export default function CustomerDetailsModal({ restaurantId, selected, open, onClose, onDelete }: {
  restaurantId: string;
  open: boolean;
  selected: CustomerSelection;
  onClose: () => void;
  onDelete?: () => void;
}) {
  const [favoritePage, setFavoritePage] = useState(0);
  const [orderPage, setOrderPage] = useState(0);
  const [details, setDetails] = useState<Details | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(true);
  const [detailsError, setDetailsError] = useState("");
  const phone = normalizeCustomerPhone(selected.phone);
  const metrics = details?.metrics ?? (
    selected.order_count !== undefined && selected.spending_cents !== undefined && selected.average_ticket_cents !== undefined
      ? { order_count: selected.order_count, spending_cents: selected.spending_cents, average_ticket_cents: selected.average_ticket_cents }
      : null
  );
  useEffect(() => {
    if (!open || !phone) return;
    setDetailsError("");
    const controller = new AbortController();
    setDetailsLoading(true);
    void crmRequest(
      `/api/customers?phone=${encodeURIComponent(phone)}&orderPage=${orderPage + 1}`,
      restaurantId,
      { signal: controller.signal },
    )
      .then(data => { if (!controller.signal.aborted) setDetails(data); })
      .catch(e => { if (!controller.signal.aborted) setDetailsError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setDetailsLoading(false); });
    return () => controller.abort();
  }, [restaurantId, phone, orderPage, open]);

  return (
      <HybridModal
        open={open}
        onClose={onClose}
        height={phone ? 0.85 : 0.28}
        className={phone ? undefined : "sm:!max-w-md"}
        contentClassName="overflow-y-auto"
      >
        <div className="space-y-5 px-5 py-6">
          <div className="flex items-center gap-3">
            <InitialsAvatar name={details?.customer?.name || selected.name || "Cliente"} colorKey={selected.phone} size="lg" />
            <div className="min-w-0">
              <h2 className="text-xl panel-type-xl font-bold panel-weight-medium">{(details?.customer?.name || selected.name) || "Cliente"}</h2>
              <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                {phone ? formatPhone(phone) : "Telefone não identificado"}
              </p>
            </div>
          </div>
          {phone && <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {[
              { label: "Pedidos", value: metrics ? String(metrics.order_count) : "—" },
              { label: "Total gasto", value: metrics ? formatPrice(metrics.spending_cents) : "—" },
              { label: "Ticket médio", value: metrics ? formatPrice(metrics.average_ticket_cents) : "—" },
            ].map(({ label, value }) => (
              <Card key={label} className="min-w-0 !p-3 sm:!p-4 !shadow-none">
                <p className="text-sm panel-type-sm font-medium text-gray-600 panel-text-secondary">{label}</p>
                <p className="mt-2 break-words text-lg sm:text-xl font-semibold tabular-nums tracking-tight text-gray-900 panel-text-primary">{value}</p>
              </Card>
            ))}
          </div>}
          {!phone ? (
            <p className="text-sm text-gray-600 panel-text-secondary">O histórico de compras aparece quando o telefone do contato é identificado.</p>
          ) : detailsError ? (
            <p role="alert" className="text-sm panel-type-sm text-red-600">
              {detailsError}
            </p>
          ) : !details ? (
            <p className="text-sm panel-type-sm text-gray-500 panel-text-secondary">Carregando histórico...</p>
          ) : (
            <>
              {details.customer?.address ? (
                <Card>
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
                </Card>
              ) : null}
              <div>
                <h3 className="mb-2 font-semibold panel-weight-medium tracking-normal">Hábitos de consumo</h3>
                <p className="mb-3 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                  Padrões de horário, produto e dia da semana de compra dos clientes.
                </p>
                {details.habits.length ? (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {visiblePurchaseHabits(details.habits).map((habit) => (
                      <div key={habit.kind}
                        className="rounded-lg panel-radius-card border panel-control-border border-[#e2e5e9] bg-[#f7f8fa] px-3 py-3">
                        <p className="text-sm panel-type-sm font-medium text-gray-900 panel-text-primary">
                          {purchaseHabitLabel(habit)}
                        </p>
                        <p className="mt-1 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                          {habit.count} dias com compras
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm panel-type-sm text-gray-500 panel-text-secondary">Nenhum hábito recorrente identificado.</p>
                )}
              </div>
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
              <div>
                <h3 className="mb-3 font-semibold panel-weight-medium tracking-normal">Últimos pedidos</h3>
                <DataTable
                  loading={detailsLoading}
                  rows={details.orders}
                  rowKey={(r) => r.id}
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
            </>
          )}
          {phone && onDelete && (
            <div className="flex justify-end">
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
      </HybridModal>
  );
}
