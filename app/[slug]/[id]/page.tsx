"use client";

import OrderTrackingDetails from "@/components/costumer/OrderTrackingDetails";
import PromotionSummary from "@/components/costumer/PromotionSummary";
import TrackingScripts from "@/components/costumer/TrackingScripts";
import { readPixPixelPurchase, trackPixPixelPurchase, type PixPixelPurchase } from "@/lib/analytics/metaBrowser";
import { use, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/database/supabaseClient";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { icons } from "@/lib/utils/fontawesome";
import { faWhatsapp } from "@fortawesome/free-brands-svg-icons";
import ListLoader from "@/components/ui/ListLoader";
import Button from "@/components/ui/Button";

export default function PedidoPage({
    params,
}: {
    params: Promise<{ slug: string; id: string }>;
}) {
    const { id } = use(params);
    const router = useRouter();
    const didRunClearOnce = useRef(false);

    const [status, setStatus] = useState<string>("pending_online_payment");
    const [order, setOrder] = useState<any>(null);
    const [restaurantName, setRestaurantName] = useState("");
    const [restaurantPhone, setRestaurantPhone] = useState("");
    const [restaurantLogo, setRestaurantLogo] = useState("");
    const [showMenuWatermark, setShowMenuWatermark] = useState<boolean | null>(null);
    const [restaurantId, setRestaurantId] = useState<string | null>(null);
    const [copiedPix, setCopiedPix] = useState(false);
    const [pixPurchase, setPixPurchase] = useState<PixPixelPurchase | null>(null);
    const [confirmedPixOrderId, setConfirmedPixOrderId] = useState<string | null>(null);

    useEffect(() => {
        setPixPurchase(readPixPixelPurchase(id));
    }, [id]);

    const didTrackPix = useRef<string | null>(null);
    useEffect(() => {
        if (confirmedPixOrderId !== id || pixPurchase?.data.order_id !== id || didTrackPix.current === id) return;
        didTrackPix.current = id;
        trackPixPixelPurchase(id, pixPurchase);
    }, [confirmedPixOrderId, id, pixPurchase]);

    useEffect(() => {
        if (id.length < 10) {
            router.push("/404");
            return;
        }

        setShowMenuWatermark(null);
        const channel = supabase
            .channel(`orders-${id}`)
            .on(
                "postgres_changes",
                {
                    event: "*",
                    schema: "public",
                    table: "orders",
                    filter: `id=eq.${id}`,
                },
                (payload) => {
                    const next = payload.new;
                    if (next && typeof next === "object" && "status" in next) {
                        setStatus(next.status as string);
                        if (next.payment_paid_at) setConfirmedPixOrderId(id);
                    }
                    setOrder((previous: any) => ({ ...(previous ?? {}), ...(next ?? {}) }));
                }
            )
            .subscribe();

        (async () => {
            try {
                const orderResponse = await fetch(`/api/orders/${id}`);
                const orderData = await orderResponse.json();

                if (orderData && typeof orderData === "object" && "status" in orderData) {
                    setStatus(orderData.status);
                    if (orderData.online_payment_confirmed) setConfirmedPixOrderId(id);
                }
                setOrder(orderData);

                const currentRestaurantId =
                    orderData?.restaurant_id ||
                    orderData?.restaurantId ||
                    orderData?.restaurant_id_fk;

                setRestaurantId(currentRestaurantId);
                if (!currentRestaurantId) {
                    setShowMenuWatermark(true);
                    return;
                }

                const restaurantResponse = await fetch(`/api/restaurants/${currentRestaurantId}`);
                const restaurantData = await restaurantResponse.json();
                setShowMenuWatermark(restaurantData?.menu_watermark_hidden !== true);
                if (restaurantData) {
                    setRestaurantName(restaurantData.name ?? "");
                    setRestaurantPhone(restaurantData.phone ?? "");
                    const logoPath = String(restaurantData.logo_url ?? "");
                    const logoUrl = /^https?:\/\//i.test(logoPath)
                        ? logoPath
                        : logoPath
                            ? supabase.storage.from("restaurant-logos").getPublicUrl(logoPath).data?.publicUrl ?? ""
                            : "";
                    setRestaurantLogo(logoUrl);
                }
            } catch (error) {
                setShowMenuWatermark(true);
                console.error("Erro ao carregar pedido:", error);
            }
        })();

        return () => {
            try {
                supabase.removeChannel(channel);
            } catch {}
        };
    }, [id, router]);

    useEffect(() => {
        if (!restaurantId || restaurantPhone === null || !status) return;

        const shouldClear = [
            "paid",
            "pending_physical_payment",
            "preparing",
            "delivering",
            "done",
        ].includes(status);

        if (shouldClear && !didRunClearOnce.current) {
            didRunClearOnce.current = true;
            try {
                localStorage.removeItem("cart-storage");
            } catch (error) {
                console.error("[CART] Failed to clear cart-storage:", error);
            }

        }
    }, [id, restaurantId, restaurantPhone, status]);

    useEffect(() => {
        if (!status || status === "done" || status === "canceled") return;

        const intervalTime = status === "delivering" ? 30000 : status === "preparing" ? 13000 : 7000;
        const interval = window.setInterval(() => {
            fetch(`/api/orders/${id}/status`)
                .then((response) => response.json())
                .then((data) => {
                    if (data?.online_payment_confirmed) setConfirmedPixOrderId(id);
                    if (data?.status && data.status !== status) {
                        setStatus(data.status);
                    }
                })
                .catch((error) => console.error("[Polling] ERROR:", error));
        }, intervalTime);

        return () => window.clearInterval(interval);
    }, [id, status]);

    if (!order) {
        return (
            <main className="p-6 max-w-xl mx-auto min-h-screen flex flex-col gap-8">
                <section className="p-5">
                    <ListLoader lines={1} />
                    <div className="mt-4 w-2/3"><ListLoader lines={1} /></div>
                </section>
                <section className="p-5 flex items-center gap-6">
                    <div className="flex-1"><ListLoader lines={1} /></div>
                </section>
                <section className="bg-white rounded-xl p-5 shadow space-y-3">
                    <ListLoader lines={1} />
                    <ListLoader lines={2} />
                </section>
                <section className="bg-white rounded-xl p-5 shadow space-y-4">
                    <ListLoader lines={1} />
                    <div className="space-y-4 mt-3">
                        <ListLoader lines={2} />
                        <ListLoader lines={2} />
                    </div>
                </section>
                <div className="mt-auto flex justify-center pt-8 pb-6">
                    <div className="w-[30%] h-6 bg-gray-200 rounded" />
                </div>
            </main>
        );
    }

    const paymentMethod = order.payment_method ?? order.paymentMethod;

    function formatEtaFromTimestamp(iso: string | null | undefined) {
        if (!iso) return "Calculando...";
        const center = new Date(iso);
        if (Number.isNaN(center.getTime())) return "Calculando...";

        const start = new Date(center.getTime() - 10 * 60_000);
        const end = new Date(center.getTime() + 10 * 60_000);
        const now = new Date();
        const isSameDay = (first: Date, second: Date) =>
            first.getFullYear() === second.getFullYear() &&
            first.getMonth() === second.getMonth() &&
            first.getDate() === second.getDate();

        let label: string;
        if (isSameDay(start, now)) {
            label = "Hoje";
        } else {
            const tomorrow = new Date(now);
            tomorrow.setDate(now.getDate() + 1);
            label = isSameDay(start, tomorrow)
                ? "Amanhã"
                : start.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
        }

        const formatTime = (date: Date) =>
            date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

        return `${label}, ${formatTime(start)} - ${formatTime(end)}`;
    }

    function formatWhatsapp(value: string) {
        const digits = value.replace(/\D/g, "");
        const local = digits.startsWith("55") ? digits.slice(2) : digits;

        if (local.length === 11) {
            return `(${local.slice(0, 2)}) ${local.slice(2, 7)}-${local.slice(7)}`;
        }
        if (local.length === 10) {
            return `(${local.slice(0, 2)}) ${local.slice(2, 6)}-${local.slice(6)}`;
        }
        return value;
    }

    const eta = formatEtaFromTimestamp(order.delivery_eta);
    const totalDisplay =
        typeof order.total_cents === "number"
            ? `R$ ${(order.total_cents / 100).toFixed(2).replace(".", ",")}`
            : "...";

    return (
        <main className="p-6 max-w-xl mx-auto min-h-screen flex flex-col">
            {pixPurchase?.data.order_id === id && <TrackingScripts metaPixelId={pixPurchase.pixelId} metaPageView={false} />}
            <OrderTrackingDetails order={order} status={status} eta={eta} restaurantName={restaurantName}
                totalDisplay={totalDisplay} promotionSummary={<PromotionSummary promotion={order.applied_promotion} />}>
                {paymentMethod === "pix" && status === "pending_online_payment" && (
                    <section className="bg-white rounded-xl px-5 pt-3 pb-6 md:pt-2 shadow mt-3 mb-3">
                        <div className="text-center">
                            <p className="font-semibold text-lg">Pague com Pix</p>
                            <p className="mt-1 text-2xl font-semibold text-text">
                                {totalDisplay}
                            </p>
                        </div>

                        {order?.pix_qr_base64 && (
                            <div className="mt-1 text-center">
                                <img
                                    className="w-[55vw] max-w-56 mx-auto"
                                    src={`data:image/png;base64,${order.pix_qr_base64}`}
                                    alt="QR Code Pix"
                                />
                                <p className="mt-3 text-sm text-gray-500">
                                    Escaneie com o app do seu banco
                                </p>
                            </div>
                        )}

                        {order?.pix_copia_cola && (
                            <div className="mt-3">
                                {order?.pix_qr_base64 && (
                                    <div className="flex items-center gap-3 mb-4">
                                        <div className="h-px flex-1 bg-gray-100" />
                                        <span className="text-xs text-gray-400">ou</span>
                                        <div className="h-px flex-1 bg-gray-100" />
                                    </div>
                                )}

                                <Button
                                    type="button"
                                    className="w-full min-h-12 text-base gap-2"
                                    onClick={async () => {
                                        try {
                                            await navigator.clipboard.writeText(order.pix_copia_cola);
                                        } catch {
                                            const element = document.createElement("textarea");
                                            element.value = order.pix_copia_cola;
                                            document.body.appendChild(element);
                                            element.select();
                                            document.execCommand("copy");
                                            document.body.removeChild(element);
                                        }
                                        setCopiedPix(true);
                                        window.setTimeout(() => setCopiedPix(false), 1800);
                                    }}
                                >
                                    <FontAwesomeIcon icon={icons.faCopy} />
                                    {copiedPix ? "Código Pix copiado!" : "Copiar código Pix"}
                                </Button>
                                <p className="mt-2 text-center text-xs text-gray-400">
                                    O pagamento é confirmado automaticamente.
                                </p>
                            </div>
                        )}
                    </section>
                )}
            </OrderTrackingDetails>

            {restaurantPhone && (
                <div className="mt-6 mb-3 mx-1 flex justify-center">
                    <a
                        href={`https://wa.me/${restaurantPhone.replace(/\D/g, "")}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Abrir WhatsApp da loja no número ${formatWhatsapp(restaurantPhone)}`}
                        className="inline-flex items-center gap-3 rounded-full border border-gray-200 bg-gray-50 py-1.5 pl-4 pr-1.5 text-sm font-medium text-gray-700 transition hover:border-green-200 hover:bg-green-50 hover:text-green-700 2xl:text-lg"
                    >
                        <FontAwesomeIcon icon={faWhatsapp} className="text-lg text-green-600 2xl:text-xl" />
                        <span>{formatWhatsapp(restaurantPhone)}</span>
                        {restaurantLogo && (
                            <img
                                src={restaurantLogo}
                                alt=""
                                className="h-10 w-10 rounded-full border border-gray-200 bg-white object-cover 2xl:h-12 2xl:w-12"
                            />
                        )}
                    </a>
                </div>
            )}

            {showMenuWatermark === true && <div className="mt-auto flex justify-center pt-8 pb-6">
                <button
                    type="button"
                    onClick={() => router.push("/")}
                    aria-label="Conhecer o iMenu"
                    className="inline-flex cursor-pointer flex-col items-center gap-1 text-xs text-gray-400 transition hover:opacity-70 2xl:text-base"
                >
                    <span className="inline-flex items-center gap-2">
                        <span>Criado com</span>
                        <img
                            src="/logos/CombinationMarkLogo_Black.png"
                            alt="iMenu"
                            className="h-5 w-auto opacity-35 2xl:h-7"
                        />
                    </span>
                    <span>Crie o seu gratuitamente</span>
                </button>
            </div>}
        </main>
    );
}
