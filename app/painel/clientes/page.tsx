"use client";
import { PageHeader } from "@/components/ui/SaveStatus";
import { useEffect, useState } from "react";
import { useCreationStore } from "@/lib/stores/restaurant-owner/creationStore";
import { crmRequest } from "@/lib/api/crm";
import { CUSTOMER_SEGMENTS, purchaseHabitLabel, visiblePurchaseHabits } from "@/lib/services/crmRules";
import type { CustomerRow } from "@/lib/services/crm";
import DataTable from "@/components/ui/DataTable";
import CustomerDetailsModal from "@/components/restaurant-owner/clientes/CustomerDetailsModal";
import { PanelModalSlot, usePanelModalCache } from "@/components/restaurant-owner/PanelModalProvider";
import Input from "@/components/ui/Input";
import Dropdown from "@/components/ui/Dropdown";
import Pagination from "@/components/ui/Pagination";
import CustomerBlocksDialog from "@/components/restaurant-owner/clientes/CustomerBlocksDialog";
import Button from "@/components/ui/Button";
import { Ban, Search } from "lucide-react";
import Badge from "@/components/ui/Badge";
import { useModalExitSnapshot } from "@/components/ui/Modal";
import ConfirmModal from "@/components/ui/ConfirmModal";
import Toast from "@/components/ui/Toast";
import { formatPrice } from "@/lib/utils/formatPrice";
import { formatPhone } from "@/lib/dev/dashboardFormat";
import InitialsAvatar from "@/components/ui/InitialsAvatar";
import PanelFeatureCallout from "@/components/ui/PanelFeatureCallout";
import { PanelIcon } from "@/components/ui/PanelIcon";

const date = (value: string | null) =>
  value ? new Date(value).toLocaleDateString("pt-BR") : "—";
