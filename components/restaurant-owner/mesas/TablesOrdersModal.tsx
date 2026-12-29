"use client";

import TextButton from "@/components/ui/TextButton";
import Button from "@/components/ui/Button";
import { DataTableEmptyState } from "@/components/ui/DataTable";
import { useRouter } from "next/navigation";
import ScrollLoading from "@/components/ui/ScrollLoading";
import { useEffect, useMemo, useState } from "react";
import { PanelIcon } from "@/components/ui/PanelIcon";

import type { OrderData } from "@/components/restaurant-owner/OrderCard";
import OrderBadge from "@/components/restaurant-owner/pedidos/OrderBadge";
import Card from "@/components/ui/Card";
import Loader from "@/components/ui/Loader";
import Modal from "@/components/ui/Modal";
import Tooltip from "@/components/ui/Tooltip";
import { supabase } from "@/lib/database/supabaseClient";
import { Armchair as LucideArmchair, Eye as LucideEye } from "lucide-react";

type RestaurantTable = {
    id: string;
    name: string;
};

function formatMoney(cents: number): string {
    return new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL",
    }).format(cents / 100);
}

function formatElapsedSince(value: number, now: number): string {
    const elapsedMinutes = Math.max(0, Math.floor((now - value) / 60000));

    if (elapsedMinutes < 1) return "agora";
    if (elapsedMinutes < 60) return `há ${elapsedMinutes} min`;

    const elapsedHours = Math.floor(elapsedMinutes / 60);
    if (elapsedHours < 24) {
        const remainingMinutes = elapsedMinutes % 60;
        return `há ${elapsedHours} h${remainingMinutes ? ` ${remainingMinutes} min` : ""}`;
    }

    return `há ${Math.floor(elapsedHours / 24)} d`;
}

