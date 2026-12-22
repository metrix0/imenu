"use client";

import { useEffect, useId, useState } from "react";
import { Copy as LucideCopy, QrCode as LucideQrCode, Download as LucideDownload, Lock as LucideLock } from "lucide-react";
import { PanelIcon } from "@/components/ui/PanelIcon";
import Card from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Tooltip from "@/components/ui/Tooltip";
import ConfigurationCard from "@/components/ui/ConfigurationCard";
import SaveStatus, { type SaveState } from "@/components/ui/SaveStatus";
import Toast from "@/components/ui/Toast";
import { ShareMenuWhatsAppButton } from "@/components/restaurant-owner/ShareMenuModal";
import IaPlusSalesModal from "@/components/restaurant-owner/ia-vendas/IaPlusSalesModal";
import { supabase } from "@/lib/database/supabaseClient";
import { qrTableAuthenticatedFetch } from "@/lib/qr-table/clientApi";
import { useRestaurantPlus } from "@/lib/stores/restaurant-owner/creationStore";
import { useSalesStore } from "@/lib/stores/restaurant-owner/iaVendasStore";

function MenuShareControls({ url, label, onCopy, onDownload }: {
    url: string;
    label: "delivery" | "vitrine";
    onCopy: () => Promise<void>;
    onDownload: () => Promise<void>;
}) {
    const [showQr, setShowQr] = useState(false);
    const qrId = useId();

    return (
        <>
            <div className={`${label === "delivery" ? "mt-6" : ""} grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] gap-2 sm:grid-cols-3 sm:gap-3 lg:flex`}>
                <div className="col-span-3 min-w-0 flex-1">
                    <Input value={url} readOnly aria-label={`Link do cardápio ${label}`} className="min-w-0" />
                </div>
                <Button variant="secondary" size="field" onClick={() => void onCopy()} className="shrink-0 whitespace-nowrap px-2 sm:px-[14px]" leftIcon={<PanelIcon icon={LucideCopy} />}>

                    Copiar link
                </Button>
                <Button variant="secondary" size="field" onClick={() => window.open(url, "_blank", "noopener,noreferrer")} aria-label="Abrir cardápio" className="shrink-0 whitespace-nowrap px-2 sm:px-[14px]">
                    <span className="max-[374px]:hidden">Abrir cardápio</span><span className="hidden max-[374px]:inline">Abrir</span>
                </Button>
                <Button variant="secondary" size="field" aria-label="QR Code" aria-expanded={showQr} aria-controls={qrId}
                    onClick={() => setShowQr((current) => !current)} className="shrink-0 whitespace-nowrap px-2 sm:px-[14px]" leftIcon={<PanelIcon icon={LucideQrCode} />}>

                    <span className="sm:hidden">QR</span><span className="hidden sm:inline">QR Code</span>
                </Button>
                <ShareMenuWhatsAppButton url={url} inline />
            </div>
            <div id={qrId} hidden={!showQr}>
                {showQr && (
                    <div className="mt-4 flex flex-col items-center rounded-lg panel-radius-card border panel-control-border border-gray-200 panel-border-standard bg-gray-50 panel-bg-canvas p-6">
                        <img
                            src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(url)}`}
                            alt={`QR Code do cardápio ${label}`}
                            className="mb-4 h-48 w-48 rounded-md panel-control-radius border panel-control-border border-gray-200 panel-border-standard"
                        />
                        <Button variant="secondary" onClick={() => void onDownload()} leftIcon={<PanelIcon icon={LucideDownload} />}>

                            Baixar Imagem
                        </Button>
                    </div>
                )}
            </div>
        </>
    );
}

export default function MenuPublishingSettings({ restaurantId, restaurantSlug, active }: {
    restaurantId: string;
    restaurantSlug: string | null;
    active: boolean;
}) {
    const pdfAccess = useRestaurantPlus(restaurantId);
    const [vitrineEnabled, setVitrineEnabled] = useState<boolean | null>(null);
    const [vitrineDetailsOpen, setVitrineDetailsOpen] = useState(false);
    const [vitrineStatus, setVitrineStatus] = useState<SaveState>("idle");
    const [isExportingMenu, setIsExportingMenu] = useState(false);
    const [pdfSalesOpen, setPdfSalesOpen] = useState(false);
    const [shareableUrl, setShareableUrl] = useState("");
    const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

    const vitrineUrl = shareableUrl && restaurantSlug
        ? new URL(`/vitrine/${encodeURIComponent(restaurantSlug)}`, shareableUrl).href
        : "";

    useEffect(() => {
        setShareableUrl(restaurantSlug ? new URL(`/${encodeURIComponent(restaurantSlug)}`, window.location.origin).href : "");
    }, [restaurantSlug]);

    useEffect(() => {
        if (!active || vitrineEnabled !== null) return;
        let cancelled = false;
        void (async () => {
            try {
                const { data, error } = await supabase.from("restaurants").select("vitrine_enabled").eq("id", restaurantId).single();
                if (error) throw error;
                if (!cancelled) setVitrineEnabled(data.vitrine_enabled === true);
            } catch (error) {
                console.error("Erro ao carregar modo vitrine:", error);
            }
        })();
        return () => { cancelled = true; };
    }, [restaurantId, active, vitrineEnabled]);

    const saveVitrineMode = async (enabled: boolean) => {
        if (vitrineEnabled === null || vitrineStatus === "saving") return;
        setVitrineStatus("saving");
        try {
            const { data, error } = await supabase
                .from("restaurants")
                .update({ vitrine_enabled: enabled })
                .eq("id", restaurantId)
                .select("vitrine_enabled")
                .single();
            if (error) throw error;
            if (data.vitrine_enabled !== enabled) throw new Error("Não foi possível confirmar o Modo Vitrine.");
            setVitrineEnabled(data.vitrine_enabled);
            setVitrineStatus("saved");
            if (enabled) setVitrineDetailsOpen(true);
            setToast({ message: enabled ? "Modo Vitrine ativado." : "Modo Vitrine desativado.", type: "success" });
        } catch (error) {
            setVitrineStatus("error");
            console.error("Erro ao salvar modo vitrine:", error);
            setToast({ message: "Erro ao salvar o Modo Vitrine.", type: "error" });
        }
    };

    const exportPrintableMenu = async () => {
        if (isExportingMenu) return;
        if (pdfAccess === null) return;
        if (!pdfAccess) {
            setPdfSalesOpen(true);
            return;
        }

        setIsExportingMenu(true);
        try {
            const response = await qrTableAuthenticatedFetch(`/api/menu/export-pdf?restaurantId=${encodeURIComponent(restaurantId)}`);
            if (!response.ok) {
                const result = await response.json().catch(() => null);
                throw new Error(result?.error || "Não foi possível exportar o cardápio.");
            }

            const file = await response.blob();
            const url = URL.createObjectURL(file);
            try {
                const link = document.createElement("a");
                link.href = url;
                link.download = `cardapio-${(restaurantSlug || "imenu").replace(/[^a-zA-Z0-9_-]/g, "-")}.pdf`;
                document.body.appendChild(link);
                link.click();
                link.remove();
            } finally {
                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            }
        } catch (error) {
            setToast({
                message: error instanceof Error ? error.message : "Erro ao exportar cardápio.",
                type: "error",
            });
        } finally {
            setIsExportingMenu(false);
        }
    };

    const copyLink = async (url: string, message: string) => {
        try {
            await navigator.clipboard.writeText(url);
            setToast({ message, type: "success" });
        } catch {
            setToast({ message: "Não foi possível copiar o link.", type: "error" });
        }
    };

    const downloadQr = async (url: string, filename: string) => {
        if (!url) return;
        const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(url)}`;
        try {
            const response = await fetch(qrUrl);
            const blob = await response.blob();
            const objectUrl = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = objectUrl;
            link.download = `qrcode-${filename}.png`;
            link.click();
            URL.revokeObjectURL(objectUrl);
        } catch {
            setToast({ message: "Erro ao baixar QR Code.", type: "error" });
        }
    };

    return <>
        <ConfigurationCard
            title="Modo Vitrine"
            description="Crie um cardápio separado dos demais, exclusivo para visualização. Seus clientes podem consultar produtos e preços, mas não realizar pedidos."
            checked={vitrineEnabled === true}
            disabled={vitrineEnabled === null || vitrineStatus === "saving"}
            onChange={enabled => void saveVitrineMode(enabled)}
            collapse={{ open: Boolean(vitrineEnabled && vitrineUrl && vitrineDetailsOpen), onOpenChange: setVitrineDetailsOpen, disabled: !vitrineEnabled || !vitrineUrl }}
            footer={<SaveStatus status={vitrineStatus} />}
        >
            {vitrineEnabled && vitrineUrl && (
                <MenuShareControls
                    url={vitrineUrl}
                    label="vitrine"
                    onCopy={() => copyLink(vitrineUrl, "Link da vitrine copiado!")}
                    onDownload={() => downloadQr(vitrineUrl, `vitrine-${restaurantSlug || "cardapio"}`)}
                />
            )}
        </ConfigurationCard>

        <Card className="border panel-control-border border-gray-200 panel-border-standard">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                    <ConfigurationCard
                        embedded
                        title="Exportar Cardápio para Impressão"
                        plus={pdfAccess ?? undefined}
                        description="Baixe um PDF pronto para imprimir, com suas categorias, produtos, descrições e preços."
                    />
                </div>
                <div className="flex shrink-0 items-start">
                    {pdfAccess === null ? (
                        <Button variant="secondary" disabled>Exportar PDF</Button>
                    ) : pdfAccess ? (
                        <Button
                            variant="secondary"
                            onClick={() => void exportPrintableMenu()}
                            loading={isExportingMenu}
                            className="gap-2"
                         leftIcon={<PanelIcon icon={LucideDownload} />}>

                            Exportar PDF
                        </Button>
                    ) : (
                        <Tooltip text="Disponível com iMenu Plus. Assine o plano para exportar o cardápio." parentClassName="!block">
                            <Button onClick={() => setPdfSalesOpen(true)} className="gap-2" rightIcon={<PanelIcon icon={LucideLock} />}>
                                Desbloquear exportação

                            </Button>
                        </Tooltip>
                    )}
                </div>
            </div>
        </Card>
        {shareableUrl && (
            <Card className="border panel-control-border border-gray-200 panel-border-standard">
                <ConfigurationCard
                    embedded
                    title="Compartilhar Cardápio Delivery"
                    description="Divulgue seu link ou use o QR Code."
                />
                <MenuShareControls
                    url={shareableUrl}
                    label="delivery"
                    onCopy={() => copyLink(shareableUrl, "Link copiado!")}
                    onDownload={() => downloadQr(shareableUrl, restaurantSlug || "cardapio")}
                />
            </Card>
        )}

        <IaPlusSalesModal
            open={pdfSalesOpen}
            onClose={() => setPdfSalesOpen(false)}
            restaurantId={restaurantId}
            contextFeature="menu_pdf"
            contextMessage="Com o iMenu Plus, exporte seu cardápio em PDF para imprimir ou compartilhar."
            onPaid={() => {
                setPdfSalesOpen(false);
                return useSalesStore.getState().refreshPlus(restaurantId);
            }}
        />
        {toast && <Toast eventKey={toast} message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
    </>;
}