export default function ClientesPage() {
  const id = useCreationStore((s) => s.restaurantId);
  const modalCache = usePanelModalCache(id);
  const [rows, setRows] = useState<CustomerRow[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [search, setSearch] = useState(""),
    [segment, setSegment] = useState(""),
    [sortKey, setSortKey] = useState("last"),
    [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc"),
    [page, setPage] = useState(1),
    [total, setTotal] = useState(0),
    [refreshKey, setRefreshKey] = useState(0);
  const [selected, setSelected] = useState<CustomerRow | null>(null);
  const [blocks, setBlocks] = useState<CustomerRow | "list" | null>(null);
  const displayedBlocks = useModalExitSnapshot(Boolean(blocks), blocks);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [customerToDelete, setCustomerToDelete] = useState<CustomerRow | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    setRows([]);
    const timer = setTimeout(() => {
      void crmRequest(
        `/api/customers?search=${encodeURIComponent(search)}&segment=${encodeURIComponent(segment)}&sort=${encodeURIComponent(`${sortKey}:${sortDirection}`)}&page=${page}`,
        id,
        { signal: controller.signal },
      )
        .then((data) => {
          setRows(data.customers);
          setTotal(data.total);
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [id, search, segment, sortKey, sortDirection, page, refreshKey]);
  const handleSort = (key: string) => {
    if (key === sortKey) {
      setSortDirection((current) => current === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDirection(key === "name" || key === "segment" ? "asc" : "desc");
    }
    setPage(1);
  };
  const handleDeleteCustomer = async () => {
    if (!id || !customerToDelete || isDeleting) return;
    setIsDeleting(true);
    try {
      await crmRequest(
        `/api/customers?phone=${encodeURIComponent(customerToDelete.phone)}`,
        id,
        { method: "DELETE" },
      );
      modalCache?.clear("customer");
      setCustomerToDelete(null);
      setToast({ message: "Cliente excluído.", type: "success" });
      if (page > 1 && rows.length === 1) {
        setPage(page - 1);
      } else {
        setRefreshKey((current) => current + 1);
      }
    } catch (error) {
      setToast({
        message: error instanceof Error ? error.message : "Não foi possível excluir o cliente.",
        type: "error",
      });
    } finally {
      setIsDeleting(false);
    }
  };
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 pb-20 pt-8 sm:px-6">
      <PageHeader title="Clientes" description="Conheça quem compra de você e acompanhe cada relacionamento."
        rowClassName="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
        actionsClassName="shrink-0"
        actions={<Button variant="secondary" disabled={!id} leftIcon={<PanelIcon icon={Ban} />} onClick={() => setBlocks("list")}>Clientes bloqueados</Button>} />
      {id && displayedBlocks && <CustomerBlocksDialog key={`${id}:${displayedBlocks === "list" ? "list" : displayedBlocks.phone}`}
        dialogOpen={Boolean(blocks)} restaurantId={id} profile={displayedBlocks === "list" ? null : displayedBlocks}
        onClose={() => setBlocks(null)} onChange={message => {
          setToast({ message, type: "success" });
          setRefreshKey(key => key + 1);
        }} />}
      <div className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(180px,1fr)] sm:gap-4">
        <div className="min-w-0">
          <Input
            label="Buscar cliente"
            placeholder="Nome ou celular"
            icon={<PanelIcon icon={Search} />}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <Dropdown
          label="Classificação"
          value={segment}
          onChange={(e) => {
            setSegment(e.target.value);
            setPage(1);
          }}
          options={[
            { value: "", label: "Todos os clientes" },
            ...CUSTOMER_SEGMENTS.map((x) => ({ value: x, label: x })),
          ]}
        />
      </div>
      {error ? (
        <p role="alert" className="text-sm panel-type-sm text-red-600">
          {error}
        </p>
      ) : null}
      <div className="[&_[data-ui=table]::-webkit-scrollbar]:h-[6px] [&_table]:table-fixed [&_table]:min-w-[1020px] [&_th]:whitespace-nowrap [&_td]:whitespace-nowrap [&_th]:px-2 [&_td]:px-2">
      <DataTable
        loading={loading}
        sortKey={sortKey}
        sortDirection={sortDirection}
        onSort={handleSort}
        rows={rows}
        rowKey={(r) => r.phone}
        onRowClick={(customer) => {
          setSelected(customer);
          setDetailsOpen(true);
        }}
        emptyMessage={
          search || segment
            ? "Nenhum cliente encontrado com estes filtros."
            : "Seus clientes aparecerão aqui automaticamente quando fizerem pedidos."
        }
        columns={[
          {
            key: "name",
            className: "w-[24%]",
            sortable: true,
            label: "Cliente",
            render: (r) => (
              <div className="flex items-center gap-3">
                <InitialsAvatar name={r.name} colorKey={r.phone} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-gray-900 panel-text-primary" title={r.name || "Sem nome"}>
                    {r.name || "Sem nome"}
                  </p>
                  <p className="mt-1 whitespace-nowrap text-gray-500 panel-text-secondary">{formatPhone(r.phone)}</p>
                </div>
              </div>
            ),
          },
          {
            key: "orders",
            className: "w-[13%]",
            sortable: true,
            label: "Pedidos",
            render: (r) => (
              <div className="flex items-center gap-2">
                <span className="min-w-[2ch] shrink-0">{r.order_count}</span>
                <Badge
                  variant={
                    r.segment === "Destaque"
                      ? "brand"
                      : r.segment === "Em risco"
                        ? "warning"
                        : r.segment === "Inativo"
                          ? "neutral"
                          : r.segment === "Frequente"
                            ? "info"
                            : "success"
                  }
                >
                  {r.segment}
                </Badge>
              </div>
            ),
          },
          {
            key: "spent",
            className: "w-[10%] px-1.5!",
            sortable: true,
            label: "Total gasto",
            render: (r) => formatPrice(r.spending_cents),
          },
          {
            key: "ticket",
            className: "w-[11%] px-1.5!",
            sortable: true,
            label: "Ticket médio",
            render: (r) => formatPrice(r.average_ticket_cents),
          },
          {
            key: "last",
            className: "w-[12%] px-1.5!",
            sortable: true,
            label: "Última compra",
            render: (r) => date(r.last_purchase),
          },
          {
            key: "habits",
            className: "w-[15%]",
            label: "Hábitos de consumo",
            render: (r) => {
              const summary = visiblePurchaseHabits(r.habits).map(purchaseHabitLabel).join(" · ");
              return summary
                ? <span title={summary} className="block w-full truncate">{summary}</span>
                : <span className="text-gray-400">—</span>;
            },
          },
          {
            key: "favorite",
            className: "w-[15%]",
            label: "Favorito",
            render: (r) => r.favorite_product ? (
              <span title={r.favorite_product} className="block w-full truncate">
                {r.favorite_product}
              </span>
            ) : <span className="text-gray-400">—</span>,
          },
        ]}
      />
      </div>
      {(total > 0 || page > 1) && (
        <Pagination
          page={page - 1}
          pageCount={Math.ceil(total / 25)}
          onChange={(nextPage) => setPage(nextPage + 1)}
          disabled={loading}
        />
      )}
      <PanelFeatureCallout feature="marketing" />
      {id && selected && (
        <PanelModalSlot kind="customer" open={detailsOpen}>
        <CustomerDetailsModal
          key={`${id}:${selected.phone}`}
          open={detailsOpen}
          restaurantId={id}
          selected={selected}
          onClose={() => setDetailsOpen(false)}
          onBlock={() => {
            setDetailsOpen(false);
            setBlocks(selected);
          }}
          onDelete={() => {
            setCustomerToDelete(selected);
            setDetailsOpen(false);
          }}
        />
        </PanelModalSlot>
      )}
      <ConfirmModal
        open={customerToDelete !== null}
        onClose={() => { if (!isDeleting) setCustomerToDelete(null); }}
        onConfirm={() => void handleDeleteCustomer()}
        title="Excluir cliente?"
        description="O cadastro será removido da lista de clientes. O histórico de pedidos será preservado."
        confirmLabel="Excluir cliente"
        isLoading={isDeleting}
        variant="danger"
      />
      {toast && <Toast eventKey={toast} message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