export default function TablesOrdersModal({
    open,
    onClose,
    restaurantId,
    orders,
    onViewOrder,
    onViewProfile,
}: {
    open: boolean;
    onClose: () => void;
    restaurantId: string;
    orders: OrderData[];
    onViewOrder: (order: OrderData) => void;
    onViewProfile?: (order: OrderData) => void;
}) {
    const router = useRouter();
    const [tables, setTables] = useState<RestaurantTable[]>([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(false);
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        if (!open) return;

        setNow(Date.now());
        const interval = window.setInterval(() => setNow(Date.now()), 60000);
        return () => window.clearInterval(interval);
    }, [open]);

    useEffect(() => {
        if (!open) return;

        let active = true;
        const loadTables = async () => {
            setLoading(true);
            setError(false);

            const { data, error: tablesError } = await supabase
                .from("restaurant_tables")
                .select("id, name")
                .eq("restaurant_id", restaurantId)
                .eq("is_active", true)
                .order("position", { ascending: true })
                .order("created_at", { ascending: true });

            if (!active) return;
            setLoading(false);

            if (tablesError) {
                console.error("Erro ao carregar mesas:", tablesError);
                setError(true);
                return;
            }

            setTables((data as RestaurantTable[]) || []);
        };

        void loadTables();
        return () => {
            active = false;
        };
    }, [open, restaurantId]);

    const ordersByTable = useMemo(() => {
        const grouped = new Map<string, OrderData[]>();

        for (const order of orders) {
            if (order.is_delivery !== "mesa" || !order.table_id) continue;
            const current = grouped.get(order.table_id) || [];
            current.push(order);
            grouped.set(order.table_id, current);
        }

        return grouped;
    }, [orders]);

    return (
        <Modal height={740}
            open={open}
            onClose={onClose}
            className="max-w-5xl [&>[data-ui=modal-close]]:top-4.5"
            showCloseButton
        >
            <div className="border-b border-gray-100 panel-border-standard px-6 pb-5 pt-6 sm:px-8">
                <h2 className="text-2xl panel-type-2xl font-bold panel-weight-medium text-gray-900 panel-text-primary">Mesas</h2>
                <p className="mt-1 text-sm panel-type-sm text-gray-500 panel-text-secondary">
                    Veja os pedidos ativos de cada mesa.
                </p>
            </div>

            <div className="min-h-[320px] px-6 py-6 sm:px-8">
                {loading && (
                    <div className="flex min-h-[272px] items-center justify-center">
                        <Loader />
                    </div>
                )}

                {!loading && error && (
                    <p className="py-12 text-center text-sm panel-type-sm text-red-600">
                        Não foi possível carregar as mesas.
                    </p>
                )}

                {!loading && !error && tables.length === 0 && (
                    <div className="flex min-h-[272px] flex-col justify-center">
                        <DataTableEmptyState message={
                            <div className="flex flex-col items-center gap-4 text-center">
                                <p>Nenhuma mesa cadastrada.</p>
                                <Button onClick={() => { onClose(); router.push("/painel/mesas"); }}>
                                    Adicionar mesas
                                </Button>
                            </div>
                        } />
                    </div>
                )}

                {!loading && !error && tables.length > 0 && (
                    <div className="grid gap-4 md:grid-cols-2">
                        <ScrollLoading key={`${restaurantId}:${open}`} total={tables.length} batchSize={30}>{limit => tables.slice(0, limit).map((table) => {
                            const tableOrders =
                                ordersByTable.get(table.id) || [];
                            const firstOrderAt = tableOrders.reduce<number | null>(
                                (earliest, order) => {
                                    const createdAt = new Date(order.created_at).getTime();
                                    if (!Number.isFinite(createdAt)) return earliest;
                                    return earliest === null
                                        ? createdAt
                                        : Math.min(earliest, createdAt);
                                },
                                null
                            );

                            return (
                                <Card
                                    key={table.id}
                                    className="border panel-control-border border-gray-200 panel-border-standard shadow-none"
                                >
                                    <div className="flex items-center justify-between gap-3">
                                        <div className="flex items-center gap-3">
                                            <span className="flex h-10 w-10 items-center justify-center rounded-xl panel-radius-card bg-brand/10 text-brand panel-accent">
                                                <PanelIcon icon={LucideArmchair} />
                                            </span>
                                            <div>
                                                <h3 className="font-bold panel-weight-medium text-gray-900 panel-text-primary">
                                                    {table.name}
                                                </h3>
                                                {firstOrderAt !== null && (
                                                    <p className="mt-0.5 text-xs panel-type-xs text-gray-500 panel-text-secondary">
                                                        Primeiro pedido {formatElapsedSince(firstOrderAt, now)}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                        <OrderBadge kind="count">
                                            {tableOrders.length}{" "}
                                            {tableOrders.length === 1
                                                ? "pedido"
                                                : "pedidos"}
                                        </OrderBadge>
                                    </div>

                                    {tableOrders.length === 0 ? (
                                        <p className="mt-5 rounded-lg panel-radius-card bg-gray-50 panel-bg-canvas px-3 py-4 text-center text-sm panel-type-sm text-gray-500 panel-text-secondary">
                                            Sem pedidos ativos
                                        </p>
                                    ) : (
                                        <div className="mt-4 divide-y divide-gray-100 rounded-lg panel-radius-card border panel-control-border border-gray-100 panel-border-standard">
                                            {tableOrders.map((order) => (
                                                <div
                                                    key={order.id}
                                                    className="flex items-center justify-between gap-3 px-3 py-3"
                                                >
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5">
                                                            <p className="truncate text-sm panel-type-sm font-semibold panel-weight-medium text-gray-900 panel-text-primary">
                                                                Pedido #{order.display_id || order.id.slice(0, 8)}
                                                            </p>
                                                            <Tooltip
                                                                text="Ver detalhes"
                                                                position="top"
                                                            >
                                                                <TextButton unstyled iconOnly
                                                                    type="button"
                                                                    onClick={() => onViewOrder(order)}
                                                                    aria-label={`Ver detalhes do pedido ${order.display_id || order.id.slice(0, 8)}`}
                                                                    className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg panel-radius-card text-gray-500 panel-text-secondary transition-colors hover:bg-gray-100 hover:text-brand"
                                                                >
                                                                    <PanelIcon icon={LucideEye} />
                                                                </TextButton>
                                                            </Tooltip>
                                                        </div>
                                                        {onViewProfile ? <button type="button" aria-label={`Abrir perfil de ${order.customer_name || "Cliente"}`}
                                                            className="block max-w-full cursor-pointer truncate text-left text-xs panel-type-xs text-gray-500 panel-text-secondary hover:brightness-75"
                                                            onClick={() => onViewProfile(order)}>{order.customer_name || "Cliente"}</button> :
                                                            <p className="truncate text-xs panel-type-xs text-gray-500 panel-text-secondary">{order.customer_name}</p>}
                                                    </div>
                                                    <div className="flex shrink-0 flex-col items-end gap-1 text-right">
                                                        <OrderBadge status={order.status} readyOnSite />
                                                        <p className="text-xs panel-type-xs font-semibold panel-weight-medium text-gray-700">
                                                            {formatMoney(order.total_cents)}
                                                        </p>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </Card>
                            );
                        })}</ScrollLoading>
                    </div>
                )}
            </div>
        </Modal>
    );
}
